import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Turn off pull-to-refresh (students touch it by accident) without changing normal scrolling.
const noPull = document.createElement('style');
noPull.textContent = 'html,body{overscroll-behavior-y:none;overscroll-behavior-x:none;}';
document.head.appendChild(noPull);

createRoot(document.getElementById('root')!).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Automatic update: when a new version is deployed, the app notices it by itself and
// reloads quietly when the screen is hidden (never while the student is using it).
if (import.meta.env.PROD) {
  const bundles = (html: string) => (html.match(/\/assets\/[^"'\s>]+\.(?:js|css)/g) || []).sort().join('|');
  const loaded = Array.from(document.querySelectorAll('script[src],link[rel="stylesheet"]'))
    .map((el) => (el.getAttribute('src') || el.getAttribute('href') || ''))
    .filter((u) => u.includes('/assets/'))
    .map((u) => new URL(u, location.href).pathname)
    .sort()
    .join('|');
  let updateReady = false;

  const check = async () => {
    if (updateReady || !loaded) return;
    try {
      const res = await fetch(`/index.html?_v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const latest = bundles(await res.text());
      if (latest && latest !== loaded) updateReady = true;
    } catch {
      /* offline: try again later */
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (updateReady) location.reload();
    } else {
      check();
    }
  });
  setTimeout(check, 15000);
  setInterval(() => { if (!document.hidden) check(); }, 5 * 60 * 1000);
}
