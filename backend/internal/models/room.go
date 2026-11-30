package models

import (
    "time"
)

type Room struct {
    ID          int       `json:"id"`
    Name        string    `json:"name"`
    Description string    `json:"description"`
    IsPrivate   bool      `json:"is_private"`
    Password    string    `json:"password,omitempty"`
    CreatedBy   int       `json:"created_by"`
    CreatedAt   time.Time `json:"created_at"`
    UpdatedAt   time.Time `json:"updated_at"`
    MemberCount int       `json:"member_count"`
}

type RoomMember struct {
    RoomID    int       `json:"room_id"`
    UserID    int       `json:"user_id"`
    JoinedAt  time.Time `json:"joined_at"`
    IsAdmin   bool      `json:"is_admin"`
}

type CreateRoomRequest struct {
    Name        string `json:"name" validate:"required,min=3,max=50"`
    Description string `json:"description" validate:"max=200"`
    IsPrivate   bool   `json:"is_private"`
    Password    string `json:"password,omitempty"`
}

type JoinRoomRequest struct {
    RoomID   int    `json:"room_id"`
    Password string `json:"password,omitempty"`
}