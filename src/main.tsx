import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AlertHost } from './alerts';
import { start } from './data/sync';
import './fonts.css';
import './styles.css';

// Connect to the office PC (login check, then all data and live updates).
start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <AlertHost />
  </StrictMode>,
);

// Offline support in a web browser (production builds only; the desktop window loads files from disk).
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* the app still works online without it */
    });
  });
}
