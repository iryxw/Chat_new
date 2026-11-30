import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext.tsx';
import axios from 'axios';
import toast from 'react-hot-toast';

interface NotificationContextType {
  notificationsEnabled: boolean;
  toggleNotifications: () => Promise<void>;
  permission: NotificationPermission;
  requestPermission: () => void;
  showNotification: (title: string, body: string) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

// Объявляем process для TypeScript (если не установлены типы Node)
declare const process: {
  env: {
    REACT_APP_API_URL?: string;
  };
};

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:8080/api';

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, token } = useAuth();
  const [notificationsEnabled, setNotificationsEnabled] = useState(user?.notifications_enabled || false);
  const [permission, setPermission] = useState<NotificationPermission>('default');

  useEffect(() => {
    if ('Notification' in window) {
      setPermission(Notification.permission);
    }
  }, []);

  useEffect(() => {
    if (user) {
      setNotificationsEnabled(user.notifications_enabled);
    }
  }, [user]);

  const requestPermission = async () => {
    if ('Notification' in window) {
      const result = await Notification.requestPermission();
      setPermission(result);
    }
  };

  const showNotification = (title: string, body: string) => {
    if (!notificationsEnabled) return;
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try {
        new Notification(title, { body });
        return;
      } catch (error) {
        console.warn('System notification unavailable', error);
      }
    }
    toast(`${title}: ${body}`, { duration: 5000 });
  };

  const toggleNotifications = async () => {
    if (!token) return;
    
    const newState = !notificationsEnabled;
    await axios.put(
      `${API_URL}/user/notifications`,
      { enabled: newState },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    
    setNotificationsEnabled(newState);
    
    if (user) {
      user.notifications_enabled = newState;
      localStorage.setItem('user', JSON.stringify(user));
    }
  };

  return (
    <NotificationContext.Provider
      value={{
        notificationsEnabled,
        toggleNotifications,
        permission,
        requestPermission,
        showNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};