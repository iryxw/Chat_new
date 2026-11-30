package websocket

import (
    "database/sql"
    "encoding/json"
    "fmt"
    "log"
    "runtime/debug"
    "sync"
    "time"

    "github.com/redis/go-redis/v9"
)

type Hub struct {
    rooms      map[int]map[*Client]bool
    clients    map[*Client]bool
    register   chan *Client
    unregister chan *Client
    broadcast  chan *Message
    mu         sync.RWMutex
    redis      *redis.Client
    db         *sql.DB
}

type Message struct {
    ID          int             `json:"id,omitempty"`
    Type        string          `json:"type"`
    RoomID      int             `json:"room_id,omitempty"`
    UserID      int             `json:"user_id"`
    Username    string          `json:"username"`
    Content     string          `json:"content"`
    MessageID   int             `json:"message_id,omitempty"`
    RecipientID *int            `json:"recipient_id,omitempty"`
    TargetID    int             `json:"target_id,omitempty"`
    TargetType  string          `json:"target_type,omitempty"`
    CreatedAt   time.Time       `json:"created_at"`
    Data        json.RawMessage `json:"data,omitempty"`
}

func NewHub(redisClient *redis.Client, db *sql.DB) *Hub {
    return &Hub{
        rooms:      make(map[int]map[*Client]bool),
        clients:    make(map[*Client]bool),
        register:   make(chan *Client, 100),
        unregister: make(chan *Client, 100),
        broadcast:  make(chan *Message, 10000),
        redis:      redisClient,
        db:         db,
    }
}

func (h *Hub) Run() {
    defer func() {
        if r := recover(); r != nil {
            log.Printf("[FATAL] Hub.Run() panicked: %v\nStack: %s", r, debug.Stack())
        }
        log.Printf("[FATAL] Hub.Run() exited")
    }()

    heartbeat := time.NewTicker(10 * time.Second)
    defer heartbeat.Stop()

    log.Printf("[RUN] Hub started")

    for {
        select {
        case client := <-h.register:
            log.Printf("[RUN] Received register for client %d", client.userID)
            h.mu.Lock()
            h.clients[client] = true
            h.mu.Unlock()
            log.Printf("[REGISTER] Client %d registered. Total clients: %d", client.userID, len(h.clients))

        case client := <-h.unregister:
            log.Printf("[RUN] Received unregister for client %d", client.userID)
            h.mu.Lock()
            if _, ok := h.clients[client]; ok {
                log.Printf("[UNREGISTER] Removing client %d", client.userID)
                delete(h.clients, client)
                // Не закрываем канал client.send здесь, это сделает writePump
                // Но убираем клиента из комнат
                for roomID, clients := range h.rooms {
                    if _, ok := clients[client]; ok {
                        delete(h.rooms[roomID], client)
                        if len(h.rooms[roomID]) == 0 {
                            delete(h.rooms, roomID)
                        }
                        // Уведомление о выходе
                        go h.broadcastToRoom(roomID, &Message{
                            Type:      "system",
                            Username:  "System",
                            Content:   client.username + " left the room",
                            RoomID:    roomID,
                            CreatedAt: time.Now(),
                        })
                    }
                }
            }
            h.mu.Unlock()
            log.Printf("[UNREGISTER] Client %d unregistered. Total clients: %d", client.userID, len(h.clients))

        case message := <-h.broadcast:
            log.Printf("[RUN] Received message from broadcast channel (len after pop=%d)", len(h.broadcast))
            h.handleMessage(message)

        case <-heartbeat.C:
            h.mu.RLock()
            clientsCount := len(h.clients)
            roomsCount := len(h.rooms)
            broadcastLen := len(h.broadcast)
            h.mu.RUnlock()
            log.Printf("[HEARTBEAT] Clients=%d, Rooms=%d, BroadcastQueue=%d", clientsCount, roomsCount, broadcastLen)
        }
    }
}

func (h *Hub) handleMessage(msg *Message) {
    defer func() {
        if r := recover(); r != nil {
            log.Printf("[HANDLE] PANIC recovered: %v\nStack: %s", r, debug.Stack())
        }
    }()

    log.Printf("[HANDLE START] Type=%s, RoomID=%d, UserID=%d, Content=%s", msg.Type, msg.RoomID, msg.UserID, msg.Content)

    switch msg.Type {
    case "message", "join", "leave":
        if !h.canAccessRoom(msg.RoomID, msg.UserID) {
            return
        }
    }
    switch msg.Type {
    case "message":
        if h.saveMessage(msg) {
            h.broadcastToRoom(msg.RoomID, msg)
        }

    case "private":
        h.savePrivateMessage(msg)
        h.sendPrivateMessage(msg)

    case "join":
        h.waitForClient(msg.UserID)
        h.addClientToRoom(msg.RoomID, msg.UserID, msg.Username)
        h.broadcastToRoom(msg.RoomID, &Message{
            Type:      "system",
            Username:  "System",
            Content:   msg.Username + " joined the room",
            RoomID:    msg.RoomID,
            CreatedAt: time.Now(),
        })

    case "leave":
        h.broadcastToRoom(msg.RoomID, &Message{
            Type:      "system",
            Username:  "System",
            Content:   msg.Username + " left the room",
            RoomID:    msg.RoomID,
            CreatedAt: time.Now(),
        })
        h.removeClientFromRoom(msg.RoomID, msg.UserID)

    case "delete":
        h.handleDeleteMessage(msg)

    case "forward":
        h.handleForwardMessage(msg)
    }
}

