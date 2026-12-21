// Service worker: makes Peeg installable (Add to Home screen / Install app, which puts it in the phone's Share menu:
// manifest.json › share_target → /clip.html) and lets it work at the car with a bad or no connection (owner request 37).
//
// Network first: every page, script, style and API read goes to the server as usual, and a copy of the answer is kept
// in the browser. When the server can't be reached (or takes longer than NET_WAIT with a copy on hand) the last copy is
// used, marked with the header X-Peeg-Cache: 1 so the app can say it's offline. Stored photos / PDFs never change, so a
// kept copy is used straight away. Not kept: sign-in, admin, LEMON, store lookups, uploads, polling. Edits made offline
// are kept by the app itself (workspace.js, localStorage) and sent when the connection is back.
// Signing out deletes everything kept here (main.js › signOut).
const CACHE = 'peeg-data-v1';
const MAX_ENTRIES = 600;
const NET_WAIT = 6000;
const SKIP = [/^\/api\/auth\//, /^\/api\/admin\//, /^\/api\/cars\/[^/]+\/(rev|inbox|recalls|activity)$/, /^\/api\/fun/, /^\/lemon\//, /^\/api\/manuals\/uploads/,
  /^\/api\/(link|compare|vehicle|rockauto|partsgeek|invite|notify|discord|tracking|calendar)/, /^\/cal\//, /^\/api\/health$/, /^\/login\.html/, /^\/sw\.js$/];
const CDN = ['https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const FOREVER = /^\/api\/cars\/[^/]+\/files\/[0-9a-f]{16}$|^\/lib\/(npm|gstatic)\//;   // stored files and pinned libraries never change

const OFFLINE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Peeg · offline</title>
<body style="font:15px system-ui,sans-serif;background:#2b2b2b;color:#e1e1e1;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
<div><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="#9a9a9a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15h18l-1.6-4.2L15 10l-2.5-3.5h-5L5 10l-1.6 1z"/><circle cx="7.5" cy="16" r="2.2"/><circle cx="16.5" cy="16" r="2.2"/></svg><p>No connection to Peeg right now, and this page wasn't opened here before.</p>
<button onclick="location.reload()" style="font:inherit;padding:8px 16px;border-radius:6px;border:0;background:#4772b3;color:#fff">Try again</button></div>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => {
  if (e.data === 'clear') e.waitUntil(caches.delete(CACHE));
});

function keep(req) {
  if (req.method !== 'GET' || req.headers.has('range')) return false;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) return !SKIP.some(r => r.test(u.pathname));
  return CDN.includes(u.origin);
}

async function marked(res) {
  const h = new Headers(res.headers);
  h.set('X-Peeg-Cache', '1');
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: h });
}

let puts = 0;
async function store(req, res) {
  // only whole, plain answers (not a sign-in redirect, an error or a partial file)
  if (!res || res.status !== 200 || res.redirected || (res.type !== 'basic' && res.type !== 'cors')) return;
  const c = await caches.open(CACHE);
  await c.put(req, res);
  if (++puts % 25 === 0) {   // trim the oldest entries now and then
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await c.delete(k);
  }
}

async function networkFirst(e) {
  const req = e.request;
  const c = await caches.open(CACHE);
  const kept = await c.match(req, { ignoreVary: true });
  const net = fetch(req).then((res) => { e.waitUntil(store(req, res.clone()).catch(() => {})); return res; });
  if (!kept) {
    try { return await net; } catch (err) {
      if (req.mode === 'navigate') return new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      throw err;
    }
  }
  const slow = new Promise((resolve) => setTimeout(() => resolve('slow'), NET_WAIT));
  try {
    const first = await Promise.race([net, slow]);
    if (first !== 'slow') return first;
  } catch { /* offline */ }
  return marked(kept);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (!keep(req)) {
    if (req.mode === 'navigate') e.respondWith(fetch(req).catch(() => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;   // straight to the network
  }
  const u = new URL(req.url);
  if (u.origin === self.location.origin && FOREVER.test(u.pathname)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req)).then(hit => hit || fetch(req).then(res => { e.waitUntil(store(req, res.clone()).catch(() => {})); return res; })));
    return;
  }
  e.respondWith(networkFirst(e));
});
