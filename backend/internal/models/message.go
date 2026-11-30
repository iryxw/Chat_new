package models

import (
    "time"
)

type Message struct {
    ID          int       `json:"id"`
    RoomID      int       `json:"room_id"`
    UserID      int       `json:"user_id"`
    Username    string    `json:"username"`
    Content     string    `json:"content"`
    Type        string    `json:"type"` // "text", "system", "private"
    RecipientID *int      `json:"recipient_id,omitempty"`
    CreatedAt   time.Time `json:"created_at"`
}

type PrivateMessage struct {
    RecipientID int    `json:"recipient_id"`
    Content     string `json:"content"`
}