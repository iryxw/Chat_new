package main

import (
    "context"
    "database/sql"
    "log"
    "net"
    "net/http"
    "os"
    "os/signal"
    "syscall"
    "time"

    "chat-system/internal/api/routes"
    "chat-system/internal/storage"
    "chat-system/internal/websocket"

    "github.com/joho/godotenv"
)

// cleanupOldMessages удаляет старые сообщения
func cleanupOldMessages(db *sql.DB) {
    log.Println("Starting cleanup scheduler for old messages...")

    // Запускаем очистку сразу при старте
    deleteOldMessages(db)

    // Затем каждый день
    ticker := time.NewTicker(24 * time.Hour)
    go func() {
        for range ticker.C {
            deleteOldMessages(db)
        }
    }()
}

func deleteOldMessages(db *sql.DB) {
    log.Println("Running cleanup of old messages (older than 30 days)...")

    // Удаляем сообщения старше 30 дней
    result, err := db.Exec("DELETE FROM messages WHERE created_at < NOW() - INTERVAL '30 days'")
    if err != nil {
        log.Printf("Error cleaning messages: %v", err)
        return
    }

    rows, _ := result.RowsAffected()
    log.Printf("Deleted %d old messages from messages table", rows)

    // Удаляем старые приватные сообщения
    result, err = db.Exec("DELETE FROM private_messages WHERE created_at < NOW() - INTERVAL '30 days'")
    if err != nil {
        log.Printf("Error cleaning private messages: %v", err)
        return
    }

    rows, _ = result.RowsAffected()
    log.Printf("Deleted %d old messages from private_messages table", rows)

    log.Println("Cleanup completed")
}

func main() {
    // Load .env
    if err := godotenv.Load(); err != nil {
        log.Println("No .env file found")
    }

    // Initialize storage
    db, err := storage.NewPostgresDB()
    if err != nil {
        log.Fatal("Failed to connect to database:", err)
    }
    defer db.Close()

    redisClient, err := storage.NewRedisClient()
    if err != nil {
        log.Fatal("Failed to connect to Redis:", err)
    }
    defer redisClient.Close()

    // Запускаем очистку старых сообщений
    cleanupOldMessages(db)

    // Initialize WebSocket Hub
    hub := websocket.NewHub(redisClient, db)
    go hub.Run()

    // Setup routes
    router := routes.SetupRoutes(db, redisClient, hub)

    // ========== НАСТРОЙКА СЕРВЕРА С УВЕЛИЧЕННЫМ BACKLOG ==========
    addr := ":" + getEnv("PORT", "8080")

    // Создаем listener с увеличенным backlog (размер очереди ожидания)
    listener, err := createListenerWithBacklog(addr, 20000)
    if err != nil {
        log.Fatal("Failed to create listener:", err)
    }

    srv := &http.Server{
        Handler:      router,
        ReadTimeout:  15 * time.Second,
        WriteTimeout: 15 * time.Second,
        IdleTimeout:  60 * time.Second,
    }

    // Graceful shutdown
    go func() {
        log.Printf("Server starting on %s", addr)
        if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
            log.Fatal("Server failed:", err)
        }
    }()
    // ============================================================

    quit := make(chan os.Signal, 1)
    signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
    <-quit
    log.Println("Shutting down server...")

    ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
    defer cancel()

    if err := srv.Shutdown(ctx); err != nil {
        log.Fatal("Server forced to shutdown:", err)
    }

    log.Println("Server exited")
}

func getEnv(key, defaultValue string) string {
    if value := os.Getenv(key); value != "" {
        return value
    }
    return defaultValue
}

// createListenerWithBacklog создает TCP-слушатель с заданным размером очереди (backlog)
func createListenerWithBacklog(addr string, backlog int) (net.Listener, error) {
    // Получаем адрес
    tcpAddr, err := net.ResolveTCPAddr("tcp", addr)
    if err != nil {
        return nil, err
    }

    // Создаем сокет
    fd, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, syscall.IPPROTO_TCP)
    if err != nil {
        return nil, err
    }

    // Устанавливаем опцию SO_REUSEADDR (позволяет переиспользовать адрес)
    err = syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1)
    if err != nil {
        syscall.Close(fd)
        return nil, err
    }

    // Привязываем к адресу
    sockaddr := &syscall.SockaddrInet4{Port: tcpAddr.Port}
    copy(sockaddr.Addr[:], tcpAddr.IP.To4())
    err = syscall.Bind(fd, sockaddr)
    if err != nil {
        syscall.Close(fd)
        return nil, err
    }

    // Слушаем с увеличенным backlog
    err = syscall.Listen(fd, backlog)
    if err != nil {
        syscall.Close(fd)
        return nil, err
    }

    log.Printf("Backlog increased to %d", backlog)

    // Преобразуем файловый дескриптор в net.Listener
    file := os.NewFile(uintptr(fd), "listener")
    listener, err := net.FileListener(file)
    if err != nil {
        file.Close()
        return nil, err
    }
    file.Close()

    return listener, nil
}