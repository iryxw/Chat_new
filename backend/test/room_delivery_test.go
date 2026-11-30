package test

import (
    "bytes"
    "database/sql"
    "encoding/json"
    "fmt"
    "io"
    "net/http"
    "os"
    "strings"
    "testing"
    "time"

    "github.com/gorilla/websocket"
    _ "github.com/lib/pq"
)

// Explicitly opt in against a running test instance. Only accounts created here are removed.
func TestRoomDeliveryAndHistory(t *testing.T) {
    base := os.Getenv("CHAT_TEST_URL")
    if base == "" { t.Skip("set CHAT_TEST_URL and CHAT_TEST_DSN for integration checks") }
    db, err := sql.Open("postgres", os.Getenv("CHAT_TEST_DSN"))
    if err != nil { t.Fatal(err) }
    defer db.Close()
    var users []int
    defer func() {
        for _, id := range users {
            if _, err := db.Exec("DELETE FROM rooms WHERE created_by = $1", id); err != nil { t.Error(err) }
        }
        for _, id := range users {
            if _, err := db.Exec("DELETE FROM users WHERE id = $1", id); err != nil { t.Error(err) }
        }
    }()
    client := &http.Client{Timeout: 5 * time.Second}
    request := func(method, path, token string, body interface{}, result interface{}, status int) {
        t.Helper()
        data, _ := json.Marshal(body)
        req, _ := http.NewRequest(method, base+path, bytes.NewReader(data))
        req.Header.Set("Content-Type", "application/json")
        req.Header.Set("Authorization", "Bearer "+token)
        resp, err := client.Do(req)
        if err != nil { t.Fatal(err) }
        defer resp.Body.Close()
        if resp.StatusCode != status { data, _ := io.ReadAll(resp.Body); t.Fatalf("%s: HTTP %d: %s", path, resp.StatusCode, data) }
        if result != nil {
            if err := json.NewDecoder(resp.Body).Decode(result); err != nil { t.Fatal(err) }
        }
    }
    register := func(label string) string {
        t.Helper()
        name := fmt.Sprintf("delivery_%s_%d", label, time.Now().UnixNano())
        var result struct { Token string; User struct { ID int; NotificationsEnabled bool `json:"notifications_enabled"` } }
        request("POST", "/api/auth/register", "", map[string]interface{}{"username": name, "email": name+"@example.test", "password": "integration-only-password"}, &result, 200)
        users = append(users, result.User.ID)
        if !result.User.NotificationsEnabled { t.Fatal("new account notifications unexpectedly disabled") }
        return result.Token
    }
    sender, member, outsider := register("sender"), register("member"), register("outsider")
    createRoom := func(name string) int {
        var room struct { ID int }
        request("POST", "/api/rooms/create", sender, map[string]interface{}{"name": name, "description": "integration check", "is_private": true, "password": "room-password"}, &room, 201)
        return room.ID
    }
    room, emptyRoom := createRoom("delivery-check"), createRoom("empty-history-check")
    request("POST", "/api/rooms/join", member, map[string]interface{}{"room_id": room, "password": "room-password"}, nil, 200)
    dial := func(token string) *websocket.Conn {
        t.Helper()
        ws, resp, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(base,"http")+"/ws?token="+token,nil)
        if err != nil { t.Fatalf("websocket: %v (%v)",err,resp) }
        t.Cleanup(func(){ ws.Close() })
        return ws
    }
    readContent := func(ws *websocket.Conn, want string) {
        t.Helper()
        ws.SetReadDeadline(time.Now().Add(5*time.Second))
        for {
            var message struct { Content string; Type string }
            if err := ws.ReadJSON(&message); err != nil { t.Fatal(err) }
            if message.Type == "message" && message.Content == want { return }
        }
    }
    wsSender, wsMember, wsOtherDevice, wsOutsider := dial(sender), dial(member), dial(member), dial(outsider)
    // A join from the sender also ensures registration has been processed before sending.
    if err := wsSender.WriteJSON(map[string]interface{}{"type":"join", "room_id":room}); err != nil { t.Fatal(err) }
    send := func(content string) {
        t.Helper()
        if err := wsSender.WriteJSON(map[string]interface{}{"type":"message","room_id":room,"content":content}); err != nil { t.Fatal(err) }
        readContent(wsSender,content)
    }
    send("before-opening-room")
    readContent(wsMember,"before-opening-room")
    readContent(wsOtherDevice,"before-opening-room")
    t.Log("Unopened room and second device receive messages")
    if err := wsMember.WriteJSON(map[string]interface{}{"type":"leave","room_id":room}); err != nil { t.Fatal(err) }
    send("after-switching-room")
    readContent(wsMember,"after-switching-room")
    readContent(wsOtherDevice,"after-switching-room")
    wsMember.Close()
    send("while-disconnected")
    wsMember = dial(member)
    send("after-reconnect")
    readContent(wsMember,"after-reconnect")
    var history []struct { Content string }
    request("GET", fmt.Sprintf("/api/messages?room_id=%d",room), member, nil, &history,200)
    if len(history)!=4 { t.Fatalf("history has %d messages, expected 4",len(history)) }
    if history[2].Content!="while-disconnected" { t.Fatal("missed message absent from history") }
    t.Log("Switching rooms preserves delivery; reconnect recovers missed history")
    var empty json.RawMessage
    request("GET",fmt.Sprintf("/api/messages?room_id=%d",emptyRoom),sender,nil,&empty,200)
    if string(empty)!="[]" { t.Fatalf("empty history: %s",empty) }
    request("GET",fmt.Sprintf("/api/messages?room_id=%d",room),outsider,nil,nil,403)
    wsOutsider.SetReadDeadline(time.Now().Add(300*time.Millisecond))
    if _,_,err := wsOutsider.ReadMessage(); err == nil { t.Fatal("outsider received room data") }
    request("POST",fmt.Sprintf("/api/rooms/leave?id=%d",room),member,nil,nil,200)
    send("after-membership-removed")
    wsMember.SetReadDeadline(time.Now().Add(300*time.Millisecond))
    if _,_,err := wsMember.ReadMessage(); err == nil { t.Fatal("former member received room data") }
    t.Log("Outsiders and former members cannot receive messages or read history")
}
