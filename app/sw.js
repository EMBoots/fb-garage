// Service worker: makes Peeg installable (Add to Home screen / Install app), which is what lets it appear
// in the phone's Share menu (manifest.json › share_target → /clip.html). It caches nothing; it only shows a
// small page when the phone has no connection.
const OFFLINE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Peeg · offline</title>
<body style="font:15px system-ui,sans-serif;background:#2b2b2b;color:#e1e1e1;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
<div><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="#9a9a9a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15h18l-1.6-4.2L15 10l-2.5-3.5h-5L5 10l-1.6 1z"/><circle cx="7.5" cy="16" r="2.2"/><circle cx="16.5" cy="16" r="2.2"/></svg><p>No connection to Peeg right now.</p>
<button onclick="location.reload()" style="font:inherit;padding:8px 16px;border-radius:6px;border:0;background:#4772b3;color:#fff">Try again</button></div>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;   // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