func (h *Hub) canAccessRoom(roomID, userID int) bool {
    var allowed bool
    err := h.db.QueryRow(`SELECT EXISTS (
        SELECT 1 FROM rooms r WHERE r.id = $1 AND (r.created_by = $2 OR EXISTS (
            SELECT 1 FROM room_members WHERE room_id = r.id AND user_id = $2
        ))
    )`, roomID, userID).Scan(&allowed)
    return err == nil && allowed
}

func (h *Hub) waitForClient(userID int) {
    for i := 0; i < 200; i++ {
        h.mu.RLock()
        found := false
        for client := range h.clients {
            if client.userID == userID {
                found = true
                break
            }
        }
        h.mu.RUnlock()
        if found {
            log.Printf("[WAIT] Client %d found after %d ms", userID, i*10)
            return
        }
        time.Sleep(10 * time.Millisecond)
    }
    log.Printf("[WAIT] Timeout waiting for client %d after 2 seconds", userID)
}

// ---------- Удаление ----------
func (h *Hub) handleDeleteMessage(msg *Message) {
    if msg.MessageID == 0 {
        log.Printf("[DELETE] Missing ID")
        return
    }
    var authorID, roomID int
    err := h.db.QueryRow(`SELECT user_id, room_id FROM messages WHERE id = $1`, msg.MessageID).Scan(&authorID, &roomID)
    if err != nil {
        log.Printf("[DELETE] Message not found: %v", err)
        return
    }
    if !h.canAccessRoom(roomID, msg.UserID) {
        return
    }
    isAdmin := false
    if authorID != msg.UserID {
        h.db.QueryRow(`SELECT is_admin FROM room_members WHERE room_id = $1 AND user_id = $2`, roomID, msg.UserID).Scan(&isAdmin)
        if !isAdmin {
            log.Printf("[DELETE] User %d not authorized to delete message %d", msg.UserID, msg.MessageID)
            return
        }
    }
    _, err = h.db.Exec(`DELETE FROM messages WHERE id = $1`, msg.MessageID)
    if err != nil {
        log.Printf("[DELETE] Failed to delete: %v", err)
        return
    }
    h.broadcastToRoom(roomID, &Message{Type: "delete", MessageID: msg.MessageID, RoomID: roomID, CreatedAt: time.Now()})
    log.Printf("[DELETE] Message %d deleted by user %d", msg.MessageID, msg.UserID)
}

// ---------- Пересылка ----------
func (h *Hub) handleForwardMessage(msg *Message) {
    if msg.MessageID == 0 || (msg.TargetType != "room" && msg.TargetType != "user") || msg.TargetID == 0 {
        log.Printf("[FORWARD] Invalid request")
        return
    }
    var originalContent string
    var sourceRoomID int
    err := h.db.QueryRow(`SELECT content, room_id FROM messages WHERE id = $1`, msg.MessageID).Scan(&originalContent, &sourceRoomID)
    if err != nil {
        log.Printf("[FORWARD] Original message not found: %v", err)
        return
    }
    if !h.canAccessRoom(sourceRoomID, msg.UserID) {
        return
    }
    if msg.TargetType == "room" && !h.canAccessRoom(msg.TargetID, msg.UserID) {
        return
    }
    forwardedContent := fmt.Sprintf("Forwarded from %s: %s", msg.Username, originalContent)

    if msg.TargetType == "room" {
        var newID int
        err = h.db.QueryRow(`INSERT INTO messages (room_id, user_id, content, type, created_at) VALUES ($1, $2, $3, 'message', NOW()) RETURNING id`,
            msg.TargetID, msg.UserID, forwardedContent).Scan(&newID)
        if err != nil {
            log.Printf("[FORWARD] Failed to save forwarded: %v", err)
            return
        }
        h.broadcastToRoom(msg.TargetID, &Message{
            ID: newID, Type: "message", RoomID: msg.TargetID,
            UserID: msg.UserID, Username: msg.Username,
            Content: forwardedContent, CreatedAt: time.Now(),
        })
        log.Printf("[FORWARD] Message %d forwarded to room %d", msg.MessageID, msg.TargetID)
    } else if msg.TargetType == "user" {
        _, err = h.db.Exec(`INSERT INTO private_messages (sender_id, recipient_id, content, created_at) VALUES ($1, $2, $3, NOW())`,
            msg.UserID, msg.TargetID, forwardedContent)
        if err != nil {
            log.Printf("[FORWARD] Failed to save private forwarded: %v", err)
            return
        }
        h.sendPrivateMessage(&Message{
            Type: "private", UserID: msg.UserID, Username: msg.Username,
            Content: forwardedContent, RecipientID: &msg.TargetID, CreatedAt: time.Now(),
        })
        log.Printf("[FORWARD] Message %d forwarded to user %d", msg.MessageID, msg.TargetID)
    }
}

