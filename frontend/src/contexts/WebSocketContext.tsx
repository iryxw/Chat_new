import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { Message } from '../types';
import { useAuth } from './AuthContext.tsx';
import { useNotifications } from './NotificationContext.tsx';
import toast from 'react-hot-toast';

interface WebSocketContextType {
  connected: boolean;
  messages: Message[];
  sendMessage: (message: any) => void;
  joinRoom: (roomId: number) => void;
  leaveRoom: (roomId: number) => void;
  sendRoomMessage: (roomId: number, content: string) => void;
  sendDelete: (messageId: number, roomId: number) => void;
  sendForward: (messageId: number, targetType: 'room' | 'user', targetId: number) => void;
  addHistoryMessages: (historyMessages: Message[]) => void;
  currentRoomId: number | null;
  setCurrentRoomId: (id: number | null) => void;
}

const WebSocketContext = createContext<WebSocketContextType | undefined>(undefined);

export const useWebSocketContext = () => {
  const context = useContext(WebSocketContext);
  if (!context) throw new Error('useWebSocketContext must be used within WebSocketProvider');
  return context;
};

const playNotificationSound = () => {
  try {
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.frequency.value = 880;
    gainNode.gain.value = 0.2;
    oscillator.start();
    gainNode.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 0.5);
    oscillator.stop(audioContext.currentTime + 0.5);
    if (audioContext.state === 'suspended') audioContext.resume();
  } catch (e) {
    console.warn('Audio notification not supported', e);
  }
};

export const WebSocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user } = useAuth();
  const { notificationsEnabled, showNotification } = useNotifications();
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [currentRoomId, setCurrentRoomId] = useState<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const isMounted = useRef(true);
  const isConnecting = useRef(false);
  const pendingMessagesRef = useRef<any[]>([]);
  const reconnectAttemptsRef = useRef(0);
  const MAX_RECONNECT_ATTEMPTS = 5;

  const currentRoomIdRef = useRef(currentRoomId);
  const notificationsEnabledRef = useRef(notificationsEnabled);
  const showNotificationRef = useRef(showNotification);
  const userIdRef = useRef(user?.id);

  useEffect(() => {
    currentRoomIdRef.current = currentRoomId;
  }, [currentRoomId]);

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
    showNotificationRef.current = showNotification;
  }, [notificationsEnabled, showNotification]);

  useEffect(() => {
    userIdRef.current = user?.id;
  }, [user?.id]);

  const processPendingMessages = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN && pendingMessagesRef.current.length) {
      pendingMessagesRef.current.forEach(msg => wsRef.current?.send(JSON.stringify(msg)));
      pendingMessagesRef.current = [];
    }
  }, []);

  const sendMessage = useCallback((message: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    } else {
      pendingMessagesRef.current.push(message);
    }
  }, []);

  const sendDelete = useCallback((messageId: number, roomId: number) => {
    sendMessage({ type: 'delete', message_id: messageId, room_id: roomId });
  }, [sendMessage]);

  const sendForward = useCallback((messageId: number, targetType: 'room' | 'user', targetId: number) => {
    sendMessage({ type: 'forward', message_id: messageId, target_type: targetType, target_id: targetId });
  }, [sendMessage]);

  const addHistoryMessages = useCallback((historyMessages: Message[]) => {
    setMessages(prev => {
      const existingIds = new Set(prev.map(m => m.id));
      const newMessages = historyMessages.filter(m => m.id && !existingIds.has(m.id));
      return [...newMessages, ...prev].sort((a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || (a.id || 0) - (b.id || 0)
      );
    });
  }, []);

  const connect = useCallback(() => {
    if (!token) return;
    if (isConnecting.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    if (wsRef.current?.readyState === WebSocket.CONNECTING) return;

    isConnecting.current = true;
    const baseWsUrl = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;

    const wsUrl = baseWsUrl.endsWith('/ws') 
        ? `${baseWsUrl}?token=${token}` 
        : `${baseWsUrl}/ws?token=${token}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!isMounted.current) return;
      setConnected(true);
      isConnecting.current = false;
      reconnectAttemptsRef.current = 0;
      processPendingMessages();
    };

    ws.onmessage = (event) => {
      if (!isMounted.current) return;
      try {
        const message: Message = JSON.parse(event.data);
        if (message.type === 'delete') {
          setMessages(prev => prev.filter(m => m.id !== message.message_id));
        } else {
          setMessages(prev => message.id && prev.some(m => m.id === message.id && m.room_id === message.room_id)
            ? prev : [...prev, message]);
          if (
            (message.type === 'message' || message.type === 'forward') &&
            message.user_id !== userIdRef.current &&
            notificationsEnabledRef.current &&
            (message.room_id !== currentRoomIdRef.current || document.hidden)
          ) {
            const title = `New message from ${message.username} (room #${message.room_id})`;
            const preview = message.content.length > 100 ? message.content.slice(0, 100) + '...' : message.content;
            if (document.hidden) {
              showNotificationRef.current(title, preview);
            } else {
              toast(`${title}: ${preview}`, { duration: 5000 });
            }
            playNotificationSound();
          }
        }
      } catch (error) {
        console.error('Failed to parse message:', error);
      }
    };

    ws.onclose = (event) => {
      if (!isMounted.current) return;
      setConnected(false);
      isConnecting.current = false;
      if (event.code !== 1000 && reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttemptsRef.current++;
        const delay = Math.min(3000 * reconnectAttemptsRef.current, 30000);
        reconnectTimeoutRef.current = setTimeout(() => {
          if (isMounted.current) connect();
        }, delay);
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      isConnecting.current = false;
    };
  }, [token, processPendingMessages]);

  useEffect(() => {
    isMounted.current = true;
    const handleBeforeUnload = () => wsRef.current?.close(1000, 'Page reload');
    window.addEventListener('beforeunload', handleBeforeUnload);
    connect();
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      isMounted.current = false;
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (wsRef.current) wsRef.current.close(1000, 'Component unmount');
      isConnecting.current = false;
    };
  }, [connect]);

  const joinRoom = useCallback((roomId: number) => {
    if (currentRoomId === roomId) return; 
    sendMessage({ type: 'join', room_id: roomId, content: '' });
  }, [sendMessage, currentRoomId]);

  const leaveRoom = useCallback((roomId: number) => {
    sendMessage({ type: 'leave', room_id: roomId, content: '' });
  }, [sendMessage]);

  const sendRoomMessage = useCallback((roomId: number, content: string) => {
    sendMessage({ type: 'message', room_id: roomId, content });
  }, [sendMessage]);

  return (
    <WebSocketContext.Provider value={{
      connected,
      messages,
      sendMessage,
      joinRoom,
      leaveRoom,
      sendRoomMessage,
      sendDelete,
      sendForward,
      addHistoryMessages,
      currentRoomId,
      setCurrentRoomId,
    }}>
      {children}
    </WebSocketContext.Provider>
  );
};