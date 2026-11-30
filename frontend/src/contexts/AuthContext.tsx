import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api.ts';
import { User, AuthResponse } from '../types';
import toast from 'react-hot-toast';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  loading: boolean;
  checkAuth: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const checkAuth = async (): Promise<boolean> => {
    const storedToken = localStorage.getItem('token');
    const storedUser = localStorage.getItem('user');
    
    if (!storedToken || !storedUser) {
      setLoading(false);
      return false;
    }

    try {
      await api.get('/rooms');
      setToken(storedToken);
      setUser(JSON.parse(storedUser));
      setLoading(false);
      toast.success('Welcome back!', {
        duration: 2000,
        position: 'top-right',
      });
      return true;
    } catch (error) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      setToken(null);
      setUser(null);
      setLoading(false);
      return false;
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const login = async (username: string, password: string) => {
    toast.loading('Logging in...', { id: 'login' });
    try {
      const response = await api.post<AuthResponse>('/auth/login', { username, password });
      const { token, user } = response.data;
      setToken(token);
      setUser(user);
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));
      
      toast.success(`Welcome, ${user.username}!`, {
        id: 'login',
        duration: 3000,
        icon: '🎉',
      });
      
      window.location.href = '/';
    } catch (error: any) {
      console.error('Login error:', error);
      const errorMessage = error.response?.data || 'Invalid username or password';
      toast.error(errorMessage, {
        id: 'login',
        duration: 4000,
      });
      throw error;
    }
  };

  const register = async (username: string, email: string, password: string) => {
    toast.loading('Creating account...', { id: 'register' });
    try {
      const response = await api.post<AuthResponse>('/auth/register', { username, email, password });
      const { token, user } = response.data;
      setToken(token);
      setUser(user);
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));
      
      toast.success('Account created successfully!', {
        id: 'register',
        duration: 3000,
        icon: '✅',
      });
      
      setTimeout(() => {
        toast.success(`Welcome to Chat System, ${user.username}!`, {
          duration: 3000,
          icon: '🎉',
        });
      }, 500);
      
      window.location.href = '/';
    } catch (error: any) {
      console.error('Registration error:', error);
      const errorMessage = error.response?.data || 'Registration failed. Username or email may already exist.';
      toast.error(errorMessage, {
        id: 'register',
        duration: 4000,
      });
      throw error;
    }
  };

  const logout = () => {
    toast.success('Logged out successfully!', {
      duration: 2000,
      icon: '👋',
    });
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setTimeout(() => {
      window.location.href = '/login';
    }, 500);
  };

  return (
    <AuthContext.Provider value={{ user, token, login, register, logout, loading, checkAuth }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};