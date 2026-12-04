import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { requestPersistentStorage, seedIfEmpty } from './db';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

requestPersistentStorage();
seedIfEmpty();

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !import.meta.env.DEV) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* sw.js가 없는 환경(미리보기 등)에서는 조용히 무시 */
    });
  });
}
