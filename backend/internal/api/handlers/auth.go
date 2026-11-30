package handlers

import (
    "database/sql"
    "encoding/json"
    "net/http"
    "time"

    "chat-system/internal/models"
    "chat-system/pkg/utils"
)

type AuthHandler struct {
    db *sql.DB
}

func NewAuthHandler(db *sql.DB) *AuthHandler {
    return &AuthHandler{db: db}
}

func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
    var req struct {
        Username string `json:"username"`
        Email    string `json:"email"`
        Password string `json:"password"`
    }

    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        http.Error(w, "Invalid request", http.StatusBadRequest)
        return
    }

    user := &models.User{
        Username: req.Username,
        Email:    req.Email,
        NotificationsEnabled: true,
    }

    if err := user.SetPassword(req.Password); err != nil {
        http.Error(w, "Failed to hash password", http.StatusInternalServerError)
        return
    }

    query := `INSERT INTO users (username, email, password_hash, created_at, updated_at) 
              VALUES ($1, $2, $3, $4, $5) RETURNING id`
    err := h.db.QueryRow(query, user.Username, user.Email, user.PasswordHash, time.Now(), time.Now()).Scan(&user.ID)
    if err != nil {
        http.Error(w, "Username or email already exists", http.StatusConflict)
        return
    }

    token, err := utils.GenerateJWT(user.ID, user.Username)
    if err != nil {
        http.Error(w, "Failed to generate token", http.StatusInternalServerError)
        return
    }

    w.Header().Set("Content-Type", "application/json")
    json.NewEncoder(w).Encode(map[string]interface{}{
        "token": token,
        "user":  user,
    })
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
    var req struct {
        Username string `json:"username"`
        Password string `json:"password"`
    }

    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        http.Error(w, "Invalid request", http.StatusBadRequest)
        return
    }

    var user models.User
    query := `SELECT id, username, email, password_hash, notifications_enabled FROM users WHERE username = $1`
    err := h.db.QueryRow(query, req.Username).Scan(&user.ID, &user.Username, &user.Email, &user.PasswordHash, &user.NotificationsEnabled)
    if err != nil {
        http.Error(w, "Invalid credentials", http.StatusUnauthorized)
        return
    }

    if !user.CheckPassword(req.Password) {
        http.Error(w, "Invalid credentials", http.StatusUnauthorized)
        return
    }

    token, err := utils.GenerateJWT(user.ID, user.Username)
    if err != nil {
        http.Error(w, "Failed to generate token", http.StatusInternalServerError)
        return
    }

    w.Header().Set("Content-Type", "application/json")
    json.NewEncoder(w).Encode(map[string]interface{}{
        "token": token,
        "user":  user,
    })
}