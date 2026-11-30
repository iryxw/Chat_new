import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { NotificationProvider } from './contexts/NotificationContext.tsx';
import { Login } from './components/Auth/Login.tsx';
import { Register } from './components/Auth/Register.tsx';
import { WebSocketProvider } from './contexts/WebSocketContext.tsx';
import { ChatRoom } from './components/Chat/ChatRoom.tsx';
import { Room } from './types';

function AppContent() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);

  useEffect(() => {
    if (!loading) {
      // Если пользователь не авторизован и пытается зайти не на страницу регистрации
      if (!user && location.pathname !== '/register') {
        navigate('/login');
      }
      // Если пользователь авторизован и пытается зайти на login или register
      else if (user && (location.pathname === '/login' || location.pathname === '/register')) {
        navigate('/');
      }
    }
  }, [user, loading, location.pathname, navigate]);

  useEffect(() => {
    setSelectedRoom(null);
  }, [user?.id]);

  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }

  if (user) {
    return (
      <WebSocketProvider key={user.id}>
        <ChatRoom selectedRoom={selectedRoom} onSelectRoom={setSelectedRoom} />
      </WebSocketProvider>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="*" element={<Navigate to="/login" />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <AppContent />
      </NotificationProvider>
    </AuthProvider>
  );
}

export default App;