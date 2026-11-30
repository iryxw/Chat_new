export interface User {
  id: number;
  username: string;
  email: string;
  notifications_enabled: boolean;
  created_at: string;
}

export interface Room {
  id: number;
  name: string;
  description: string;
  is_private: boolean;
  created_by: number;        // ← добавлено
  created_at: string;
  member_count: number;
}

export interface Message {
  id?: number;
  type: 'message' | 'private' | 'system' | 'delete' | 'forward';
  room_id?: number;
  user_id: number;
  username: string;
  content: string;
  recipient_id?: number;
  message_id?: number;
  target_type?: 'room' | 'user';
  target_id?: number;
  created_at: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}