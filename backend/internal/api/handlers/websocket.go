package handlers

import (
    "net/http"
    "strings"

    "chat-system/internal/websocket"
    "chat-system/pkg/utils"
)

type WebSocketHandler struct {
    hub *websocket.Hub
}

func NewWebSocketHandler(hub *websocket.Hub) *WebSocketHandler {
    return &WebSocketHandler{hub: hub}
}

func (h *WebSocketHandler) HandleWebSocket(w http.ResponseWriter, r *http.Request) {
    // Get JWT from query parameter
    token := r.URL.Query().Get("token")
    
    // If not in query, try Authorization header
    if token == "" {
        authHeader := r.Header.Get("Authorization")
        if strings.HasPrefix(authHeader, "Bearer ") {
            token = strings.TrimPrefix(authHeader, "Bearer ")
        }
    }

    if token == "" {
        http.Error(w, "Unauthorized: no token", http.StatusUnauthorized)
        return
    }

    claims, err := utils.ValidateJWT(token)
    if err != nil {
        http.Error(w, "Invalid token: "+err.Error(), http.StatusUnauthorized)
        return
    }

    h.hub.ServeWS(w, r, claims.UserID, claims.Username)
}