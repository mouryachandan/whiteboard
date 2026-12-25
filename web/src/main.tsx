import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from './state/AuthContext';
import { ToastProvider } from './state/ToastContext';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ToastProvider>
  </React.StrictMode>,
);
