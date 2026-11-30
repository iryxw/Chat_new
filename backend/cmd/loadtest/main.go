package main

import (
	"context"
	"flag"
	"fmt"
	"net/url"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"golang.org/x/time/rate"
)

const (
	connections = 10000   
	roomID      = 1
	messageText = "load test"
)

var (
	serverAddr = flag.String("addr", "127.0.0.1:8080", "server address")
	token      = flag.String("token", "", "JWT token")
)

func main() {
	flag.Parse()
	if *token == "" {
		panic("❌ token is required")
	}

	u := url.URL{
		Scheme:   "ws",
		Host:     *serverAddr,
		Path:     "/ws",
		RawQuery: "token=" + *token,
	}
	fmt.Printf("Connecting to %s\n", u.String())
	fmt.Printf("Starting %d connections...\n", connections)

	limiter := rate.NewLimiter(rate.Limit(100), 100) 
	ctx := context.Background()
	var wg sync.WaitGroup
	startAll := time.Now()
	var success int32
	var mu sync.Mutex

	for i := 0; i < connections; i++ {
		limiter.Wait(ctx)
		wg.Add(1)
		go func(id int) {
			defer wg.Done()

			conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
			if err != nil {
				return
			}
			defer conn.Close()

			// join room
			if err := conn.WriteJSON(map[string]interface{}{
				"type":    "join",
				"room_id": roomID,
			}); err != nil {
				return
			}

			// send message (no response expected)
			if err := conn.WriteJSON(map[string]interface{}{
				"type":    "message",
				"room_id": roomID,
				"content": messageText,
			}); err != nil {
				return
			}

			mu.Lock()
			success++
			mu.Unlock()
		}(i)
	}
	wg.Wait()

	fmt.Println("\n========== RESULTS ==========")
	fmt.Printf("Total attempts:    %d\n", connections)
	fmt.Printf("Successful:        %d\n", success)
	fmt.Printf("Success rate:      %.2f%%\n", float64(success)/float64(connections)*100)
	fmt.Printf("Total time:        %v\n", time.Since(startAll))
}