import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement
);

root.render(
  // Убираем StrictMode, чтобы избежать двойного подключения WebSocket
  <BrowserRouter>
    <App />
    <Toaster position="top-right" />
  </BrowserRouter>
);