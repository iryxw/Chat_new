package websocket

import (
    "encoding/json"
    "log"
    "net/http"
    "time"

    "github.com/gorilla/websocket"
)

const (
    writeWait      = 10 * time.Second
    pongWait       = 60 * time.Second
    pingPeriod     = (pongWait * 9) / 10
    maxMessageSize = 512 * 1024
)

var upgrader = websocket.Upgrader{
    ReadBufferSize:  1024,
    WriteBufferSize: 1024,
    CheckOrigin: func(r *http.Request) bool {
        return true
    },
}

type Client struct {
    hub      *Hub
    conn     *websocket.Conn
    send     chan []byte
    userID   int
    username string
    rooms    map[int]bool
}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, userID int, username string) {
    log.Printf("[WS] New WebSocket connection request from user %d (%s)", userID, username)

    conn, err := upgrader.Upgrade(w, r, nil)
    if err != nil {
        log.Printf("[WS] Failed to upgrade connection: %v", err)
        return
    }

    client := &Client{
        hub:      h,
        conn:     conn,
        send:     make(chan []byte, 256),
        userID:   userID,
        username: username,
        rooms:    make(map[int]bool),
    }

    select {
    case h.register <- client:
        log.Printf("[WS] Client %d sent to register channel", userID)
    case <-time.After(5 * time.Second):
        log.Printf("[WS] Timeout sending client %d to register channel", userID)
        conn.Close()
        return
    }

    go client.writePump()
    go client.readPump()

    log.Printf("[WS] Client %d fully connected", userID)
}

func (c *Client) readPump() {
    defer func() {
        log.Printf("[READ] Client %d read pump exiting", c.userID)
        c.hub.unregister <- c
        c.conn.Close()
    }()

    c.conn.SetReadLimit(maxMessageSize)
    c.conn.SetReadDeadline(time.Now().Add(pongWait))
    c.conn.SetPongHandler(func(string) error {
        c.conn.SetReadDeadline(time.Now().Add(pongWait))
        return nil
    })

    for {
        _, message, err := c.conn.ReadMessage()
        if err != nil {
            if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
                log.Printf("[READ] WebSocket error for client %d: %v", c.userID, err)
            } else {
                log.Printf("[READ] Client %d connection closed: %v", c.userID, err)
            }
            break
        }

        var msg Message
        if err := json.Unmarshal(message, &msg); err != nil {
            log.Printf("[READ] Failed to parse message from client %d: %v", c.userID, err)
            continue
        }

        msg.UserID = c.userID
        msg.Username = c.username
        msg.CreatedAt = time.Now()
        log.Printf("[READ] Received message from client %d: Type=%s", c.userID, msg.Type)
        log.Printf("[READ] Sending to broadcast channel (current len=%d, cap=%d)", len(c.hub.broadcast), cap(c.hub.broadcast))

        // Отправляем в broadcast с таймаутом, чтобы не блокировать чтение
        select {
        case c.hub.broadcast <- &msg:
            log.Printf("[READ] Message sent to broadcast channel")
        case <-time.After(5 * time.Second):
            log.Printf("[READ] Timeout sending to broadcast channel, discarding message")
        }
    }
}

func (c *Client) writePump() {
    ticker := time.NewTicker(pingPeriod)
    defer func() {
        ticker.Stop()
        log.Printf("[WRITE] Client %d write pump exiting", c.userID)
        c.conn.Close()
    }()

    for {
        select {
        case message, ok := <-c.send:
            c.conn.SetWriteDeadline(time.Now().Add(writeWait))
            if !ok {
                c.conn.WriteMessage(websocket.CloseMessage, []byte{})
                return
            }

            w, err := c.conn.NextWriter(websocket.TextMessage)
            if err != nil {
                log.Printf("[WRITE] Client %d next writer error: %v", c.userID, err)
                return
            }
            w.Write(message)

            if err := w.Close(); err != nil {
                log.Printf("[WRITE] Client %d close writer error: %v", c.userID, err)
                return
            }
            log.Printf("[WRITE] Sent message to client %d", c.userID)

        case <-ticker.C:
            c.conn.SetWriteDeadline(time.Now().Add(writeWait))
            if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
                log.Printf("[WRITE] Client %d ping error: %v", c.userID, err)
                return
            }
        }
    }
}