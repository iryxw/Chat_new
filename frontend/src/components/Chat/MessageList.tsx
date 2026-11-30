import React, { useState, useEffect, useRef } from 'react';
import { Message, Room } from '../../types';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useWebSocketContext } from '../../contexts/WebSocketContext.tsx';
import api from '../../services/api.ts';

interface MessageListProps {
  messages: Message[];
}

export const MessageList: React.FC<MessageListProps> = ({ messages }) => {
  const { user } = useAuth();
  const { sendDelete, sendForward } = useWebSocketContext();
  const [showForwardModal, setShowForwardModal] = useState(false);
  const [forwardMsgId, setForwardMsgId] = useState<number | null>(null);
  const [forwardTargetType, setForwardTargetType] = useState<'room' | 'user'>('room');
  const [forwardTargetId, setForwardTargetId] = useState<number | null>(null);
  const [availableRooms, setAvailableRooms] = useState<Room[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomsLoadError, setRoomsLoadError] = useState(false);
  
  // Реф для последнего сообщения
  const lastMessageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showForwardModal || forwardTargetType !== 'room') return;

    let active = true;
    setRoomsLoading(true);
    setRoomsLoadError(false);
    api.get('/rooms/mine')
      .then((response) => {
        if (active) setAvailableRooms(response.data || []);
      })
      .catch(() => {
        if (active) setRoomsLoadError(true);
      })
      .finally(() => {
        if (active) setRoomsLoading(false);
      });

    return () => { active = false; };
  }, [showForwardModal, forwardTargetType]);

  // Автоскролл к последнему сообщению при каждом обновлении списка
  useEffect(() => {
    if (lastMessageRef.current) {
      lastMessageRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages]); // срабатывает при любом изменении списка сообщений

  const formatTime = (date?: string) => {
    if (!date) return '';
    try {
      const d = new Date(date);
      if (isNaN(d.getTime())) return 'Just now';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Just now';
    }
  };

  const formatDate = (date?: string) => {
    if (!date) return '';
    try {
      const d = new Date(date);
      if (isNaN(d.getTime())) return 'Today';
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      if (d.toDateString() === today.toDateString()) return 'Today';
      if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
      return d.toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined
      });
    } catch {
      return '';
    }
  };

  const handleDelete = (messageId: number, roomId: number) => {
    if (window.confirm('Delete this message?')) {
      sendDelete(messageId, roomId);
    }
  };

  const handleForwardClick = (msgId: number) => {
    setForwardMsgId(msgId);
    setShowForwardModal(true);
  };

  const confirmForward = () => {
    if (forwardMsgId && forwardTargetId) {
      sendForward(forwardMsgId, forwardTargetType, forwardTargetId);
      setShowForwardModal(false);
      setForwardMsgId(null);
      setForwardTargetId(null);
    }
  };

  if (!messages || messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-gray-400">No messages yet. Be the first to send a message!</p>
      </div>
    );
  }

  let lastDate = '';

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {messages.map((message, index) => {
        const isOwn = message.user_id === user?.id;
        const isSystem = message.type === 'system';
        const messageDate = formatDate(message.created_at);
        const showDate = messageDate && messageDate !== lastDate;
        if (showDate) lastDate = messageDate;

        // Определяем, является ли это последним сообщением
        const isLast = index === messages.length - 1;

        if (isSystem) {
          return (
            <div key={index} ref={isLast ? lastMessageRef : null}>
              {showDate && (
                <div className="flex justify-center mb-4">
                  <div className="bg-gray-200 text-gray-600 text-xs px-3 py-1 rounded-full">
                    {messageDate}
                  </div>
                </div>
              )}
              <div className="flex justify-center">
                <div className="bg-gray-200 text-gray-600 text-sm px-4 py-2 rounded-full max-w-[80%]">
                  {message.content}
                </div>
              </div>
            </div>
          );
        }

        return (
          <div key={index} ref={isLast ? lastMessageRef : null}>
            {showDate && (
              <div className="flex justify-center mb-4">
                <div className="bg-gray-200 text-gray-600 text-xs px-3 py-1 rounded-full">
                  {messageDate}
                </div>
              </div>
            )}
            <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'} group`}>
              <div className={`relative max-w-[70%] ${isOwn ? 'bg-blue-600 text-white' : 'bg-white text-gray-800'} rounded-2xl shadow-sm px-4 py-2`}>
                {!isOwn && (
                  <div className="text-xs font-semibold mb-1 text-blue-600">
                    {message.username || `User ${message.user_id}`}
                  </div>
                )}
                <div className="break-words text-sm">{message.content}</div>
                <div className={`text-xs mt-1 ${isOwn ? 'text-blue-200' : 'text-gray-400'}`}>
                  {formatTime(message.created_at) || 'Just now'}
                </div>

                <div className="absolute -top-2 right-0 flex gap-1 opacity-0 group-hover:opacity-100 transition">
                  {isOwn && (
                    <button
                      onClick={() => handleDelete(message.id!, message.room_id!)}
                      className="bg-red-500 text-white rounded-full p-1 text-xs w-6 h-6 flex items-center justify-center hover:bg-red-600"
                      title="Delete"
                    >
                      🗑️
                    </button>
                  )}
                  <button
                    onClick={() => handleForwardClick(message.id!)}
                    className="bg-gray-500 text-white rounded-full p-1 text-xs w-6 h-6 flex items-center justify-center hover:bg-gray-600"
                    title="Forward"
                  >
                    ➡️
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {showForwardModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4">Forward Message</h3>
            <div className="mb-4">
              <label className="block text-sm font-medium mb-1">Forward to:</label>
              <select
                value={forwardTargetType}
                onChange={(e) => {
                  setForwardTargetType(e.target.value as 'room' | 'user');
                  setForwardTargetId(null);
                }}
                className="w-full border rounded-lg px-3 py-2"
              >
                <option value="room">Room</option>
                <option value="user">User (Private)</option>
              </select>
            </div>
            <div className="mb-4">
              <label className="block text-sm font-medium mb-1">
                {forwardTargetType === 'room' ? 'Room' : 'User ID'}
              </label>
              {forwardTargetType === 'room' ? (
                <select
                  value={forwardTargetId ?? ''}
                  onChange={(e) => setForwardTargetId(e.target.value ? Number(e.target.value) : null)}
                  disabled={roomsLoading || roomsLoadError || availableRooms.length === 0}
                  className="w-full border rounded-lg px-3 py-2 disabled:bg-gray-100"
                >
                  <option value="">
                    {roomsLoading ? 'Loading rooms...' : roomsLoadError ? 'Could not load rooms' : availableRooms.length ? 'Select a room' : 'No joined rooms'}
                  </option>
                  {availableRooms.map((room) => (
                    <option key={room.id} value={room.id}>{room.name}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="number"
                  value={forwardTargetId || ''}
                  onChange={(e) => setForwardTargetId(parseInt(e.target.value) || null)}
                  className="w-full border rounded-lg px-3 py-2"
                  placeholder="Enter user ID"
                />
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowForwardModal(false)}
                className="px-4 py-2 border rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={confirmForward}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Forward
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};