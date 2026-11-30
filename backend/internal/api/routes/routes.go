package routes

import (
    "database/sql"
    "net/http"

    "chat-system/internal/api/handlers"
    "chat-system/internal/api/middleware"
    "chat-system/internal/websocket"

    "github.com/redis/go-redis/v9"
)

func SetupRoutes(db *sql.DB, redis *redis.Client, hub *websocket.Hub) http.Handler {
    authHandler := handlers.NewAuthHandler(db)
    roomHandler := handlers.NewRoomHandler(db)
    wsHandler := handlers.NewWebSocketHandler(hub)
    messageHandler := handlers.NewMessageHandler(db)
    userHandler := handlers.NewUserHandler(db)

    mux := http.NewServeMux()

    // Public routes
    mux.HandleFunc("/api/auth/register", authHandler.Register)
    mux.HandleFunc("/api/auth/login", authHandler.Login)

    // WebSocket - важно! Без middleware
    mux.HandleFunc("/ws", wsHandler.HandleWebSocket)

    // Protected routes
    mux.HandleFunc("/api/rooms", middleware.AuthMiddleware(roomHandler.GetRooms))
    mux.HandleFunc("/api/rooms/mine", middleware.AuthMiddleware(roomHandler.GetMyRooms))
    mux.HandleFunc("/api/rooms/create", middleware.AuthMiddleware(roomHandler.CreateRoom))
    mux.HandleFunc("/api/rooms/join", middleware.AuthMiddleware(roomHandler.JoinRoom))
    mux.HandleFunc("/api/rooms/leave", middleware.AuthMiddleware(roomHandler.LeaveRoom))
    mux.HandleFunc("/api/messages", middleware.AuthMiddleware(messageHandler.GetMessages))
    mux.HandleFunc("/api/user/notifications", middleware.AuthMiddleware(userHandler.UpdateNotifications))
    mux.HandleFunc("/api/rooms/delete", middleware.AuthMiddleware(roomHandler.DeleteRoom))
    return corsMiddleware(mux)
}
func corsMiddleware(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        w.Header().Set("Access-Control-Allow-Origin", "http://localhost:3000")
        w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
        
        if r.Method == "OPTIONS" {
            w.WriteHeader(http.StatusOK)
            return
        }
        
        next.ServeHTTP(w, r)
    })
}