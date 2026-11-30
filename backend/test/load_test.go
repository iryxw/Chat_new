package test

import (
    "fmt"
    "sync"
    "testing"
    "time"

    "github.com/gorilla/websocket"
)

func TestLoad10KConnections(t *testing.T) {
    const numConnections = 10000
    var wg sync.WaitGroup
    connections := make([]*websocket.Conn, numConnections)
    
    startTime := time.Now()
    
    for i := 0; i < numConnections; i++ {
        wg.Add(1)
        go func(index int) {
            defer wg.Done()
            
            // Connect with JWT token
            url := fmt.Sprintf("ws://localhost:8080/ws?token=test-token-%d", index)
            conn, _, err := websocket.DefaultDialer.Dial(url, nil)
            if err != nil {
                t.Logf("Failed to connect %d: %v", index, err)
                return
            }
            connections[index] = conn
        }(i)
        
        // Rate limit to avoid overwhelming the server
        if i%100 == 0 {
            time.Sleep(10 * time.Millisecond)
        }
    }
    
    wg.Wait()
    
    connectionTime := time.Since(startTime)
    t.Logf("Established %d connections in %v", numConnections, connectionTime)
    
    // Test message broadcasting
    startMsgTime := time.Now()
    for i := 0; i < 100; i++ {
        if connections[i] != nil {
            msg := fmt.Sprintf(`{"type":"message","room_id":1,"content":"Load test message %d"}`, i)
            if err := connections[i].WriteMessage(websocket.TextMessage, []byte(msg)); err != nil {
                t.Logf("Failed to send message: %v", err)
            }
        }
    }
    
    t.Logf("Sent 100 messages in %v", time.Since(startMsgTime))
    
    // Cleanup
    for _, conn := range connections {
        if conn != nil {
            conn.Close()
        }
    }
}