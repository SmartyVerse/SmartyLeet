import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/global.css';
import { ToastProvider } from '../shared/components/Toast';
import { App } from './App';

const container = document.getElementById('root');
if (!container) throw new Error('SmartyLeet dashboard root element is missing.');

createRoot(container).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
