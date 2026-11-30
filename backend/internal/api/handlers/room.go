package handlers

import (
    "database/sql"
    "encoding/json"
    "net/http"
    "strconv"

    "chat-system/internal/models"
)

type RoomHandler struct {
    db *sql.DB
}

func NewRoomHandler(db *sql.DB) *RoomHandler {
    return &RoomHandler{db: db}
}

func (h *RoomHandler) CreateRoom(w http.ResponseWriter, r *http.Request) {
    userID := r.Context().Value("user_id").(int)

    var req models.CreateRoomRequest
    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        http.Error(w, "Invalid request", http.StatusBadRequest)
        return
    }

    var passwordHash interface{}
    if req.IsPrivate && req.Password != "" {
        // In production, hash the password
        passwordHash = req.Password
    }

    query := `INSERT INTO rooms (name, description, is_private, password, created_by) 
              VALUES ($1, $2, $3, $4, $5) RETURNING id`
    var roomID int
    err := h.db.QueryRow(query, req.Name, req.Description, req.IsPrivate, passwordHash, userID).Scan(&roomID)
    if err != nil {
        http.Error(w, "Failed to create room", http.StatusInternalServerError)
        return
    }

    // Add creator as admin member
    _, err = h.db.Exec(`INSERT INTO room_members (room_id, user_id, is_admin) VALUES ($1, $2, true)`, roomID, userID)
    if err != nil {
        http.Error(w, "Failed to add member", http.StatusInternalServerError)
        return
    }

    w.WriteHeader(http.StatusCreated)
    json.NewEncoder(w).Encode(map[string]interface{}{
        "id":          roomID,
        "name":        req.Name,
        "description": req.Description,
        "is_private":  req.IsPrivate,
    })
}

func (h *RoomHandler) GetRooms(w http.ResponseWriter, r *http.Request) {
    h.GetMyRooms(w, r)
}

func (h *RoomHandler) GetMyRooms(w http.ResponseWriter, r *http.Request) {
    userID := r.Context().Value("user_id").(int)

    rows, err := h.db.Query(`
        SELECT r.id, r.name, r.description, r.is_private, r.created_by, r.created_at,
               COUNT(DISTINCT members.user_id) as member_count
        FROM rooms r
        LEFT JOIN room_members members ON members.room_id = r.id
        WHERE r.created_by = $1 OR EXISTS (SELECT 1 FROM room_members WHERE room_id = r.id AND user_id = $1)
        GROUP BY r.id
        ORDER BY r.created_at DESC
    `, userID)
    if err != nil {
        http.Error(w, "Failed to fetch rooms", http.StatusInternalServerError)
        return
    }
    defer rows.Close()

    rooms := make([]models.Room, 0)
    for rows.Next() {
        var room models.Room
        if err := rows.Scan(&room.ID, &room.Name, &room.Description, &room.IsPrivate, &room.CreatedBy, &room.CreatedAt, &room.MemberCount); err != nil {
            continue
        }
        rooms = append(rooms, room)
    }

    w.Header().Set("Content-Type", "application/json")
    json.NewEncoder(w).Encode(rooms)
}

func (h *RoomHandler) JoinRoom(w http.ResponseWriter, r *http.Request) {
    userID := r.Context().Value("user_id").(int)

    var req models.JoinRoomRequest
    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        http.Error(w, "Invalid request", http.StatusBadRequest)
        return
    }

    // Check if room exists and verify password if private
    var isPrivate bool
    var password sql.NullString
    err := h.db.QueryRow(`SELECT is_private, password FROM rooms WHERE id = $1`, req.RoomID).Scan(&isPrivate, &password)
    if err != nil {
        http.Error(w, "Room not found", http.StatusNotFound)
        return
    }

    if isPrivate {
        if req.Password == "" || password.String != req.Password {
            http.Error(w, "Invalid password", http.StatusForbidden) 
            return
        }
    }

    // Add member if not already in room
    _, err = h.db.Exec(`INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, req.RoomID, userID)
    if err != nil {
        http.Error(w, "Failed to join room", http.StatusInternalServerError)
        return
    }

    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]string{"status": "joined"})
}

func (h *RoomHandler) LeaveRoom(w http.ResponseWriter, r *http.Request) {
    userID := r.Context().Value("user_id").(int)
    roomID, _ := strconv.Atoi(r.URL.Query().Get("id"))

    _, err := h.db.Exec(`DELETE FROM room_members WHERE room_id = $1 AND user_id = $2`, roomID, userID)
    if err != nil {
        http.Error(w, "Failed to leave room", http.StatusInternalServerError)
        return
    }

    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]string{"status": "left"})
}

func (h *RoomHandler) DeleteRoom(w http.ResponseWriter, r *http.Request) {
    userID, ok := r.Context().Value("user_id").(int)
    if !ok {
        http.Error(w, "Unauthorized", http.StatusUnauthorized)
        return
    }

    // Получаем ID комнаты из URL (например, /api/rooms/delete?id=5)
    roomIDStr := r.URL.Query().Get("id")
    if roomIDStr == "" {
        http.Error(w, "room_id required", http.StatusBadRequest)
        return
    }
    roomID, err := strconv.Atoi(roomIDStr)
    if err != nil {
        http.Error(w, "invalid room_id", http.StatusBadRequest)
        return
    }

    // Проверяем, существует ли комната и кто её создал
    var createdBy int
    err = h.db.QueryRow(`SELECT created_by FROM rooms WHERE id = $1`, roomID).Scan(&createdBy)
    if err != nil {
        if err == sql.ErrNoRows {
            http.Error(w, "Room not found", http.StatusNotFound)
        } else {
            http.Error(w, "Failed to fetch room", http.StatusInternalServerError)
        }
        return
    }

    if createdBy != userID {
        http.Error(w, "Only the room creator can delete this room", http.StatusForbidden)
        return
    }

    // Удаляем комнату (все связанные записи удалятся каскадно)
    _, err = h.db.Exec(`DELETE FROM rooms WHERE id = $1`, roomID)
    if err != nil {
        http.Error(w, "Failed to delete room", http.StatusInternalServerError)
        return
    }

    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]string{"status": "deleted"})
}