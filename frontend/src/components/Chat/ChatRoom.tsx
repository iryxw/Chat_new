import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useWebSocketContext } from '../../contexts/WebSocketContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { Room, Message } from '../../types/index.ts';
import { MessageList } from './MessageList.tsx';
import { MessageInput } from './MessageInput.tsx';
import { RoomList } from './RoomList.tsx';
import toast from 'react-hot-toast';
import api from '../../services/api.ts';

interface ChatRoomProps {
  selectedRoom: Room | null;
  onSelectRoom: (room: Room | null) => void;  // разрешаем null
}

export const ChatRoom: React.FC<ChatRoomProps> = ({ selectedRoom, onSelectRoom }) => {
  const { user } = useAuth();
  const { notificationsEnabled, toggleNotifications, permission, requestPermission } = useNotifications();
  const {
    connected,
    messages,
    sendRoomMessage,
    addHistoryMessages,
    setCurrentRoomId,
  } = useWebSocketContext();
  const [roomMessages, setRoomMessages] = useState<Message[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Является ли текущий пользователь создателем комнаты
  const isCreator = selectedRoom ? selectedRoom.created_by === user?.id : false;

  // Загрузка истории
  const selectedRoomId = selectedRoom?.id;

  useEffect(() => {
    setCurrentRoomId(selectedRoomId ?? null);
    return () => setCurrentRoomId(null);
  }, [selectedRoomId, setCurrentRoomId]);

  useEffect(() => {
    if (!selectedRoomId || !connected) return;
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const loadHistory = async () => {
      try {
        const response = await api.get(`/messages?room_id=${selectedRoomId}&limit=50`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const historyMessages: Message[] = (response.data || []).map((msg: any) => ({
          ...msg,
          type: msg.type === 'text' ? 'message' : msg.type,
          room_id: selectedRoomId,
        }));
        addHistoryMessages(historyMessages);
      } catch (error: any) {
        if (controller.signal.aborted) return;
        console.error('Failed to load message history:', error);
        if (!error.response || error.response.status >= 500) {
          retryTimer = setTimeout(loadHistory, 3000);
        }
      }
    };
    loadHistory();
    return () => {
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [selectedRoomId, connected, addHistoryMessages]);

  // Фильтрация сообщений
  useEffect(() => {
    if (selectedRoom) {
      setRoomMessages(messages.filter((m) => m.room_id === selectedRoom.id));
    } else {
      setRoomMessages([]);
    }
  }, [messages, selectedRoom]);

  // Автоскролл вниз
  useLayoutEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [roomMessages]);

  // Удаление комнаты
  const handleDeleteRoom = async () => {
    if (!selectedRoom) return;
    const confirm = window.confirm(`⚠️ Delete room "${selectedRoom.name}" permanently?\nAll messages will be lost.`);
    if (!confirm) return;

    toast.loading('Deleting room...', { id: 'deleteRoom' });
    try {
      await api.delete(`/rooms/delete?id=${selectedRoom.id}`);
      toast.success(`Room "${selectedRoom.name}" deleted`, { id: 'deleteRoom', duration: 3000, icon: '🗑️' });
      // Сбросить выбранную комнату и закрыть настройки
      onSelectRoom(null);
      setShowSettings(false);
      localStorage.removeItem('selectedRoomId');
      // Уведомим другие компоненты (например, RoomList) через событие или просто перезагрузим список
      // Для простоты можно перезагрузить страницу, но лучше использовать event
      window.dispatchEvent(new Event('roomDeleted'));
    } catch (error: any) {
      toast.error('Failed to delete room: ' + (error.response?.data || 'Unknown error'), { id: 'deleteRoom' });
    }
  };

  const handleSendMessage = (content: string) => {
    if (selectedRoom && content.trim() && connected) {
      sendRoomMessage(selectedRoom.id, content);
    }
  };

  return (
    <div className="flex h-screen bg-gray-100">
      <RoomList selectedRoom={selectedRoom} onSelectRoom={onSelectRoom} />

      <div className="flex-1 flex flex-col">
        {selectedRoom ? (
          <>
            <div className="bg-white border-b px-6 py-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-semibold text-gray-800">{selectedRoom.name}</h2>
                  <p className="text-sm text-gray-500">{selectedRoom.description || 'No description'}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <div className={`text-xs flex items-center gap-1 ${connected ? 'text-green-600' : 'text-red-600'}`}>
                      <span className="w-2 h-2 rounded-full inline-block bg-current"></span>
                      {connected ? 'Connected' : 'Disconnected'}
                    </div>
                    <span className="text-xs text-gray-400">•</span>
                    <span className="text-xs text-gray-500">ID: {selectedRoom.id}</span>
                    <span className="text-xs text-gray-400">•</span>
                    <span className="text-xs text-gray-500">{selectedRoom.member_count || 0} members</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowSettings(!showSettings)}
                    className="p-2 hover:bg-gray-100 rounded-full transition"
                    title="Settings"
                  >
                    <svg className="w-6 h-6 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </button>
                </div>
              </div>

              {showSettings && (
                <div className="mt-4 pt-4 border-t space-y-4">
                  {/* Уведомления */}
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-medium text-gray-700">Push Notifications</h3>
                        <p className="text-xs text-gray-500">Get notified when you receive new messages</p>
                      </div>
                      <button
                        onClick={toggleNotifications}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${notificationsEnabled ? 'bg-blue-600' : 'bg-gray-300'}`}
                      >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${notificationsEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                      </button>
                    </div>
                    {permission !== 'granted' && notificationsEnabled && (
                      <button onClick={requestPermission} className="mt-2 text-xs text-blue-600 hover:underline">
                        Enable browser notifications
                      </button>
                    )}
                  </div>

                  {/* Кнопка удаления комнаты (только для создателя) */}
                  {isCreator && (
                    <div className="border-t border-red-200 pt-4">
                      <button
                        onClick={handleDeleteRoom}
                        className="w-full bg-red-600 text-white py-2 rounded-lg hover:bg-red-700 transition flex items-center justify-center gap-2"
                      >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                        Delete Room
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <MessageList messages={roomMessages} />
            <div ref={messagesEndRef} />
            <MessageInput onSendMessage={handleSendMessage} disabled={!connected} />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center">
            <svg className="w-24 h-24 text-gray-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            <p className="text-gray-500 text-lg">Select a room to start chatting</p>
            <p className="text-gray-400 text-sm mt-2">Create or join a room from the sidebar</p>
          </div>
        )}
      </div>
    </div>
  );
};