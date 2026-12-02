// Service worker: makes the Garage installable (Add to Home screen / Install app), which is what lets it appear
// in the phone's Share menu (manifest.json › share_target → /clip.html). It caches nothing; it only shows a
// small page when the phone has no connection.
const OFFLINE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Garage · offline</title>
<body style="font:15px system-ui,sans-serif;background:#2b2b2b;color:#e1e1e1;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
<div><div style="font-size:40px">🚗</div><p>No connection to the Garage right now.</p>
<button onclick="location.reload()" style="font:inherit;padding:8px 16px;border-radius:6px;border:0;background:#4772b3;color:#fff">Try again</button></div>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;   // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