// ---------- Сохранение ----------
func (h *Hub) saveMessage(msg *Message) bool {
    var id int
    err := h.db.QueryRow(`INSERT INTO messages (room_id, user_id, content, type, created_at) VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
        msg.RoomID, msg.UserID, msg.Content, msg.Type).Scan(&id)
    if err != nil {
        log.Printf("[SAVE] Failed to save message: %v", err)
        return false
    }
    msg.ID = id
    log.Printf("[SAVE] Message saved with ID=%d for room %d", id, msg.RoomID)
    return true
}

func (h *Hub) savePrivateMessage(msg *Message) {
    var id int
    err := h.db.QueryRow(`INSERT INTO private_messages (sender_id, recipient_id, content, created_at) VALUES ($1, $2, $3, NOW()) RETURNING id`,
        msg.UserID, msg.RecipientID, msg.Content).Scan(&id)
    if err != nil {
        log.Printf("[SAVE PRIVATE] Failed to save private message: %v", err)
    } else {
        log.Printf("[SAVE PRIVATE] Private message saved ID=%d", id)
    }
}

// ---------- Рассылка (безопасная) ----------
// Delivery follows persisted membership, independently of the room being viewed.
func (h *Hub) broadcastToRoom(roomID int, message *Message) {
    rows, err := h.db.Query(`
        SELECT user_id FROM room_members WHERE room_id = $1
        UNION
        SELECT created_by FROM rooms WHERE id = $1
    `, roomID)
    if err != nil {
        log.Printf("[BROADCAST] Failed to fetch members: %v", err)
        return
    }
    recipients := make(map[int]bool)
    for rows.Next() {
        var userID int
        if err := rows.Scan(&userID); err != nil {
            rows.Close()
            return
        }
        recipients[userID] = true
    }
    err = rows.Err()
    rows.Close()
    if err != nil { return }
    if message.CreatedAt.IsZero() { message.CreatedAt = time.Now() }
    data, err := json.Marshal(message)
    if err != nil { return }

    // Keep registration and channel closure from racing with delivery.
    h.mu.RLock()
    defer h.mu.RUnlock()
    for client := range h.clients {
        if !recipients[client.userID] { continue }
        select {
        case client.send <- data:
        default:
            // Force a reconnect so history recovery fills the gap.
            client.conn.Close()
        }
    }
}

func (h *Hub) sendPrivateMessage(msg *Message) {
    h.mu.RLock()
    defer h.mu.RUnlock()
    log.Printf("[PRIVATE] Sending private message from %d to %d", msg.UserID, *msg.RecipientID)
    data, _ := json.Marshal(msg)
    for client := range h.clients {
        if client.userID == *msg.RecipientID || client.userID == msg.UserID {
            go func(c *Client, d []byte) {
                defer func() {
                    if r := recover(); r != nil {
                        log.Printf("[PRIVATE] Panic while sending to client %d: %v", c.userID, r)
                    }
                }()
                select {
                case c.send <- d:
                    log.Printf("[PRIVATE] Sent to client %d", c.userID)
                case <-time.After(5 * time.Second):
                    log.Printf("[PRIVATE] Timeout sending to client %d", c.userID)
                }
            }(client, data)
        }
    }
}

// ---------- Управление комнатами ----------
func (h *Hub) addClientToRoom(roomID int, userID int, username string) {
    h.mu.Lock()
    defer h.mu.Unlock()

    if _, ok := h.rooms[roomID]; !ok {
        h.rooms[roomID] = make(map[*Client]bool)
        log.Printf("[ROOM] Created new room %d", roomID)
    }

    var targetClient *Client
    for client := range h.clients {
        if client.userID == userID {
            targetClient = client
            break
        }
    }

    if targetClient == nil {
        log.Printf("[ROOM] Client %d not found in clients map", userID)
        return
    }

    if _, exists := h.rooms[roomID][targetClient]; exists {
        log.Printf("[ROOM] Client %d already in room %d", userID, roomID)
        return
    }

    h.rooms[roomID][targetClient] = true
    targetClient.rooms[roomID] = true
    log.Printf("[ROOM] Client %d added to room %d", userID, roomID)
}

func (h *Hub) removeClientFromRoom(roomID int, userID int) {
    h.mu.Lock()
    defer h.mu.Unlock()

    for client := range h.clients {
        if client.userID == userID {
            if clients, ok := h.rooms[roomID]; ok {
                delete(clients, client)
                delete(client.rooms, roomID)
                if len(clients) == 0 {
                    delete(h.rooms, roomID)
                    log.Printf("[ROOM] Room %d deleted (no clients left)", roomID)
                }
                // Отправляем уведомление о выходе
                go h.broadcastToRoom(roomID, &Message{
                    Type:      "system",
                    Username:  "System",
                    Content:   client.username + " left the room",
                    RoomID:    roomID,
                    CreatedAt: time.Now(),
                })
            }
            break
        }
    }
    log.Printf("[ROOM] Client %d removed from room %d", userID, roomID)
}