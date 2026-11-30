package handlers

import (
    "database/sql"
    "encoding/json"
    "net/http"
)

type UserHandler struct {
    db *sql.DB
}

func NewUserHandler(db *sql.DB) *UserHandler {
    return &UserHandler{db: db}
}

// UpdateNotifications обновляет настройку уведомлений пользователя
func (h *UserHandler) UpdateNotifications(w http.ResponseWriter, r *http.Request) {
    userID, ok := r.Context().Value("user_id").(int)
    if !ok {
        http.Error(w, "Unauthorized", http.StatusUnauthorized)
        return
    }

    var req struct {
        Enabled bool `json:"enabled"`
    }
    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        http.Error(w, "Invalid request", http.StatusBadRequest)
        return
    }

    _, err := h.db.Exec(`UPDATE users SET notifications_enabled = $1 WHERE id = $2`, req.Enabled, userID)
    if err != nil {
        http.Error(w, "Failed to update notification settings", http.StatusInternalServerError)
        return
    }

    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]bool{"success": true})
}