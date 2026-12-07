import { Viewer, OUTER_LAYERS } from './viewer.js';
import { Manual, MANUAL_LABEL, MANUAL_SHORT, extractSteps, manualFits } from './manual.js';
import { Workspace, TRASHABLE, TRASH_DAYS, harborFreightUrl, amazonUrl, summitUrl, sourceOf, cleanUrl, safeUrl } from './workspace.js';
import { PARTS, LAYERS, PART_BY_ID, LAYER_BY_ID, partName, rankParts } from './parts.js';
import { TEMPLATES, templateInfo, templateOptions, tplKey, resolveAuto, CATALOG_INDEX } from './car.js';
import { BODY, BRANDS, catalogModels } from './catalog.js';
import { Toolbox } from './toolbox.js';
import { readDocument, preparePhoto, parseReport } from './scan.js';
import { DSTATUS, KINDS, isDiag, newDiag, node as diagNode, subCheck, byId, kids, rootOf, loose, suspects, summary as diagSummary, pathText, removeNode, dropSubCheck, asText as diagText, edge, edgeLabel, newLabel, moveNode } from './diag.js';

// ================================================================ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** a stored link for an href: only http(s) links, escaped; anything else becomes a dead link */
const extLink = (u) => esc(safeUrl(u) || '#');
/** HTML from somewhere else (a manual page, rendered markdown) made safe to put in the page: DOMPurify, or when its CDN didn't
 *  load, a strict fallback that drops scripts, frames, forms and every on…= attribute / script link. */
function cleanHtml(html) {
  if (window.DOMPurify) return window.DOMPurify.sanitize(html);
  const t = document.createElement('template');
  t.innerHTML = html;
  t.content.querySelectorAll('script,iframe,frame,frameset,object,embed,form,base,meta,link,style,svg,math,template').forEach(n => n.remove());
  for (const el of t.content.querySelectorAll('*')) for (const a of [...el.attributes]) {
    if (/^on/i.test(a.name) || (/^(href|src|action|formaction|xlink:href|srcdoc)$/i.test(a.name) && !/^\s*(https?:|\/|#|\.|[\w-]+(\/|\.|$))/i.test(a.value))) el.removeAttribute(a.name);
  }
  return t.innerHTML;
}
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
const store = {
  get(k, d) { try { const v = localStorage.getItem('garage:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('garage:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
/** a short message at the bottom; action = { label, go } adds a button (e.g. Undo) and keeps it up longer */
function toast(msg, action = null) {
  const t = $('#toast');
  t.textContent = msg;
  if (action) {
    const b = h(`<button class="btn sm toast-act">${esc(action.label)}</button>`);
    b.onclick = () => { t.classList.add('hidden'); action.go(); };
    t.append(b);
  }
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), action ? 7000 : 2600);
}
// light / dark (js/theme.js applies the saved one before the page draws)
const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function setTheme(t) {
  if (t === 'light') document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme;
  store.set('theme', t);
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const money = (v) => { const n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; };
const fmtMoney = (n) => '$' + n.toFixed(2);
const timeAgo = (iso) => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return Math.floor(s / 86400) + 'd ago';
};
const _fetch = window.fetch.bind(window);
window.fetch = async (url, opts = {}) => {
  const same = typeof url === 'string' && url.startsWith('/');
  const r = await _fetch(url, same ? { ...opts, headers: { 'X-Garage': '1', ...(opts.headers || {}) } } : opts);
  if (same && r.status === 401 && !url.startsWith('/api/auth/')) {
    location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.hash);
  }
  return r;
};
const api = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body && JSON.stringify(opts.body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

const I = {
  outliner: '<svg viewBox="0 0 24 24"><path d="M4 5h6M8 10h8M8 15h8M8 20h8M6 5v15"/></svg>',
  manual: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7M8 11h7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  notes: '<svg viewBox="0 0 24 24"><path d="M5 3h14v12l-6 6H5z"/><path d="M13 21v-6h6"/></svg>',
  checklists: '<svg viewBox="0 0 24 24"><path d="m4 6 2 2 3-3M4 13l2 2 3-3M4 20l2 2 3-3"/><path d="M12 7h8M12 14h8M12 21h8"/></svg>',
  shopping: '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 11h11l2-8H6.3"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/></svg>',
  part: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M3 15h18l-1.6-4.2L15 10l-2.5-3.5h-5L5 10l-1.6 1z"/><circle cx="7.5" cy="16" r="2.2"/><circle cx="16.5" cy="16" r="2.2"/></svg>',
  paint: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
  eyeoff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.6 6.6C3.7 8.3 2 12 2 12s3.5 6 10 6a9.7 9.7 0 0 0 4.4-1"/></svg>',
  mesh: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  page: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/></svg>',
  garage: '<svg viewBox="0 0 24 24"><path d="M3 10 12 4l9 6v10H3z"/><path d="M7 20v-6h10v6"/></svg>',
  history: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  projects: '<svg viewBox="0 0 24 24"><path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/></svg>',
  toolbox: '<svg viewBox="0 0 24 24"><path d="M3 9h18v11H3z"/><path d="M8 9V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3M3 14h18M10 14v2h4v-2"/></svg>',
  diag: '<svg viewBox="0 0 24 24"><path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6z"/><path d="M12 8v4M6 16v-4h12v4"/></svg>',
  people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 4.6a3.2 3.2 0 0 1 0 6.4M18 14.5a6 6 0 0 1 3 5.5"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 4H6l4-4z"/><path d="M12 13v8"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
  clip: '<svg viewBox="0 0 24 24"><path d="M20 11.5 12.5 19a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-7.4 7.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7.6"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>',
  recall: '<svg viewBox="0 0 24 24"><path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.01"/></svg>',
  maint: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/></svg>',
  cards: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="11" height="16" rx="1.5"/><path d="M9 6.6 4.7 7.7a1.5 1.5 0 0 0-1.1 1.8l2.8 10.9a1.5 1.5 0 0 0 1.8 1.1L14.5 20"/><path d="m14.5 8 2 3-2 3-2-3z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
};
// a line icon inline with text (lists, rows, buttons); k = a key of I
const ic = (k) => `<span class="li-ic">${I[k] || ''}</span>`;

// ================================================================ state
const manual = new Manual();
let viewer, garage, car, ws, me;
const toolbox = new Toolbox();   // the signed-in person's tools, shared by all their cars
const LEFT_TABS = [
  ['outliner', 'Outliner'], ['manual', 'Manual browser'], ['search', 'Full-text search'],
  ['projects', 'Projects'], ['notes', 'Notes'], ['checklists', 'Checklists'], ['history', 'Service history'], ['shopping', 'Shopping list'], ['toolbox', 'Toolbox'],
];
const PROP_TABS = [['part', 'Part'], ['car', 'Car'], ['paint', 'Paint']];
const state = {
  left: store.get('left', 'outliner'),
  prop: 'part',
  tabs: [],
  active: 'garage',
  part: null,
  recentPages: store.get('recentPages', []),
  ov: store.get('overlays', { stickies: true, pins: false, grid: true }),
  olOpen: new Set(store.get('olOpen', ['body', 'engine'])),
};
const pname = (id) => partName(PART_BY_ID[id], car);
// parts the open car's 3D model has (layout-specific parts like transaxle vs. driveshaft), plus mesh-less `virtual` parts
const carParts = () => PARTS.filter(p => p.virtual || viewer?.meshesByPart?.[p.id]);
const mClass = (m) => 'm' + Math.max(0, (car?.manuals || []).indexOf(m)) % 3;
const mBadge = (m) => `<span class="badge ${mClass(m)}">${esc(MANUAL_SHORT[m] || m)}</span>`;

// ================================================================ boot
// the clipper button is for dragging to the bookmarks bar; clicked here it just says so (no inline onclick: the page's CSP forbids them)
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('a.bookmarklet')) return;
  e.preventDefault();
  alert('Drag this button to your bookmarks bar, then click it on a product page.');
});
// Text boxes keep the height you drag them to. Pages are redrawn all the time (switching tabs, saving, someone else's change
// syncing in), which used to put a box back to its rows="…" height. A textarea with data-size="<key>" remembers its height per
// key (localStorage garage:taSize), so every project's Goal box opens at the size you last gave one.
function bindTextSizes() {
  const sizes = store.get('taSize', {});
  const apply = (ta) => { const px = sizes[ta.dataset.size]; if (px) ta.style.height = px + 'px'; };
  let drag = null;   // the box the mouse went down on: only a resize the person makes is saved, not a redraw
  const ro = new ResizeObserver((es) => {
    for (const e of es) {
      const ta = e.target;
      if (!ta.isConnected) { ro.unobserve(ta); continue; }
      if (drag !== ta) continue;
      const px = Math.round(ta.getBoundingClientRect().height);
      if (px > 10 && sizes[ta.dataset.size] !== px) { sizes[ta.dataset.size] = px; store.set('taSize', sizes); }
    }
  });
  document.addEventListener('pointerdown', (e) => { drag = e.target.closest?.('textarea[data-size]') || null; }, true);
  const seen = new WeakSet();
  const found = (ta) => { apply(ta); if (!seen.has(ta)) { seen.add(ta); ro.observe(ta); } };
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('textarea[data-size]')) found(n); else n.querySelectorAll('textarea[data-size]').forEach(found);
    }
  }).observe(document.body, { childList: true, subtree: true });
  $$('textarea[data-size]').forEach(found);
}
async function boot() {
  bindTextSizes();
  $('#props').innerHTML = `<div class="insp-empty"><span class="spinner"></span> Loading manuals…</div>`;
  [me, garage] = await Promise.all([api('/api/me'), api('/api/garage'), manual.load(), toolbox.load()]);
  toolbox.addEventListener('change', () => refreshToolboxViews());
  toolbox.addEventListener('remote', () => refreshToolboxViews());
  toolbox.addEventListener('error', (e) => toast('Toolbox save failed: ' + e.detail));
  window.addEventListener('focus', () => toolbox.refresh());
  $('#username').textContent = me.user + (me.admin ? ' · admin' : '');

  viewer = new Viewer($('#viewport'), {
    onSelect: (id) => selectPart(id, { fromViewer: true }),
    onHover: onViewportHover,
    onFrame: onFrame,
    onView: () => updateVpInfo(),
  });

  bindChrome();
  bindViewportUI();
  bindGlobalSearch();
  bindKeys();
  renderVtabs();
  $('#userchip').onclick = (e) => { e.stopPropagation(); openMenu('account', $('#userchip')); };
  if (!garage.cars.length) return firstCar();
  await switchCar(garage.active || garage.cars[0].id, { initial: true });
  setInterval(pullInbox, 5000);
  window.addEventListener('focus', pullInbox);
}

async function pullInbox() {
  if (!ws || document.hidden || ws.readOnly) return;
  const n = await ws.pullInbox();
  if (n) {
    toast(`${n} item${n > 1 ? 's' : ''} arrived from the clipper`);
    const t = state.tabs.find(x => x.type === 'shopping');
    if (t && state.active === t.id) renderDoc(t);
  }
}

// ================================================================ garage / cars
// the user's car order + last open car
const saveGarage = debounce(() => api('/api/garage', { method: 'PUT', body: { active: garage.active, order: garage.cars.map(c => c.id) } }).catch(e => toast('Garage save failed: ' + e.message)), 500);
// the car itself (details, paint, manuals…) – shared by everyone who has access to it
const CAR_LOCAL = ['role', 'owner', 'shares', 'id'];
const saveCar = debounce((c) => {
  const body = Object.fromEntries(Object.entries(c).filter(([k]) => !CAR_LOCAL.includes(k)));
  const key = 'peeg:pending:car:' + c.id;
  api('/api/cars/' + c.id, { method: 'PUT', body }).then(() => { try { localStorage.removeItem(key); } catch { /* ignore */ } }).catch(e => {
    if (!(e instanceof TypeError) && navigator.onLine !== false) return toast('Car save failed: ' + e.message);
    try { localStorage.setItem(key, JSON.stringify(body)); } catch { /* full */ }   // no connection: sent when it's back
    toast("No connection: the car's details are kept here and saved when it's back");
  });
}, 500);
/** car details changed while offline (saveCar): send them now */
function flushCarPending() {
  let keys = [];
  try { keys = Object.keys(localStorage).filter(k => k.startsWith('peeg:pending:car:')); } catch { return; }
  for (const k of keys) {
    let body;
    try { body = JSON.parse(localStorage.getItem(k)); } catch { localStorage.removeItem(k); continue; }
    api('/api/cars/' + k.slice('peeg:pending:car:'.length), { method: 'PUT', body }).then(() => localStorage.removeItem(k)).catch(e => { if (!(e instanceof TypeError)) localStorage.removeItem(k); });
  }
}
window.addEventListener('online', flushCarPending);
const canEdit = () => car && car.role !== 'view';
const isOwner = () => car && car.role === 'owner';
const ownerLabel = (c) => c.role === 'owner' ? '' : ` · shared by ${c.owner}${c.role === 'view' ? ' (view only)' : ''}`;
/** accounts that share the open car (owner first); empty while only its owner has it */
const carPeople = () => car && (car.shares || []).length ? [car.owner, ...car.shares.map(x => x.user)] : [];
const youOr = (u) => u === me?.user ? 'You' : u;
/** "who spent what" under a total, on shared cars. pairs = [[buyer, amount]]; '' = nobody named */
function spentSplit(pairs, inline = false) {
  const ppl = carPeople();
  if (!ppl.length) return '';
  const by = new Map();
  for (const [u, n] of pairs) if (n) by.set(u || '', (by.get(u || '') || 0) + n);
  if (!by.size) return '';
  const order = [...new Set([me.user, ...ppl])].filter(u => by.has(u));   // you first, then the owner and the others
  order.push(...[...by.keys()].filter(u => u && !order.includes(u)), ...(by.has('') ? [''] : []));
  return `<div class="spent-split${inline ? ' inline' : ''}" title="Who spent what">${order.map(u => `<div><i>${u ? esc(youOr(u)) : 'Not marked'}</i><em>${fmtMoney(by.get(u))}</em></div>`).join('')}</div>`;
}
/** "bought by / paid by" picker for a shopping item or history entry on a shared car */
const buyerSel = (val, attrs = '') => `<select ${attrs}><option value="">Not marked</option>${[...new Set([...carPeople(), ...(val ? [val] : [])])].map(u => `<option value="${esc(u)}" ${u === val ? 'selected' : ''}>${esc(u === me.user ? u + ' (you)' : u)}</option>`).join('')}</select>`;

/** brand-new account with no cars yet */
function firstCar() {
  $('#carname').textContent = 'No cars yet';
  $('#props').innerHTML = `<div class="insp-empty"><h3>Welcome, ${esc(me.user)}</h3><p>Add your first car to get started, or ask someone to share theirs with you.</p><button class="btn primary" id="fc-add">+ Add a car</button></div>`;
  $('#fc-add').onclick = openAddCar;
  $('#leftpanel').innerHTML = '';
  openAddCar();
}

async function switchCar(id, { initial = false } = {}) {
  if (ws && ws.status === 'unsaved') await ws.save();
  ws?.stopSync();
  car = garage.cars.find(c => c.id === id) || garage.cars[0];
  car.paint ||= { body: '#6d1a2a', roof: '#2b1418', interior: '#8a6e57', finish: 'metallic', overrides: {} };
  car.paint.overrides ||= {};
  if (garage.active !== car.id) { garage.active = car.id; saveGarage(); }
  manual.use(car.manuals || []);
  ws = new Workspace(car, me.user);
  ws.addEventListener('status', e => {
    const el = $('#savestate');
    el.className = 'savestate ' + e.detail;
    el.textContent = { saved: 'Saved', saving: 'Saving…', unsaved: 'Unsaved', error: 'Save failed', offline: ws.hasPending ? 'Offline · kept here' : 'Offline', loading: '…', readonly: 'View only' }[e.detail];
    el.title = e.detail === 'error' ? (ws.lastError || '') : e.detail === 'readonly' ? `${car.owner} shared this car with you as view-only`
      : e.detail === 'offline' ? `No connection to the server. You're looking at the last copy this browser kept${ws.hasPending ? '; your changes are kept here and sent when the connection is back' : ''}.` : '';
  });
  ws.addEventListener('readonly', async () => {
    toast(`View only: ${car.owner} shared this car without edit rights, so changes aren't saved`);
    await ws.load();
    refreshAfterChange(true, true);
  });
  ws.addEventListener('remote', () => { importTools(); refreshAfterChange(true); });
  ws.addEventListener('change', () => { importTools(); refreshAfterChange(false); });
  await ws.load();
  dropTrashFiles(ws.purgeTrash());   // entries older than TRASH_DAYS leave the trash (and their files go)
  importTools();
  ws.startSync();
  viewer.loadCar(car);
  viewer.preset('all');
  $$('#presets button').forEach(b => b.classList.toggle('on', b.dataset.preset === 'all'));
  ['xray', 'explode', 'isolate'].forEach(k => $('#btn-' + k).classList.remove('on'));
  viewer.setFloor(state.ov.grid);
  setTimeout(() => viewer.view('iso'), initial ? 80 : 0);
  state.part = null;
  // tabs are remembered per car
  state.tabs = [{ id: 'garage', type: 'garage', title: '3D Garage' }];
  const saved = store.get('tabs:' + car.id, null);
  state.active = 'garage';
  if (saved?.tabs) {
    for (const t of saved.tabs) if (t.type !== 'garage' && validTab(t)) state.tabs.push(t);
    if (state.tabs.some(t => t.id === saved.active)) state.active = saved.active;
  }
  $('#carname').textContent = car.name + (car.nickname ? ` “${car.nickname}”` : '');
  $('#carswatch').style.background = car.paint.body;
  document.title = car.name + ' · Peeg';
  setLeft(state.left);
  setProp('part');
  renderTabs();
  showTab(state.active);
  updateVpInfo();
  updateStatus();
  renderStickies();
  renderPins();
}

/** re-draw what depends on the workspace; remote = someone else's save arrived (or a merge) */
function refreshAfterChange(remote, quiet = false) {
  if (['notes', 'checklists', 'shopping', 'outliner', 'history', 'projects'].includes(state.left)) renderLeft();
  const ae = document.activeElement;
  const editing = (ae?.closest?.('#view-doc') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) || ae?.isContentEditable;
  const cur = state.tabs.find(x => x.id === state.active);
  if (cur && !['garage', 'page', 'section'].includes(cur.type) && (remote || ['history', 'projects', 'ckboard', 'maint', 'recalls'].includes(cur.type)) && !editing) renderDoc(cur);
  if (state.part && state.prop === 'part') {
    renderLinks();
    const hb = $('#i-hist');
    if (hb) { partHistory(hb, state.part); const bd = hb.closest('details')?.querySelector('[data-badge]'); if (bd) bd.textContent = ws.historyForPart(state.part).length; }
  }
  renderStickies();
  renderPins();
  renderTabs();
  updateStatus();
  if (remote && !editing && !quiet) toast('Updated with changes from another session');
}
/** tools bought on this car's shopping list (kind Tool, ordered or in hand) go into the buyer's toolbox
 *  (the item's "bought by", else the car's owner) */
function importTools() {
  if (!ws || !toolbox.loaded || !me) return;
  const added = toolbox.importBought(car, ws.shopping, ws.projects, me.user);
  if (added.length) toast(added.length === 1 ? `“${added[0].name}” is now in your toolbox` : `${added.length} tools are now in your toolbox`);
}
function refreshToolboxViews() {
  if (state.left === 'toolbox') renderLeft();
  const ae = document.activeElement;
  const editing = ae?.closest?.('#view-doc') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName);
  const cur = state.tabs.find(x => x.id === state.active);
  if (cur && ['toolbox', 'project', 'shopping'].includes(cur.type) && !editing) renderDoc(cur);
}
function validTab(t) {
  if (t.type === 'note') return !!ws.note(t.nid);
  if (t.type === 'checklist') return !!ws.checklist(t.cid);
  if (t.type === 'page') return manual.keys.includes(t.m);
  if (t.type === 'project') return !!ws.project(t.pid);
  return ['shopping', 'history', 'projects', 'toolbox', 'ckboard', 'fun', 'maint', 'recalls'].includes(t.type);
}
function carChanged({ model = false } = {}) {
  if (!canEdit()) { toast(`View only: changes to ${car.name} aren't saved`); return; }
  saveCar(car);
  $('#carname').textContent = car.name + (car.nickname ? ` “${car.nickname}”` : '');
  $('#carswatch').style.background = car.paint.body;
  if (model) { viewer.loadCar(car); viewer.preset('all'); }
  updateVpInfo();
  updateStatus();
}

/** Engine / transmission field: with 2+ known options (labels) the text field hides behind a dropdown of them plus "Other…",
 *  which brings the text field back for anything else. The text field always holds the value. `onPick(value)` runs on a pick. */
function choiceField(input, sel, opts, onPick) {
  if (opts.length < 2) { sel.classList.add('hidden'); input.classList.remove('hidden'); sel.onchange = null; return; }
  const known = opts.includes(input.value);
  sel.innerHTML = opts.map(o => `<option>${esc(o)}</option>`).join('') + '<option value="__other">Other…</option>';
  sel.value = known ? input.value : '__other';
  sel.classList.remove('hidden');
  input.classList.toggle('hidden', known);
  sel.onchange = () => {
    const other = sel.value === '__other';
    input.classList.toggle('hidden', !other);
    if (other) { input.value = ''; input.focus(); } else input.value = sel.value;
    onPick?.(input.value);
  };
}
const optionLabels = (key, year, kind) => templateOptions(key, year, kind).map(o => o.label);

/** What a manual has to match for a car (see manualFits): its year, make, model, and the model years of its 3D model's generation
 *  when that model is the same make (a "closest body" stand-in for another car doesn't narrow the years). */
function manualCrit({ year, make, model, template, trim, body, shape }) {
  const info = TEMPLATES[template === 'auto' ? tplKey({ year, make, model, template, trim, body, shape }) : template]?.info;
  const same = info && String(make || '').trim().toLowerCase() === info.make.toLowerCase();
  // the 3D model's generation only when the car is in it (the catalog falls back to the nearest generation when it has none for that year)
  const inGen = same && info.years && (!+year || (+year >= info.years[0] && +year <= info.years[1]));
  return { year, make, model, years: inGen ? info.years : null };
}

/** Manual checkboxes that show only the manuals fitting the car (`set(crit)`), plus any already ticked, with a link to show them all.
 *  `value` = ticked keys in registry order; `onChange(keys)` runs on a tick. */
function manualChecks(box, { checked = [], label = (k) => esc(MANUAL_LABEL[k]), foot = '', onChange } = {}) {
  const on = new Set(checked);
  let crit = {}, all = false;
  const draw = () => {
    const keys = Object.keys(MANUAL_LABEL), fit = new Set(keys.filter(k => manualFits(k, crit)));
    const shown = keys.filter(k => all || on.has(k) || fit.has(k));
    const what = [crit.years ? `${crit.years[0]}–${crit.years[1]}` : crit.year, crit.make, crit.model].filter(Boolean).join(' ');
    box.innerHTML = shown.map(k => `<label${fit.has(k) ? '' : ' class="faint"'}><input type="checkbox" value="${esc(k)}" ${on.has(k) ? 'checked' : ''}> ${label(k)}</label>`).join('')
      + (keys.length && !fit.size ? `<span class="small">No installed manual matches ${esc(what || 'this car')}.</span>` : '')
      + (fit.size < keys.length ? `<span class="small"><a href="#" data-all>${all ? 'Show only manuals for this car' : `Show all ${keys.length} manuals`}</a></span>` : '')
      + foot;
    $$('input', box).forEach(x => x.onchange = () => { x.checked ? on.add(x.value) : on.delete(x.value); onChange?.(self.value); });
    const a = $('[data-all]', box);
    if (a) a.onclick = (e) => { e.preventDefault(); all = !all; draw(); };
  };
  const self = { set(c) { crit = c; draw(); }, get value() { return Object.keys(MANUAL_LABEL).filter(k => on.has(k)); } };
  return self;
}

/** 3D model <option>s: Automatic first, then the hand-built models and the generic bodies (the generated catalog is reached through Automatic) */
function modelOptions(sel) {
  const own = Object.entries(TEMPLATES).filter(([, t]) => !t.gen && !t.generic), gen = Object.entries(TEMPLATES).filter(([, t]) => t.generic);
  const o = ([k, t]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${esc(t.label)}</option>`;
  return `<option value="auto" ${sel === 'auto' ? 'selected' : ''}>Automatic (from year, make, model and body)</option>
    <optgroup label="Hand-built models">${own.map(o).join('')}</optgroup><optgroup label="Generic bodies">${gen.map(o).join('')}</optgroup>`;
}
const TIER_NOTE = { own: 'hand-built model', catalog: 'from the model catalog', generic: "generic body: this exact car isn't in the catalog yet" };
/** one line saying which 3D model 'auto' picks for a car */
function autoNote(c) {
  const r = resolveAuto(c);
  return `${esc(r.why)} <span class="faint">· ${TIER_NOTE[r.tier]}</span>`;
}
const BODY_OPTS = (sel) => `<option value="">Automatic</option>` + Object.entries(BODY).map(([k, b]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${b.name}</option>`).join('');
/** NHTSA VIN lookup (through the server) → { year, make, model, trim, engine, trans, shape } */
async function lookupVin(vin) {
  const v = String(vin || '').trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) throw new Error('A VIN has 17 letters and numbers (no I, O or Q)');
  return api('/api/vehicle/vin?vin=' + v);
}

function openAddCar() {
  // cars that have their own 3D model, by make / model
  const known = Object.entries(TEMPLATES).filter(([, t]) => t.info && !t.gen)
    .sort(([, a], [, b]) => `${a.info.make} ${a.info.model}`.localeCompare(`${b.info.make} ${b.info.model}`));
  openModal('Add a car to the garage', `
    <div class="form-grid">
      <label>Car</label><select class="field" id="nc-pick"><option value="">Other car: type it in below</option>${known.map(([k, t]) => `<option value="${k}">${esc(t.info.make)} ${esc(t.info.model)} (${esc(t.info.gen)}, ${t.info.years[0]}–${t.info.years[1]})</option>`).join('')}</select>
      <label></label><span class="small" id="nc-pick-s">Cars with a hand-built 3D model. Pick yours to fill in the details, then choose its model year. Any other car: type it in, or look up its VIN.</span>
      <label>VIN</label><div class="row"><input class="field" id="nc-vin" placeholder="17 characters (optional)" maxlength="17" style="font-family:var(--mono);text-transform:uppercase"><button class="btn" id="nc-vinb">Look up</button></div>
      <label></label><span class="small" id="nc-vin-s">Fills in the year, make, model, body and engine from NHTSA's free VIN decoder.</span>
      <label>Year</label><div><input class="field" id="nc-year" type="number" min="1950" max="2030" placeholder="2006"><select class="field hidden" id="nc-ysel"></select></div>
      <label>Make</label><input class="field" id="nc-make" placeholder="Honda" list="nc-makes"><datalist id="nc-makes">${BRANDS.map(b => `<option value="${esc(b.make)}">`).join('')}</datalist>
      <label>Model</label><input class="field" id="nc-model" placeholder="Civic" list="nc-models"><datalist id="nc-models"></datalist>
      <label>Trim</label><input class="field" id="nc-trim" placeholder="EX">
      <label>Engine</label><div><select class="field hidden" id="nc-esel"></select><input class="field" id="nc-engine" placeholder="1.8L L4"></div>
      <label>Transmission</label><div><select class="field hidden" id="nc-tsel"></select><input class="field" id="nc-trans" placeholder="5-speed auto"></div>
      <label>Nickname</label><input class="field" id="nc-nick" placeholder="optional">
      <label>Paint</label><input class="field" id="nc-paint" type="color" value="#b9bcc0" style="padding:0 2px">
      <label>RockAuto</label><div class="row"><button class="btn" id="nc-ra">Find on RockAuto</button><span class="small" id="nc-ra-s">Matches the parts catalog to this car.</span></div>
      <label></label><div id="nc-ra-opts" class="checklist-box"></div>
      <label>Manual</label><div id="nc-manuals"></div>
      <label>Body</label><select class="field" id="nc-body">${BODY_OPTS('')}</select>
      <label>3D model</label><select class="field" id="nc-tpl">${modelOptions('auto')}</select>
      <label></label><span class="small" id="nc-3d"></span>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="nc-cancel">Cancel</button><button class="btn primary" id="nc-go">Add car</button></div>`, true);
  let raUrl = '';
  // fields we filled in from the picked car; only those get replaced when the pick or year changes
  const auto = { 'nc-paint': $('#nc-paint').value };
  const fill = (id, v) => { const el = $('#' + id); if (!el.value || el.value === auto[id]) { el.value = v || ''; auto[id] = el.value; } };
  const yearVal = () => ($('#nc-pick').value ? $('#nc-ysel').value : $('#nc-year').value);
  let shape = null;   // drivetrain / engine from a VIN lookup
  const draft = () => ({ year: yearVal(), make: $('#nc-make').value, model: $('#nc-model').value, trim: $('#nc-trim').value,
    engine: $('#nc-engine').value, body: $('#nc-body').value, shape, template: $('#nc-tpl').value });
  const fillYear = () => {
    const tpl = $('#nc-tpl').value, k = $('#nc-pick').value || (tpl === 'auto' ? tplKey(draft()) : '');
    const y = yearVal(), info = k && templateInfo(k, y);
    for (const [id, sid, kind, field] of [['nc-engine', 'nc-esel', 'engines', 'engine'], ['nc-trans', 'nc-tsel', 'transmissions', 'trans']]) {
      const el = $('#' + id), opts = info ? optionLabels(k, y, kind) : [];
      if (info) {
        // keep the user's own pick unless it's one of this car's options that wasn't offered in the chosen year
        const stale = optionLabels(k, null, kind).includes(el.value) && !opts.includes(el.value);
        if (stale) { el.value = ''; auto[id] = ''; }
        fill(id, info[field]);
      }
      choiceField(el, $('#' + sid), opts, () => { auto[id] = undefined; });
    }
    syncManuals();
  };
  // manual: is one installed for this car (make + model, year in its generation)? Yes → those are linked when the car is added.
  // No → offer to open the LEMON finder right after (Car settings › Manuals still has the full list to fine-tune).
  let fitMans = [], findOn = true;
  const syncManuals = () => {
    const d = draft(), box = $('#nc-manuals');
    if (!+d.year || !d.make.trim() || !d.model.trim()) {
      fitMans = [];
      box.innerHTML = `<span class="small">Fill in the year, make and model to check whether its manual is already here.</span>`;
      return;
    }
    fitMans = Object.keys(MANUAL_LABEL).filter(k => manualFits(k, manualCrit(d)));
    box.innerHTML = fitMans.length
      ? `<div class="nc-man yes">✓ Yes: ${fitMans.map(k => esc(MANUAL_LABEL[k])).join(', ')}</div>
         <span class="small">${fitMans.length > 1 ? 'They\'re' : 'It\'s'} linked to the car when you add it.</span>`
      : `<div class="nc-man no">No manual for this car yet.</div>` + (canUpload()
        ? `<label class="row small mn-opt"><input type="checkbox" id="nc-find" ${findOn ? 'checked' : ''}>
             <span>After adding the car, find it on LEMON Manuals (Garage › Manuals…)</span></label>`
        : `<span class="small">Ask an admin to add it under <b>Garage › Manuals…</b>; it's linked to the car once it's there.</span>`);
    const f = $('#nc-find');
    if (f) f.onchange = () => { findOn = f.checked; };
  };
  // which 3D model Automatic picks, and the model names the catalog knows for this make
  let lastKey = '';
  const sync3d = () => {
    const d = draft();
    $('#nc-3d').innerHTML = d.template === 'auto' ? (d.make || d.model ? '→ ' + autoNote(d) : 'Type the year, make and model (or look up the VIN) to pick a 3D model.') : 'Set by the Car pick above, or chosen here.';
    $('#nc-models').innerHTML = catalogModels(CATALOG_INDEX, d.make, d.year).map(m => `<option value="${esc(m)}">`).join('');
    const key = d.template === 'auto' ? tplKey(d) : '';
    if (key !== lastKey && !$('#nc-pick').value) { lastKey = key; fillYear(); }
  };
  ['#nc-year', '#nc-make', '#nc-model', '#nc-trim'].forEach(s => $(s).addEventListener('input', debounce(() => { syncManuals(); sync3d(); }, 250)));
  ['#nc-tpl', '#nc-body'].forEach(s => $(s).addEventListener('change', () => { syncManuals(); sync3d(); }));
  syncManuals();
  sync3d();
  $('#nc-vinb').onclick = async () => {
    $('#nc-vin-s').innerHTML = '<span class="spinner"></span> asking NHTSA…';
    try {
      const r = await lookupVin($('#nc-vin').value);
      if ($('#nc-pick').value) { $('#nc-pick').value = ''; $('#nc-pick').onchange(); }
      $('#nc-year').value = r.year || '';
      for (const [id, v] of [['nc-make', r.make], ['nc-model', r.model], ['nc-trim', r.trim], ['nc-engine', r.engine], ['nc-trans', r.trans]]) if (v) { $('#' + id).value = v; auto[id] = v; }
      shape = r.shape || null;
      if (r.shape?.body) $('#nc-body').value = r.shape.body;
      $('#nc-tpl').value = 'auto';
      $('#nc-vin-s').textContent = `${r.year} ${r.make} ${r.model}${r.trim ? ' ' + r.trim : ''}${r.bodyClass ? ' · ' + r.bodyClass : ''}${r.driveType ? ' · ' + r.driveType : ''}`;
      syncManuals(); sync3d();
    } catch (e) { $('#nc-vin-s').textContent = 'Lookup failed: ' + e.message; }
  };
  $('#nc-pick').onchange = () => {
    const k = $('#nc-pick').value, t = TEMPLATES[k];
    $('#nc-year').classList.toggle('hidden', !!k);
    $('#nc-ysel').classList.toggle('hidden', !k);
    if (!k) return fillYear();
    const [a, b] = t.info.years, keep = +(yearVal() || $('#nc-year').value);
    const years = Array.from({ length: b - a + 1 }, (_, i) => b - i);
    $('#nc-ysel').innerHTML = `<option value="">Model year…</option>` + years.map(y => `<option value="${y}" ${y === keep ? 'selected' : ''}>${y}</option>`).join('');
    $('#nc-tpl').value = k;
    $('#nc-body').value = '';
    fill('nc-make', t.info.make);
    fill('nc-model', t.info.model);
    fill('nc-trim', t.info.trim);
    if (t.paint) fill('nc-paint', t.paint);
    fillYear();
    if (!$('#nc-ysel').value) $('#nc-ysel').focus();
    sync3d();
  };
  $('#nc-ysel').onchange = () => { fillYear(); sync3d(); };
  $('#nc-cancel').onclick = closeModal;
  $('#nc-ra').onclick = async () => {
    const y = yearVal(), mk = $('#nc-make').value, md = $('#nc-model').value;
    if (!y || !mk || !md) return toast('Fill in year, make and model first');
    $('#nc-ra-s').innerHTML = '<span class="spinner"></span> asking RockAuto…';
    try {
      const r = await api(`/api/rockauto/vehicle?year=${y}&make=${encodeURIComponent(mk)}&model=${encodeURIComponent(md)}`);
      $('#nc-ra-s').textContent = r.options.length ? 'Pick the engine:' : 'RockAuto has no match for that year/make/model.';
      $('#nc-ra-opts').innerHTML = r.options.map((o, i) => `<label><input type="radio" name="ra" value="${esc(o.url)}" ${i === 0 ? 'checked' : ''}> ${esc(o.label)}</label>`).join('');
      raUrl = r.options[0]?.url || '';
      const eng = $('#nc-engine');
      const auto = !eng.value || r.options.some(o => o.label === eng.value);
      $$('#nc-ra-opts input').forEach(x => x.onchange = () => { raUrl = x.value; if (auto || !eng.value) eng.value = x.parentElement.textContent.trim(); });
      if (r.options[0] && auto) eng.value = r.options[0].label;
    } catch (e) { $('#nc-ra-s').textContent = 'Lookup failed: ' + e.message; }
  };
  $('#nc-go').onclick = async () => {
    const y = +yearVal(), mk = $('#nc-make').value.trim(), md = $('#nc-model').value.trim();
    if (!y || !mk || !md) return toast($('#nc-pick').value && !y ? 'Pick the model year' : 'Year, make and model are required');
    syncManuals();   // the fields' input handler is debounced
    const find = !fitMans.length && findOn && canUpload();
    const body = {
      year: y, make: mk, model: md, trim: $('#nc-trim').value.trim(), engine: $('#nc-engine').value.trim(), trans: $('#nc-trans').value.trim(),
      nickname: $('#nc-nick').value.trim(), name: `${y} ${mk} ${md}${$('#nc-trim').value.trim() ? ' ' + $('#nc-trim').value.trim() : ''}`,
      manuals: fitMans, rockauto: raUrl, template: $('#nc-tpl').value, body: $('#nc-body').value, vin: $('#nc-vin').value.trim().toUpperCase(),
      ...(shape ? { shape } : {}),
      paint: { body: $('#nc-paint').value, roof: $('#nc-paint').value, interior: '#5a5048', finish: 'metallic', overrides: {} },
    };
    try {
      const c = await api('/api/cars', { method: 'POST', body });
      garage.cars.push(c);
      garage.active = c.id;
      closeModal();
      await switchCar(c.id);
      setProp('car');
      toast(`${c.name} added`);
      if (find) { openManuals(); toggleLemon(); }   // LEMON opens at the new car's make and year
    } catch (e) { toast('Could not add car: ' + e.message); }
  };
}

async function removeCar() {
  try {
    if (isOwner()) {
      if (!confirm(`Remove ${car.name} from the garage?${car.shares?.length ? ' It will disappear for the people you shared it with too.' : ''} Its notes and lists are moved to the server's removed-cars folder, not deleted.`)) return;
      garage = await api('/api/cars/' + car.id, { method: 'DELETE' });
    } else {
      if (!confirm(`Stop seeing ${car.name}? ${car.owner} can share it with you again later.`)) return;
      garage = await api(`/api/cars/${car.id}/leave`, { method: 'POST', body: {} });
    }
    if (!garage.cars.length) { ws?.stopSync(); car = null; return firstCar(); }
    await switchCar(garage.active || garage.cars[0].id);
  } catch (e) { toast(e.message); }
}

// ================================================================ chrome: menus, panels, splitters
function bindChrome() {
  // collapsible / resizable side areas
  const root = document.documentElement;
  const lw = store.get('lw', 290), rw = store.get('rw', 350);
  root.style.setProperty('--lw', lw + 'px');
  root.style.setProperty('--rw', rw + 'px');
  if (store.get('leftOff', false)) document.body.classList.add('left-off');
  if (store.get('rightOff', false)) document.body.classList.add('right-off');
  syncReopen();
  $$('[data-collapse]').forEach(b => b.onclick = () => togglePanel(b.dataset.collapse));
  $$('[data-reopen]').forEach(b => b.onclick = () => togglePanel(b.dataset.reopen));
  $$('.split').forEach(sp => {
    sp.addEventListener('pointerdown', e => {
      const side = sp.dataset.split;
      sp.classList.add('drag');
      sp.setPointerCapture(e.pointerId);
      const start = e.clientX, w0 = (side === 'left' ? $('#left') : $('#right')).offsetWidth;
      const move = (ev) => {
        const w = Math.max(190, Math.min(640, side === 'left' ? w0 + ev.clientX - start : w0 - (ev.clientX - start)));
        root.style.setProperty(side === 'left' ? '--lw' : '--rw', w + 'px');
      };
      const up = () => {
        sp.classList.remove('drag');
        store.set(side === 'left' ? 'lw' : 'rw', (side === 'left' ? $('#left') : $('#right')).offsetWidth);
        sp.removeEventListener('pointermove', move);
        sp.removeEventListener('pointerup', up);
      };
      sp.addEventListener('pointermove', move);
      sp.addEventListener('pointerup', up);
    });
  });
  // menus
  $$('.menu').forEach(b => b.onclick = (e) => { e.stopPropagation(); openMenu(b.dataset.menu, b); });
  $('#carbtn').onclick = (e) => { e.stopPropagation(); openMenu('garage', $('#carbtn')); };
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#menupop') && !e.target.closest('.menu') && !e.target.closest('#carbtn') && !e.target.closest('#userchip')) closeMenu(); });
  $('#modal-close').onclick = closeModal;
  $('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal(); });
  bindPhone();
}

// ---------------------------------------------------------------- phone: one area at a time (CSS @media max-width 760px)
const PHONE = matchMedia('(max-width: 760px)');
const isPhone = () => PHONE.matches;
function setPane(pane) {
  document.body.dataset.pane = pane;
  $$('#mnav [data-pane]').forEach(b => b.classList.toggle('on', b.dataset.pane === pane));
  document.body.classList.remove('msearch');
  closeMenu();
}
function bindPhone() {
  setPane('center');
  $$('#mnav [data-pane]').forEach(b => b.onclick = () => {
    // "Car & pages" pressed again goes back to the 3D view
    if (b.dataset.pane === 'center' && document.body.dataset.pane === 'center' && state.active !== 'garage') showTab('garage');
    setPane(b.dataset.pane);
  });
  $('#m-search').onclick = (e) => {
    e.stopPropagation();
    const on = document.body.classList.toggle('msearch');
    if (on) $('#gsearch').focus(); else $('#gresults').classList.add('hidden');
  };
  // installable app (Add to Home screen), which also puts “Peeg” in the phone's Share menu
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (navigator.onLine !== false) flushCarPending();
}
function togglePanel(side) {
  const cls = side + '-off';
  document.body.classList.toggle(cls);
  store.set(side === 'left' ? 'leftOff' : 'rightOff', document.body.classList.contains(cls));
  syncReopen();
}
function syncReopen() {
  $('[data-reopen=left]').classList.toggle('hidden', !document.body.classList.contains('left-off'));
  $('[data-reopen=right]').classList.toggle('hidden', !document.body.classList.contains('right-off'));
}

function closeMenu() { $('#menupop').classList.add('hidden'); $$('.menu').forEach(m => m.classList.remove('open')); }
function openMenu(name, anchor) {
  const pop = $('#menupop');
  if (!pop.classList.contains('hidden') && pop.dataset.menu === name) return closeMenu();
  closeMenu();
  const items = {
    garage: () => [
      { h: 'Cars in garage' },
      ...garage.cars.map(c => ({ label: `<span class="swatch" style="background:${esc(c.paint?.body || '#888')}"></span>${esc(c.name)}${c.nickname ? ` <span class="faint">“${esc(c.nickname)}”</span>` : ''}${c.role !== 'owner' ? ` <span class="faint">${esc(ownerLabel(c).slice(3))}</span>` : ''}`, check: c.id === car?.id, go: () => switchCar(c.id) })),
      { sep: 1 },
      { label: 'Add car…', go: openAddCar },
      { label: 'Car settings', go: () => setProp('car', true) },
      { label: 'Paint & colors', go: () => setProp('paint', true) },
      { label: 'Manuals…', go: openManuals },
      { label: 'Projects board', go: openProjects },
      { label: 'Maintenance schedule', go: openMaint },
      { label: 'Safety recalls', go: openRecalls },
      { label: 'Toolbox', go: () => openToolbox() },
      ...(car ? [{ label: 'Activity…', go: openActivity }, { label: `Trash${ws?.trash.length ? ` <span class="faint">(${ws.trash.length})</span>` : ''}…`, go: openTrash }] : []),
      { sep: 1 },
      ...(car ? [{ label: isOwner() ? 'Remove this car…' : 'Leave this shared car…', go: removeCar }] : []),
    ],
    account: () => [
      { h: `Signed in as ${me.user}${me.admin ? ' (admin)' : ''}` },
      { label: 'Change password…', go: changePassword },
      ...(me.admin ? [{ label: 'Manage accounts…', go: manageAccounts }] : []),
      { sep: 1 },
      { label: 'Sign out', go: signOut },
    ],
    view: () => [
      { label: 'Left panel', check: !document.body.classList.contains('left-off'), sc: 'T', go: () => togglePanel('left') },
      { label: 'Properties panel', check: !document.body.classList.contains('right-off'), sc: 'N', go: () => togglePanel('right') },
      { sep: 1 },
      { label: 'X-ray', check: viewer.xray, sc: 'X', go: toggleX },
      { label: 'Explode', check: viewer.explodeTarget > 0, sc: 'E', go: toggleE },
      { label: 'Isolate selected', check: viewer.isolated, sc: 'I', go: toggleI },
      { sep: 1 },
      { label: 'Post-its', check: state.ov.stickies, go: () => setOverlay('stickies', !state.ov.stickies) },
      { label: 'Note pins', check: state.ov.pins, go: () => setOverlay('pins', !state.ov.pins) },
      { label: 'Floor grid', check: state.ov.grid, go: () => setOverlay('grid', !state.ov.grid) },
      { sep: 1 },
      { label: 'Light theme', check: theme() === 'light', go: () => setTheme(theme() === 'light' ? 'dark' : 'light') },
      { sep: 1 },
      { label: 'Front', sc: '1', go: () => goView('front') }, { label: 'Back', sc: 'Ctrl 1', go: () => goView('rear') },
      { label: 'Right (passenger)', sc: '3', go: () => goView('right') }, { label: 'Left (driver)', sc: 'Ctrl 3', go: () => goView('left') },
      { label: 'Top', sc: '7', go: () => goView('top') }, { label: 'Bottom', sc: 'Ctrl 7', go: () => goView('under') },
      { label: 'Frame all', sc: 'Home', go: () => goView('iso') },
    ],
    help: () => [
      { label: 'Keyboard shortcuts', go: showShortcuts },
      { label: 'Manuals…', go: openManuals },
      { label: 'Browser clipper (Amazon, Harbor Freight)…', go: showClipperHelp },
      { label: 'Send links from your phone…', go: showPhoneHelp },
      { label: '3D model gallery', go: () => window.open('/gallery.html', '_blank', 'noopener') },
      { sep: 1 },
      { label: 'Privacy & terms', go: () => window.open('/legal.html', '_blank', 'noopener') },
      ...(canBlackjack() ? [{ sep: 1 }, { label: `${ic('cards')}Fun stuff`, go: openFun }] : []),
    ],
  }[name]();
  pop.innerHTML = '';
  pop.dataset.menu = name;
  for (const it of items) {
    if (it.sep) { pop.append(h('<div class="mp-sep"></div>')); continue; }
    if (it.h) { pop.append(h(`<div class="mp-h">${esc(it.h)}</div>`)); continue; }
    const el = h(`<div class="mp-item ${it.check === undefined ? '' : it.check ? 'on' : 'off'}">${it.label}${it.sc ? `<span class="sc">${esc(it.sc)}</span>` : ''}</div>`);
    el.onclick = () => { closeMenu(); it.go(); };
    pop.append(el);
  }
  const r = anchor.getBoundingClientRect();
  pop.style.top = (r.bottom + 2) + 'px';
  pop.style.left = '0px';
  pop.classList.remove('hidden');
  const w = pop.offsetWidth;   // open to the left when it would run off the right edge
  pop.style.left = Math.max(4, r.left + w > innerWidth - 4 ? Math.min(r.right, innerWidth - 4) - w : r.left) + 'px';
  anchor.classList?.add('open');
}

// ================================================================ fun stuff (play money, owner request 36)
// Bot blackjack: the server deals, keeps the shoe and the dealer's hole card, and pays out (fun.py); this only draws it.
const canBlackjack = () => !!me && (me.admin || (me.perms || []).includes('fun.blackjack'));
const FUN = {};   // last answer from /api/fun, cards on the table, claim time (not in the tab: tabs are saved to localStorage)
function openFun() { openTab({ id: 'fun', type: 'fun', title: 'Fun stuff' }); }
const SUIT = {
  S: '<path d="M12 2.5C9.2 6.3 3.5 9.6 3.5 14a4.3 4.3 0 0 0 7.3 3.1L9.7 21.5h4.6l-1.1-4.4A4.3 4.3 0 0 0 20.5 14c0-4.4-5.7-7.7-8.5-11.5z"/>',
  H: '<path d="M12 21C8.8 18.3 2.5 13.9 2.5 8.7 2.5 5.8 4.7 3.5 7.4 3.5c2 0 3.6 1.2 4.6 2.9 1-1.7 2.6-2.9 4.6-2.9 2.7 0 4.9 2.3 4.9 5.2 0 5.2-6.3 9.6-9.5 12.3z"/>',
  D: '<path d="M12 2 20 12 12 22 4 12z"/>',
  C: '<circle cx="12" cy="7" r="4.2"/><circle cx="6.8" cy="13.8" r="4.2"/><circle cx="17.2" cy="13.8" r="4.2"/><path d="M11 12h2l1.5 9.5h-5z"/>',
};
const fb = (n) => Number(n || 0).toLocaleString();
function bjCard(c, cls = '', delay = 0) {
  const st = delay ? ` style="animation-delay:${delay}s"` : '';
  if (!/^[A2-9TJQK][SHDC]$/.test(c)) return `<div class="bj-card back ${cls}"${st}></div>`;
  const r = c[0] === 'T' ? '10' : c[0], red = 'HD'.includes(c[1]);
  return `<div class="bj-card ${red ? 'red' : ''} ${cls}"${st}><span class="bj-r">${r}</span><svg class="bj-suit" viewBox="0 0 24 24">${SUIT[c[1]]}</svg><span class="bj-r bj-r2">${r}</span></div>`;
}
const BJ_RES = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' };
async function renderFun(el, t) {
  const head = '<h1>Fun stuff</h1><p class="small faint" style="margin:0 0 8px">Funnybucks are play money. They can\'t be bought, cashed out or swapped for anything.</p>';
  if (!canBlackjack()) {
    el.innerHTML = `<div class="hist fun">${head}<p>Bot blackjack needs the <b>Blackjack</b> role. Ask an admin to give it to you (Manage accounts › Roles or Accounts).</p></div>`;
    return;
  }
  if (FUN.data) drawFun(el, t); else el.innerHTML = `<div class="hist fun">${head}<p class="faint">Shuffling…</p></div>`;
  try {
    const d = await api('/api/fun');   // fresh each time: the balance may have moved on another device
    FUN.data = d;
    FUN.claimAt = Date.now() + d.claimIn * 1000;
  } catch (e) { if (!FUN.data) el.innerHTML = `<div class="hist fun">${head}<p class="err">${esc(e.message)}</p></div>`; return; }
  if (state.active === t.id) drawFun(el, t, true);
}
function drawFun(el, t, quiet) {
  const d = FUN.data, g = d.game, st = d.stats || {};
  const live = !!g && !g.over;
  const before = FUN.shown;   // cards already on the table last time: only new ones slide in
  const now = new Set();
  let n = 0;
  const card = (key, c) => {
    const k = key + ':' + c;
    now.add(k);
    const fresh = before && !before.has(k) && !quiet;
    return bjCard(c, fresh ? 'deal' : '', fresh ? 0.05 + 0.16 * n++ : 0);
  };
  // the order cards come off the shoe: the deal alternates player / dealer, later cards go hand by hand, the dealer's last
  let cardsP = g ? g.hands.map(() => []) : [], cardsD = [];
  if (g) {
    const order = [];
    const maxJ = Math.max(...g.hands.map(x => x.cards.length), g.dealer.length);
    for (let j = 0; j < 2; j++) { g.hands.forEach((x, i) => x.cards[j] && order.push(['p', i, j])); if (g.dealer[j]) order.push(['d', 0, j]); }
    for (let j = 2; j < maxJ; j++) g.hands.forEach((x, i) => x.cards[j] && order.push(['p', i, j]));
    for (let j = 2; j < g.dealer.length; j++) order.push(['d', 0, j]);
    const out = {};
    for (const [w, i, j] of order) out[`${w}${i}-${j}`] = card(`${w}${i}-${j}`, w === 'd' ? g.dealer[j] : g.hands[i].cards[j]);
    cardsP = g.hands.map((x, i) => x.cards.map((c, j) => out[`p${i}-${j}`]).join(''));
    cardsD = g.dealer.map((c, j) => out[`d0-${j}`]).join('');
  }
  FUN.shown = now;
  const msgDelay = n ? (0.05 + 0.16 * n).toFixed(2) : 0;
  const val = (v, soft) => `${soft && v < 21 ? 'soft ' : ''}${v}`;
  const hand = g?.hands[g.cur];
  const bet = Math.max(1, Math.min(store.get('bjBet', 10), Math.max(1, d.balance)));
  const claimTxt = () => {
    const s = Math.max(0, Math.round((FUN.claimAt - Date.now()) / 1000));
    return s ? `Next ${d.claim} in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `Claim ${d.claim} funnybucks`;
  };
  const result = g?.over ? (g.net > 0 ? `You win ${fb(g.net)} funnybucks` : g.net < 0 ? `Dealer bot takes ${fb(-g.net)}` : 'Push: your bet comes back') : '';
  el.innerHTML = `<div class="hist fun">
    <h1>Fun stuff</h1>
    <p class="small faint" style="margin:0 0 8px">Funnybucks are play money. They can't be bought, cashed out or swapped for anything.</p>
    <div class="shop-summary">
      <div class="stat total"><b>${fb(d.balance)}</b><span>funnybucks</span></div>
      <div class="stat"><b>${fb(st.hands)}</b><span>hands played</span></div>
      <div class="stat"><b>${fb(st.wins)} / ${fb(st.losses)} / ${fb(st.pushes)}</b><span>won / lost / push</span></div>
      <div class="stat"><b>${fb(st.blackjacks)}</b><span>blackjacks</span></div>
      <div class="stat"><b>${fb(st.best)}</b><span>best round</span></div>
      <div class="fun-claim"><button class="btn ${FUN.claimAt <= Date.now() ? 'primary' : ''}" id="fun-claim" ${FUN.claimAt > Date.now() ? 'disabled' : ''}>${ic('clock')}<span class="fc-t">${claimTxt()}</span></button>
        <span class="small faint">${d.claim} free every hour</span></div>
    </div>
    <div class="pj-sec-h">${ic('cards')}Bot blackjack</div>
    <div class="bj-table">
      <div class="bj-side">
        <div class="bj-who">Dealer bot ${g ? `<span class="bj-val">${g.over ? val(g.dealerValue, g.dealerSoft) + (g.dealerValue > 21 ? ' · bust' : g.dealer.length === 2 && g.dealerValue === 21 ? ' · blackjack' : '') : val(g.dealerValue, g.dealerSoft) + ' showing'}</span>` : ''}</div>
        <div class="bj-cards">${g ? cardsD : '<div class="bj-card slot"></div><div class="bj-card slot"></div>'}</div>
      </div>
      <div class="bj-msg ${g?.over ? (g.net > 0 ? 'good' : g.net < 0 ? 'bad' : '') : ''}" style="animation-delay:${msgDelay}s">${g?.over ? esc(result) : live ? (g.hands.length > 1 ? `Hand ${g.cur + 1} of ${g.hands.length}` : 'Your move') : 'Place a bet and deal'}</div>
      <div class="bj-hands">${g ? g.hands.map((x, i) => `<div class="bj-side ${live && i === g.cur && g.hands.length > 1 ? 'cur' : ''}">
          <div class="bj-cards">${cardsP[i]}</div>
          <div class="bj-who">${g.hands.length > 1 ? `Hand ${i + 1} · ` : 'You · '}<span class="bj-val">${val(x.value, x.soft)}</span>
            <span class="bj-bet">${fb(x.bet)}${x.doubled ? ' (doubled)' : ''}</span>
            ${x.result ? `<span class="bj-res r-${esc(x.result)}" style="animation-delay:${msgDelay}s">${BJ_RES[x.result] || ''}${x.win ? ` ${x.win > 0 ? '+' : '−'}${fb(Math.abs(x.win))}` : ''}</span>` : ''}</div>
        </div>`).join('') : '<div class="bj-side"><div class="bj-cards"><div class="bj-card slot"></div><div class="bj-card slot"></div></div><div class="bj-who">You</div></div>'}</div>
    </div>
    <div class="bj-ctl">${live
      ? ['hit', 'stand', 'double', 'split'].map(a => `<button class="btn ${a === 'hit' ? 'primary' : ''}" data-bj="${a}" ${hand.can.includes(a) ? '' : 'disabled'}>${{ hit: 'Hit', stand: 'Stand', double: `Double (+${fb(hand.bet)})`, split: `Split (+${fb(hand.bet)})` }[a]}</button>`).join('')
      : d.balance > 0
        ? `<label class="small">Bet <input class="field" id="bj-bet" type="number" min="1" max="${d.balance}" step="1" value="${bet}"></label>
           ${[5, 25, 100, 500].filter(x => x <= d.balance).map(x => `<button class="btn sm" data-chip="${x}">${x}</button>`).join('')}
           <button class="btn sm" data-chip="half">½</button><button class="btn sm" data-chip="all">All in</button>
           <button class="btn primary" id="bj-deal">${g ? 'Deal again' : 'Deal'}</button>`
        : `<span class="faint">Out of funnybucks. Claim ${d.claim} more when the timer runs out.</span>`}</div>
    ${(d.board || []).length ? `<div class="pj-sec-h" style="margin-top:18px">${ic('target')}Leaderboard</div>
    <table class="oem bj-board"><tr class="bj-bh"><td>#</td><td>Player</td><td class="pr">Funnybucks</td><td class="pr">Hands</td><td class="pr">Win %</td></tr>
      ${d.board.map((r, i) => `<tr class="${r.user === me.user ? 'me' : ''}"><td class="pr">${i + 1}</td><td>${esc(r.display || r.user)}${r.user === me.user ? ' <span class="faint">(you)</span>' : ''}</td>
        <td class="pr">${fb(r.balance)}</td><td class="pr">${fb(r.hands)}</td><td class="pr">${r.winPct == null ? '–' : esc(r.winPct.toFixed(1)) + '%'}</td></tr>`).join('')}</table>
    <p class="small faint" style="margin:4px 0 0">Everyone with the Blackjack role, richest first. Win % = hands won (blackjacks count) out of hands played; pushes count as played.</p>` : ''}
    <p class="small faint" style="margin-top:14px">Six decks, reshuffled when the shoe runs low. Dealer bot stands on soft 17 and checks for blackjack with an ace or a ten showing.
      Blackjack pays 3:2. Double on any first two cards, split a pair once (split aces get one card each). No insurance.</p>
  </div>`;
  const busy = (on) => $$('.bj-ctl button, #fun-claim', el).forEach(b => { b.disabled = on || b.dataset.off === '1'; });
  const go = async (url, body) => {
    busy(true);
    try {
      FUN.data = await api(url, { method: 'POST', body });
      FUN.claimAt = Date.now() + FUN.data.claimIn * 1000;
    } catch (e) { toast(e.message); }
    if (state.active === t.id) drawFun(el, t);
  };
  $$('[data-bj]', el).forEach(b => { if (b.disabled) b.dataset.off = '1'; b.onclick = () => go('/api/fun/blackjack', { action: b.dataset.bj }); });
  const betIn = $('#bj-bet', el);
  const setBet = (v) => { v = Math.max(1, Math.min(Math.floor(v) || 1, d.balance)); betIn.value = v; store.set('bjBet', v); };
  if (betIn) {
    betIn.onchange = () => setBet(+betIn.value);
    betIn.onkeydown = (e) => { if (e.key === 'Enter') { setBet(+betIn.value); $('#bj-deal', el).click(); } };
    $$('[data-chip]', el).forEach(b => { b.onclick = () => setBet(b.dataset.chip === 'all' ? d.balance : b.dataset.chip === 'half' ? Math.floor(d.balance / 2) : +b.dataset.chip); });
    $('#bj-deal', el).onclick = () => { setBet(+betIn.value); FUN.shown = new Set(); go('/api/fun/blackjack', { action: 'deal', bet: +betIn.value }); };
  }
  const cb = $('#fun-claim', el);
  if (cb.disabled) cb.dataset.off = '1';
  cb.onclick = () => go('/api/fun/claim');
  clearInterval(drawFun.timer);
  if (FUN.claimAt > Date.now()) {
    drawFun.timer = setInterval(() => {
      if (!document.contains(cb)) return clearInterval(drawFun.timer);
      $('.fc-t', cb).textContent = claimTxt();
      if (FUN.claimAt <= Date.now()) { clearInterval(drawFun.timer); drawFun(el, t, true); }
    }, 1000);
  }
}

function showShortcuts() {
  openModal('Keyboard shortcuts', `<table class="oem" style="font-size:12px">${[
    ['Ctrl K', 'Search everything'], ['T / N', 'Hide or show the left / properties panel'], ['X', 'X-ray body panels'], ['E', 'Explode'], ['I or /', 'Isolate selected part'],
    ['F', 'Frame selected part'], ['Home', 'Frame whole car'], ['1 / Ctrl 1', 'Front / back view'], ['3 / Ctrl 3', 'Passenger / driver side view'], ['7 / Ctrl 7', 'Top / bottom view'],
    ['Esc', 'Deselect / close'], ['Click', 'Select a part'], ['Double-click', 'Zoom to part'], ['Left drag', 'Orbit'], ['Right drag', 'Pan'], ['Wheel', 'Zoom'],
  ].map(([k, v]) => `<tr><td style="width:110px"><span class="kbd">${k}</span></td><td>${v}</td></tr>`).join('')}</table>`, true);
}
function showClipperHelp() {
  openModal('Browser clipper', `${clipperBlock()}<p class="small" style="margin-top:10px">Amazon and Harbor Freight block automated lookups, so the app can't fetch their catalogs the way it does RockAuto. The clipper works from <b>your</b> browser while you shop: it reads the product name, price, picture and link from the page you're on and sends it to this garage.</p>`, true);
}
function showPhoneHelp() {
  const link = location.origin + '/clip.html?url=';
  openModal('Send links from your phone', `
    <p class="small" style="margin-top:0">Share a product page from your phone's browser straight to a car's shopping list. Peeg reads the link
      (name, price, picture, part type) the same way as a link pasted into the shopping list, and you pick the car and part.</p>
    <h4 class="ph-h">Android (Chrome)</h4>
    <ol class="small ph-ol">
      <li>Open this site in Chrome and sign in.</li>
      <li>Menu <b>⋮</b> › <b>Add to Home screen</b> › <b>Install</b> (or <b>Install app</b>).</li>
      <li>On any product page: <b>Share</b> › <b>Peeg</b>. (If it's not in the list, tap <b>More</b> or open the installed app once first.)</li></ol>
    <h4 class="ph-h">iPhone / iPad (Shortcuts app)</h4>
    <p class="small">iOS doesn't let websites join the Share menu, so a two-step shortcut does it:</p>
    <ol class="small ph-ol">
      <li>Shortcuts › <b>+</b> › name it “Send to Peeg”. In its settings (ⓘ) turn on <b>Show in Share Sheet</b> and set it to receive <b>URLs</b> and <b>Safari web pages</b>.</li>
      <li>Add <b>URL Encode</b> (input: Shortcut Input).</li>
      <li>Add <b>URL</b> with this text, then insert the <i>URL Encoded Text</i> variable at the end:
        <div class="row" style="margin:6px 0;flex-wrap:nowrap"><input class="field mono" id="ph-link" readonly value="${esc(link)}" style="flex:1;min-width:0;font-size:12px"><button class="btn" id="ph-copy">Copy</button></div></li>
      <li>Add <b>Open URLs</b>.</li>
      <li>On any product page: <b>Share</b> › <b>Send to Peeg</b>. Optional: Safari › Share › <b>Add to Home Screen</b> gives Peeg its own icon.</li></ol>
    <p class="small">On a computer, use the <a href="#" id="ph-clip">browser clipper</a> bookmark instead; it also works on sites that block lookups (Amazon, Harbor Freight, Summit).</p>`, true);
  $('#ph-copy').onclick = async () => { const i = $('#ph-link'); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } $('#ph-copy').textContent = 'Copied'; };
  $('#ph-clip').onclick = (e) => { e.preventDefault(); showClipperHelp(); };
}

// ================================================================ accounts
/** forget everything this browser kept for offline use (signing out, another account) */
function clearOffline() {
  try { Object.keys(localStorage).filter(k => k.startsWith('peeg:pending:')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  try { navigator.serviceWorker?.controller?.postMessage('clear'); } catch { /* ignore */ }
  try { window.caches?.keys().then(ks => ks.filter(k => k.startsWith('peeg-')).forEach(k => caches.delete(k))); } catch { /* ignore */ }
}
async function signOut() {
  await ws?.save();
  if (Object.keys(localStorage).some(k => k.startsWith('peeg:pending:')) && !confirm(`Some changes made without a connection haven't reached the server yet. Signing out deletes them from this browser. Sign out anyway?`)) return;
  clearOffline();
  await fetch('/api/auth/logout', { method: 'POST' });
  location.href = '/login.html';
}
function changePassword() {
  openModal('Change password', `<form id="cp" class="form-grid">
      <label>Current</label><input class="field" type="password" name="old" required autocomplete="current-password">
      <label>New</label><input class="field" type="password" name="new" required minlength="8" autocomplete="new-password">
      <label>New again</label><input class="field" type="password" name="new2" required minlength="8" autocomplete="new-password">
      <label></label><div class="row"><button class="btn primary">Change password</button><span class="small" id="cp-msg"></span></div>
    </form><p class="small">Changing it signs you out everywhere else.</p>`, true);
  $('#cp').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.new.value !== f.new2.value) return ($('#cp-msg').textContent = "New passwords don't match");
    try { await api('/api/auth/password', { method: 'POST', body: { old: f.old.value, new: f.new.value } }); closeModal(); toast('Password changed'); }
    catch (er) { $('#cp-msg').textContent = er.message; }
  };
}
/** "Mon Dec 2, 14:05" style local time for an ISO stamp */
const fmtWhen = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }); };
/** "Chrome · Windows" from a user-agent string */
function uaShort(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|python|urllib/i.test(ua) ? 'script' : '';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(Boolean).join(' · ') || (ua ? ua.slice(0, 40) : '–');
}
/** admins: accounts, roles, groups (with roles), the sign-in log and the site details for the privacy page */
async function manageAccounts(startTab = 'accounts') {
  openModal('Manage accounts', `<div class="grp acc-tabs" id="acc-tabs">${[['accounts', 'Accounts'], ['roles', 'Roles'], ['groups', 'Groups'], ['invites', 'Invites'], ['log', 'Sign-in log'], ['backups', 'Backups'], ['site', 'Site']].map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</div><div id="acc"><span class="spinner"></span></div>`);
  let tab = startTab, logUser = '', logFailed = false;
  const tabs = $$('#acc-tabs button');
  const go = (t) => { tab = t; tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t)); draw().catch(e => toast(e.message)); };
  tabs.forEach(b => b.onclick = () => go(b.dataset.t));
  const fail = (er) => { toast(er.message); draw(); };
  const draw = async () => {
    const box = $('#acc');
    if (!box) return;
    if (tab === 'accounts') return drawAccounts(box);
    if (tab === 'roles') return drawRoles(box);
    if (tab === 'groups') return drawGroups(box);
    if (tab === 'log') return drawLog(box);
    if (tab === 'backups') return drawBackups(box);
    if (tab === 'invites') return drawInvites(box);
    return drawSite(box);
  };
  const load = () => Promise.all([api('/api/admin/users'), api('/api/admin/roles'), api('/api/admin/groups')]);
  const roleName = (rd, id) => rd.roles.find(r => r.id === id)?.name || id;

  async function drawAccounts(box) {
    const [users, rd] = await load();
    const roles = rd.roles;
    const roleBoxes = (u) => roles.length ? roles.map(r => `<label class="row small" style="gap:3px" title="${esc(r.perms.map(x => rd.permissions[x]).join(', ') || 'no permissions')}"><input type="checkbox" data-role="${esc(r.id)}" ${(u.roles || []).includes(r.id) ? 'checked' : ''}> ${esc(r.name)}</label>`).join('') : '<span class="faint">no roles yet</span>';
    box.innerHTML = `<table class="stable acc-table"><thead><tr><th>User</th><th>Admin</th><th>Roles</th><th>Groups</th><th>Last sign-in</th><th>Last active</th><th>Created</th><th></th></tr></thead><tbody>${users.map(u => `<tr data-u="${esc(u.user)}">
        <td><b style="font-weight:500">${esc(u.user)}</b>${u.user === me.user ? ' <span class="faint">(you)</span>' : ''}</td>
        <td><input type="checkbox" data-a="admin" title="Admin" ${u.admin ? 'checked' : ''} ${u.user === me.user ? 'disabled' : ''}></td>
        <td><div class="row" style="gap:2px 10px">${roleBoxes(u)}${u.admin ? ' <span class="faint">(admins can do everything)</span>' : ''}</div></td>
        <td class="small">${(u.groups || []).map(g => `<span class="owner-tag">${esc(g.name)}</span>`).join(' ') || '<span class="faint">–</span>'}</td>
        <td class="small">${u.lastLogin ? `${esc(fmtWhen(u.lastLogin.at))}<div class="faint" title="${esc(u.lastLogin.agent || '')}">${esc(u.lastLogin.ip || '')} · ${esc(uaShort(u.lastLogin.agent))}</div>` : '<span class="faint">not in the last 90 days</span>'}</td>
        <td class="small">${esc(fmtWhen(u.lastSeen)) || '<span class="faint">–</span>'}</td>
        <td class="small">${esc((u.created || '').slice(0, 10))}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-a="log" title="This account's sign-ins">Log</button> <button class="btn sm" data-a="pw">Set password…</button> ${u.user === me.user ? '' : '<button class="btn sm danger" data-a="del">Delete</button>'}</td></tr>`).join('')}</tbody></table>
      <form id="acc-add" class="row" style="margin-top:12px" autocomplete="off">
        <b>Add account</b><input class="field" name="user" placeholder="user name" required style="width:140px">
        <input class="field" name="password" type="text" placeholder="temporary password (8+)" required minlength="8" style="width:190px">
        <label class="row small"><input type="checkbox" name="admin"> admin</label><button class="btn primary">Add</button><span class="small" id="acc-msg"></span></form>
      <p class="small" style="margin-top:10px">Accounts and password hashes are stored on this server (data/accounts.json). Give people their temporary password; they can change it under their name (top right) › Change password. Deleting an account hands its cars to you.
        <b>Last sign-in</b> comes from the sign-in log (kept 90 days); <b>last active</b> is when one of their sign-ins was last used (to the hour).</p>`;
    $$('[data-u]', box).forEach(tr => {
      const u = tr.dataset.u;
      $$('[data-role]', tr).forEach(cb => cb.onchange = async () => {
        try { await api('/api/admin/users/' + u, { method: 'PUT', body: { roles: $$('[data-role]:checked', tr).map(x => x.dataset.role) } }); draw(); } catch (er) { fail(er); }
      });
      $('[data-a=admin]', tr).onchange = async (e) => { try { await api('/api/admin/users/' + u, { method: 'PUT', body: { admin: e.target.checked } }); } catch (er) { fail(er); } };
      $('[data-a=log]', tr).onclick = () => { logUser = u; go('log'); };
      $('[data-a=pw]', tr).onclick = async () => { const pw = prompt(`New password for ${u} (8+ characters). They'll be signed out everywhere.`); if (!pw) return; try { await api('/api/admin/users/' + u, { method: 'PUT', body: { password: pw } }); toast('Password set'); } catch (er) { toast(er.message); } };
      const del = $('[data-a=del]', tr);
      if (del) del.onclick = async () => { if (!confirm(`Delete account ${u}? Cars they own move to you; their shares are removed and they leave their groups.`)) return; try { await api('/api/admin/users/' + u, { method: 'DELETE' }); garage = await api('/api/garage'); draw(); } catch (er) { toast(er.message); } };
    });
    $('#acc-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/users', { method: 'POST', body: { user: f.user.value, password: f.password.value, admin: f.admin.checked } }); toast('Account added'); draw(); }
      catch (er) { $('#acc-msg').textContent = er.message; }
    };
  }

  async function drawRoles(box) {
    const [users, rd, groups] = await load();
    const roles = rd.roles, perms = Object.entries(rd.permissions);
    box.innerHTML = `<p class="small" style="margin:0 0 6px">A role is a set of permissions. Give it to accounts (Accounts tab) or to a whole group (Groups tab): everyone in that group gets it. Changes apply the next time that person loads the page. Admins always have every permission.</p>
      <table class="stable"><thead><tr><th>Role</th>${perms.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th>Accounts</th><th>Groups</th><th></th></tr></thead><tbody>${roles.map(r => `<tr data-r="${esc(r.id)}">
        <td><input class="field" data-a="name" value="${esc(r.name)}" style="width:180px"></td>
        ${perms.map(([k]) => `<td><input type="checkbox" data-perm="${esc(k)}" ${r.perms.includes(k) ? 'checked' : ''}></td>`).join('')}
        <td class="small">${users.filter(u => (u.roles || []).includes(r.id)).map(u => esc(u.user)).join(', ') || '–'}</td>
        <td class="small">${groups.filter(g => (g.roles || []).includes(r.id)).map(g => esc(g.name)).join(', ') || '–'}</td>
        <td style="text-align:right"><button class="btn sm danger" data-a="delrole">Delete</button></td></tr>`).join('') || `<tr><td colspan="${perms.length + 4}" class="faint">No roles yet.</td></tr>`}</tbody></table>
      <form id="role-add" class="row" style="margin-top:8px" autocomplete="off">
        <b>Add role</b><input class="field" name="name" placeholder="role name, e.g. Manual adder" required style="width:220px">
        ${perms.map(([k, l]) => `<label class="row small"><input type="checkbox" name="perm" value="${esc(k)}"> ${esc(l)}</label>`).join('')}
        <button class="btn primary">Add</button><span class="small" id="role-msg"></span></form>
      <p class="small faint" style="margin-top:8px">Permissions so far: ${perms.map(([k, l]) => `<b>${esc(l)}</b> (<code>${esc(k)}</code>)`).join(', ')}. Everything else is open to every signed-in account or limited to admins.</p>`;
    $$('[data-r]', box).forEach(tr => {
      const id = tr.dataset.r;
      const save = async () => {
        try { await api('/api/admin/roles/' + id, { method: 'PUT', body: { name: $('[data-a=name]', tr).value, perms: $$('[data-perm]:checked', tr).map(x => x.dataset.perm) } }); draw(); } catch (er) { fail(er); }
      };
      $('[data-a=name]', tr).onchange = save;
      $$('[data-perm]', tr).forEach(cb => cb.onchange = save);
      $('[data-a=delrole]', tr).onclick = async () => {
        const name = $('[data-a=name]', tr).value;
        if (!confirm(`Delete the role “${name}”? Accounts and groups that have it lose its permissions.`)) return;
        try { await api('/api/admin/roles/' + id, { method: 'DELETE' }); draw(); } catch (er) { toast(er.message); }
      };
    });
    $('#role-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/roles', { method: 'POST', body: { name: f.name.value, perms: $$('input[name=perm]:checked', f).map(x => x.value) } }); toast('Role added'); draw(); }
      catch (er) { $('#role-msg').textContent = er.message; }
    };
  }

  async function drawGroups(box) {
    const [users, rd, groups] = await load();
    const names = users.map(u => u.user);
    const checks = (list, sel, attr) => list.map(([v, l]) => `<label class="row small" style="gap:3px"><input type="checkbox" ${attr}="${esc(v)}" ${sel.includes(v) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
    box.innerHTML = `<p class="small" style="margin:0 0 6px">Groups are the people who share tools with each other (each group gets its own section in their Toolbox). Give a group <b>roles</b> and everyone in it gets those permissions;
        only admins can change who's in a group that has roles. People can also make their own groups from the Toolbox; they're all listed here.</p>
      <table class="stable"><thead><tr><th>Group</th><th>Members</th><th>Roles (for everyone in it)</th><th>Made by</th><th></th></tr></thead><tbody>${groups.map(g => `<tr data-g="${esc(g.id)}">
        <td><input class="field" data-a="name" value="${esc(g.name)}" style="width:160px"></td>
        <td><div class="row" style="gap:2px 10px">${checks(names.map(n => [n, n]), g.members, 'data-m')}</div></td>
        <td><div class="row" style="gap:2px 10px">${rd.roles.length ? checks(rd.roles.map(r => [r.id, r.name]), g.roles || [], 'data-gr') : '<span class="faint">no roles yet</span>'}</div></td>
        <td><select class="field" data-a="owner" style="width:auto">${g.members.map(m => `<option ${m === g.owner ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></td>
        <td style="text-align:right"><button class="btn sm danger" data-a="delg">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="faint">No groups yet.</td></tr>'}</tbody></table>
      <form id="grp-add" style="margin-top:10px" autocomplete="off">
        <div class="row"><b>Add group</b><input class="field" name="name" placeholder="group name, e.g. The garage guys" required maxlength="60" style="width:220px"><button class="btn primary">Add</button><span class="small" id="grp-msg"></span></div>
        <div class="row small" style="gap:2px 10px;margin-top:4px"><span class="faint">Members:</span>${checks(names.map(n => [n, n]), [], 'data-m')}</div>
        <div class="row small" style="gap:2px 10px;margin-top:4px"><span class="faint">Roles:</span>${rd.roles.length ? checks(rd.roles.map(r => [r.id, r.name]), [], 'data-gr') : '<span class="faint">none yet (Roles tab)</span>'}</div></form>`;
    $$('[data-g]', box).forEach(tr => {
      const id = tr.dataset.g;
      const save = async (extra = {}) => {
        try {
          await api('/api/admin/groups/' + id, { method: 'PUT', body: { name: $('[data-a=name]', tr).value, members: $$('[data-m]:checked', tr).map(x => x.dataset.m), roles: $$('[data-gr]:checked', tr).map(x => x.dataset.gr), ...extra } });
          await toolbox.loadGroups(); draw();
        } catch (er) { fail(er); }
      };
      $('[data-a=name]', tr).onchange = () => save();
      $$('[data-m], [data-gr]', tr).forEach(cb => cb.onchange = () => save());
      $('[data-a=owner]', tr).onchange = (e) => save({ owner: e.target.value });
      $('[data-a=delg]', tr).onclick = async () => {
        if (!confirm(`Delete the group “${$('[data-a=name]', tr).value}”? Nobody's tools are deleted; they stop being shared through it, and its roles stop applying.`)) return;
        try { await api('/api/groups/' + id, { method: 'DELETE' }); await toolbox.loadGroups(); draw(); } catch (er) { toast(er.message); }
      };
    });
    $('#grp-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api('/api/admin/groups', { method: 'POST', body: { name: f.name.value, members: $$('[data-m]:checked', f).map(x => x.dataset.m), roles: $$('[data-gr]:checked', f).map(x => x.dataset.gr) } });
        toast('Group added'); await toolbox.loadGroups(); draw();
      } catch (er) { $('#grp-msg').textContent = er.message; }
    };
  }

  async function drawLog(box) {
    const [users, log] = await Promise.all([api('/api/admin/users'), api(`/api/admin/logins?limit=500${logUser ? '&user=' + encodeURIComponent(logUser) : ''}${logFailed ? '&failed=1' : ''}`)]);
    const fails = log.filter(x => !x.ok).length;
    box.innerHTML = `<div class="row" style="margin-bottom:6px"><select class="field" id="lg-u" style="width:auto"><option value="">Every account</option>${users.map(u => `<option ${u.user === logUser ? 'selected' : ''}>${esc(u.user)}</option>`).join('')}</select>
        <label class="row small"><input type="checkbox" id="lg-f" ${logFailed ? 'checked' : ''}> failed only</label><span class="spacer"></span>
        <span class="small faint">${log.length} entr${log.length === 1 ? 'y' : 'ies'}${fails ? ` · ${fails} failed` : ''} · kept 90 days</span></div>
      <table class="stable"><thead><tr><th>When</th><th>Account</th><th>Result</th><th>IP address</th><th>Browser</th></tr></thead><tbody>${log.map(x => `<tr>
        <td class="small">${esc(fmtWhen(x.at))}</td>
        <td>${esc(x.user || '')}${x.ok || users.some(u => u.user === x.user) ? '' : ' <span class="faint small">(no such account)</span>'}</td>
        <td class="small">${x.ok ? `<span class="lg-ok">✓ ${x.what === 'setup' ? 'set up' : 'signed in'}</span>` : '<span class="lg-bad">✕ wrong password</span>'}</td>
        <td class="small mono">${esc(x.ip || '')}</td>
        <td class="small" title="${esc(x.agent || '')}">${esc(uaShort(x.agent))}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">Nothing logged yet. Sign-ins are logged from now on.</td></tr>'}</tbody></table>`;
    $('#lg-u').onchange = (e) => { logUser = e.target.value; draw(); };
    $('#lg-f').onchange = (e) => { logFailed = e.target.checked; draw(); };
  }

  async function drawBackups(box) {
    const b = await api('/api/admin/backups');
    box.innerHTML = `<p class="small" style="margin:0 0 8px">Peeg backs up everything people made (accounts, cars, notes, lists, history, photos, toolboxes, groups) about once a day,
      and keeps ${b.keepDays} days of backups (always the newest 3). The search index and store catalogs aren't in them; they're rebuilt.</p>
      ${b.off ? '<p class="err small">Automatic backups are off (GARAGE_BACKUPS=off).</p>' : ''}${b.error ? `<p class="err small">The last backup failed: ${esc(b.error)}</p>` : ''}
      <div class="row" style="margin-bottom:8px"><button class="btn primary" id="bk-now" ${b.running ? 'disabled' : ''}>${b.running ? 'Backing up…' : 'Back up now'}</button>
        <span class="small faint">Folder on the server: <code>${esc(b.folder)}</code></span></div>
      ${b.backups.length ? `<table class="stable"><thead><tr><th>Backup</th><th>Made</th><th>Size</th><th></th></tr></thead><tbody>${b.backups.map(x => `<tr>
        <td class="mono small">${esc(x.name)}</td><td class="small">${esc(fmtWhen(x.made))}</td><td class="small">${esc(fmtSize(x.size))}</td>
        <td style="text-align:right"><a class="btn sm" href="/api/admin/backups/${encodeURIComponent(x.name)}" download>Download</a></td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">No backups yet. The first one is made a minute after the server starts, or press Back up now.</p>'}
      <p class="small" style="margin-top:10px"><b>To restore:</b> stop Peeg, unzip a backup over the data folder, start Peeg again. Everyone has to sign in again.
        Backups live in the data folder unless <code>GARAGE_BACKUPS</code> points at another folder; put them on another disk or share so a dead disk doesn't take both (docs/HOSTING.md).</p>`;
    $('#bk-now', box).onclick = async () => {
      try { await api('/api/admin/backups', { method: 'POST', body: {} }); } catch (e) { return toast(e.message); }
      draw();
    };
    if (b.running) setTimeout(() => { if (tab === 'backups') draw().catch(() => {}); }, 1500);
  }
  // invite links (owner request 37): a link that makes one account, with roles picked here; the link is shown once
  async function drawInvites(box, fresh = null) {
    const [list, { roles }] = await Promise.all([api('/api/admin/invites'), api('/api/admin/roles')]);
    const now = Date.now() / 1000;
    const state = (x) => x.used ? `used by ${esc(x.usedBy || '?')} ${esc(fmtWhen(x.used))}` : x.expires < now ? 'expired' : `open · ${Math.ceil((x.expires - now) / 86400)} day${Math.ceil((x.expires - now) / 86400) === 1 ? '' : 's'} left`;
    const roleName = (id) => roles.find(r => r.id === id)?.name || id;
    box.innerHTML = `<p class="small" style="margin:0 0 8px">An invite link lets one person make their own account (they pick the name and password). Send it however you like; it works once.</p>
      ${fresh ? `<div class="inv-new"><div class="small"><b>New invite link</b> (copy it now: it isn't shown again)</div>
        <div class="row" style="flex-wrap:nowrap;margin-top:4px"><input class="field mono" id="inv-link" readonly value="${esc(location.origin + fresh)}"><button class="btn sm primary" id="inv-copy">Copy</button></div></div>` : ''}
      <form id="inv-f" class="form-grid" autocomplete="off" style="margin:10px 0">
        <label>Roles</label><div class="chips">${roles.length ? roles.map(r => `<label class="chip-x mt-chip"><input type="checkbox" value="${esc(r.id)}"> ${esc(r.name)}</label>`).join('') : '<span class="small faint">No roles yet.</span>'}</div>
        <label>Works for</label><select class="field" name="days" style="width:auto">${[1, 3, 7, 14, 30].map(d => `<option value="${d}" ${d === 7 ? 'selected' : ''}>${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select>
        <label>Note</label><input class="field" name="note" maxlength="80" placeholder="optional: who it's for, only you see this">
        <label></label><div class="row"><button class="btn primary">Make invite link</button></div></form>
      ${list.length ? `<table class="stable"><thead><tr><th>Made</th><th>Note</th><th>Roles</th><th>Status</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-id="${esc(x.id)}">
        <td class="small">${esc(fmtWhen(x.created))}<div class="faint">by ${esc(x.by)}</div></td><td class="small">${esc(x.note || '')}</td>
        <td class="small">${(x.roles || []).map(r => esc(roleName(r))).join(', ') || '<span class="faint">none</span>'}</td><td class="small">${state(x)}</td>
        <td style="text-align:right">${!x.used && x.expires >= now ? '<button class="btn sm" data-a="revoke">Withdraw</button>' : '<button class="btn sm" data-a="revoke" title="Take it off the list">✕</button>'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">No invite links yet.</p>'}`;
    const copy = $('#inv-copy', box);
    if (copy) copy.onclick = async () => { const i = $('#inv-link', box); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } copy.textContent = 'Copied'; };
    $('#inv-f', box).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await api('/api/admin/invites', { method: 'POST', body: { roles: $$('.chips input:checked', f).map(i => i.value), days: +f.days.value, note: f.note.value } });
        drawInvites(box, r.link).catch(er => toast(er.message));
      } catch (er) { toast(er.message); }
    };
    $$('tr[data-id] [data-a=revoke]', box).forEach(b => b.onclick = async () => {
      try { await api('/api/admin/invites/' + b.closest('tr').dataset.id, { method: 'DELETE' }); drawInvites(box).catch(er => toast(er.message)); } catch (er) { toast(er.message); }
    });
  }
  async function drawSite(box) {
    const s = await api('/api/legal');
    box.innerHTML = `<p class="small" style="margin:0 0 8px">Shown on the <a href="/legal.html" target="_blank" rel="noopener">Privacy &amp; terms page</a> (linked from the sign-in page and Help). A privacy policy has to say who runs the site and how to reach them.</p>
      <form id="site" class="form-grid" autocomplete="off">
        <label>Run by</label><input class="field" name="operator" maxlength="120" placeholder="your name (or club / company)" value="${esc(s.operator)}">
        <label>Contact</label><input class="field" name="contact" maxlength="200" placeholder="an email address people can write to" value="${esc(s.contact)}">
        <label>Server location</label><input class="field" name="location" maxlength="120" placeholder="optional, e.g. Maine, USA" value="${esc(s.location)}">
        <label>Policy date</label><input class="field" name="updated" type="date" value="${esc(s.updated)}" style="width:160px">
        <label></label><div class="row"><button class="btn primary">Save</button><span class="small" id="site-msg"></span></div></form>`;
    $('#site').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/site', { method: 'PUT', body: { operator: f.operator.value, contact: f.contact.value, location: f.location.value, updated: f.updated.value } }); $('#site-msg').textContent = 'Saved'; }
      catch (er) { $('#site-msg').textContent = er.message; }
    };
  }
  go(tab);
}

// ================================================================ manuals: list + upload
const canUpload = () => !!me && (me.admin || (me.perms || []).includes('manuals.upload'));
const canRemoveManuals = () => !!me && (me.admin || (me.perms || []).includes('manuals.remove'));   // also needed to replace an installed one
const UPLOAD_CHUNK = 8 * 1024 * 1024;
const manualJobs = { attach: {}, link: {}, linked: {}, seen: new Set(), timer: null, queue: [], running: false };
const fmtSize = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

async function reloadManuals() {
  await manual.load();
  if (!car) return;
  manual.use(car.manuals || []);
  renderLeft();
  renderProps();
  updateStatus();
}
function openManuals() {
  openModal('Manuals', `<div class="mn-split"><div class="mn-main"><div id="mn-table"></div><div class="acc-sec">Upload a manual</div><div id="mn-up"></div></div>
    <div id="mn-lemon"></div></div>`, true);
  drawManualTable();
  const up = $('#mn-up');
  if (!canUpload()) {
    up.innerHTML = `<p class="small">Adding manuals needs the <b>Add manuals</b> permission (the Manual adder or Manual management role). Ask an admin to give your account a role that has it.</p>`;
    return;
  }
  const pick = (id, extra) => `<input type="file" id="${id}" ${extra} style="position:absolute;inset:0;opacity:0;cursor:pointer">`;
  up.innerHTML = `<p class="small" style="margin:0 0 6px">Pick the manuals' <b>.zip</b> files exactly as you downloaded them from LEMON Manuals (one, several,
      or a whole folder of them), or drop them here. Each is uploaded, checked, then unpacked and indexed for search on the server (a minute or two for a big manual).</p>
    <div class="row" style="flex-wrap:wrap;gap:6px">
      <label class="btn primary" style="position:relative;overflow:hidden">Choose zips…${pick('mn-file', 'accept=".zip,application/zip" multiple')}</label>
      <label class="btn" style="position:relative;overflow:hidden">Choose a folder…${pick('mn-dir', 'webkitdirectory')}</label>
      <button class="btn" id="mn-lemon-b" title="Browse LEMON Manuals beside this list; its Download goes straight to the server">Find on LEMON Manuals…</button></div>
    <label class="row small mn-opt" style="margin-top:8px"><input type="checkbox" id="mn-auto" ${store.get('mnAuto', true) ? 'checked' : ''}>
      <span>Install each one right away with the name it suggests (skips manuals that are already installed)</span></label>
    <label class="row small mn-opt"><input type="checkbox" id="mn-link" ${store.get('mnLink', true) ? 'checked' : ''}>
      <span>Then link it to every car of mine it fits (same make and model, model year within the car's generation or two years)</span></label>
    <div id="mn-jobs" style="margin-top:8px"></div>`;
  const go = (list) => uploadManuals([...list].filter(f => /\.zip$/i.test(f.name)));
  $('#mn-file').onchange = (e) => { go(e.target.files); e.target.value = ''; };
  $('#mn-dir').onchange = (e) => { go(e.target.files); e.target.value = ''; };
  $('#mn-lemon-b').onclick = () => toggleLemon();
  $('#mn-auto').onchange = (e) => store.set('mnAuto', e.target.checked);
  $('#mn-link').onchange = (e) => store.set('mnLink', e.target.checked);
  const modal = up.closest('.modal') || up;
  modal.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); up.classList.add('drop-on'); } });
  modal.addEventListener('dragleave', (e) => { if (!modal.contains(e.relatedTarget)) up.classList.remove('drop-on'); });
  modal.addEventListener('drop', (e) => { e.preventDefault(); up.classList.remove('drop-on'); go(e.dataTransfer.files); });
  refreshManualJobs();
}
function drawManualTable() {
  const box = $('#mn-table');
  if (!box) return;
  const inst = manual.data?.manuals || {};
  const keys = Object.keys(MANUAL_LABEL);
  box.innerHTML = keys.length ? `<table class="stable"><thead><tr><th>Manual</th><th>Status</th><th>This car</th><th></th></tr></thead><tbody>${keys.map(k => `<tr data-k="${esc(k)}">
      <td>${esc(MANUAL_LABEL[k])} ${mBadge(k)}</td>
      <td class="small">${inst[k] ? 'installed' : '<span style="color:var(--orange-t)">not installed: upload its zip</span>'}</td>
      <td class="small">${(car?.manuals || []).includes(k) ? 'linked' : '–'}</td>
      <td style="text-align:right">${canRemoveManuals() ? '<button class="btn sm danger" data-a="rm">Remove</button>' : ''}</td></tr>`).join('')}</tbody></table>
    <p class="small" style="margin-top:6px">Link a manual to a car under <b>Car settings › Manuals</b>.</p>` : '<div class="empty">No manuals yet.</div>';
  $$('[data-a=rm]', box).forEach(b => b.onclick = async () => {
    const k = b.closest('tr').dataset.k;
    if (!confirm(`Remove “${MANUAL_LABEL[k]}”? Its files are deleted from the server for everyone. Notes and lists stay. You can upload the zip again later.`)) return;
    try { await api('/api/manuals/' + k, { method: 'DELETE' }); delete MANUAL_LABEL[k]; await reloadManuals(); drawManualTable(); toast('Manual removed'); }
    catch (er) { toast(er.message); }
  });
}
/** LEMON Manuals' own site in a frame (served by Peeg under /lemon/, scripts removed), in a column to the right of the manuals list
 *  (the dialog widens: `.modal-card.mn-side`; stacked on phones). Starts at the open car's make and year. Its "Download manual" goes
 *  to the server as an upload job, which the list on the left then shows and links like a bulk upload. */
function toggleLemon() {
  const box = $('#mn-lemon'), card = $('.modal-card');
  if (box.firstChild) { box.innerHTML = ''; card.classList.remove('mn-side'); $('#mn-lemon-b').classList.remove('on'); return; }
  const start = car?.make && +car.year ? `/lemon/${encodeURIComponent(car.make.trim())}/${+car.year}/` : '/lemon/';
  box.innerHTML = `<div class="mn-lemon-h"><b>LEMON Manuals</b>
      <a href="/lemon/" target="mn-lemon-f" class="small">Home</a>
      <button class="btn sm" id="mn-lemon-x" title="Close LEMON Manuals" style="margin-left:auto">Close</button></div>
    <div class="small mn-lemon-tip">Open the manual, click its <b>Download .zip</b> link, type the word the site asks for and click
      <b>Download manual</b>: it downloads to the server, installs itself and is linked to your cars it fits. Its progress shows under <b>Upload a manual</b>.</div>
    <iframe name="mn-lemon-f" class="mn-lemon-f" src="${esc(start)}" title="LEMON Manuals"></iframe>`;
  $('#mn-lemon-x').onclick = () => toggleLemon();
  card.classList.add('mn-side');
  $('#mn-lemon-b').classList.add('on');
  refreshManualJobs();
}
/** Uploads LEMON zips one after another (a batch can be dozens of manuals; one at a time keeps the server and the link calm).
 *  With "install right away" the server installs each as soon as it's checked, so closing the tab after the last upload is fine. */
async function uploadManuals(files) {
  if (!files.length) return toast("Pick the manuals' .zip files");
  const auto = $('#mn-auto') ? $('#mn-auto').checked : files.length > 1;
  const link = auto && ($('#mn-link') ? $('#mn-link').checked : true);
  manualJobs.queue = manualJobs.queue.concat(files.map(f => ({ f, auto, link })));
  if (manualJobs.running) return refreshManualJobs();
  manualJobs.running = true;
  while (manualJobs.queue.length) {
    const { f, auto, link } = manualJobs.queue.shift();
    await uploadManual(f, auto, link);
  }
  manualJobs.running = false;
  refreshManualJobs();
}
async function uploadManual(file, auto = false, link = false) {
  if (!/\.zip$/i.test(file.name)) return toast("Pick the manual's .zip file");
  let job;
  try { job = await api('/api/manuals/uploads', { method: 'POST', body: { name: file.name, size: file.size, auto } }); }
  catch (er) { return toast(er.message); }
  if (auto) manualJobs.link[job.id] = link;
  else if (car && canEdit()) manualJobs.attach[job.id] = true;
  await refreshManualJobs();
  try {
    let off = 0;
    while (off < file.size) {
      const r = await fetch(`/api/manuals/uploads/${job.id}?offset=${off}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(off, off + UPLOAD_CHUNK) });
      const j = await r.json();
      if (!r.ok && r.status !== 409) throw new Error(j.error || r.statusText);
      off = j.received;
      const bar = $(`[data-j="${job.id}"]`);
      if (bar) { $('.progress > div', bar).style.width = (100 * off / file.size).toFixed(1) + '%'; $('.up-n', bar).textContent = `${fmtSize(off)} of ${fmtSize(file.size)}`; }
    }
  } catch (er) {
    if (manualJobs.cancelled?.has(job.id)) toast('Upload cancelled');
    else {
      toast('Upload failed: ' + er.message);
      await api(`/api/manuals/uploads/${job.id}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  if (!$('#mn-jobs') && !auto) toast('Manual uploaded. Open Garage › Manuals… to install it.');
  refreshManualJobs();
}
/** links a freshly installed manual to every car of mine (that I can edit) it fits; returns the names of those cars */
async function linkManualToCars(key) {
  const names = [];
  for (const c of garage.cars) {
    if (c.role === 'view' || (c.manuals || []).includes(key) || !manualFits(key, manualCrit(c))) continue;
    c.manuals = [...(c.manuals || []), key];
    names.push(c.nickname || c.name);
    if (c === car) { manual.use(car.manuals); carChanged(); continue; }
    await api('/api/cars/' + c.id, { method: 'PUT', body: { manuals: c.manuals } }).catch(er => toast(`Couldn't link it to ${c.name}: ${er.message}`));
  }
  return names;
}
async function refreshManualJobs() {
  clearTimeout(manualJobs.timer);
  const box = $('#mn-jobs');
  let jobs;
  try { jobs = (await api('/api/manuals/uploads')).filter(j => j.user === me.user); } catch { return; }
  if (!manualJobs.started) {   // finished before this page was loaded: already handled then
    manualJobs.started = true;
    for (const j of jobs) if (['done', 'error', 'skipped'].includes(j.state)) manualJobs.seen.add(j.id);
  }
  for (const j of jobs.filter(j => j.state === 'done' && !manualJobs.seen.has(j.id))) {
    manualJobs.seen.add(j.id);
    await reloadManuals();
    if (manualJobs.link[j.id] || (j.source === 'lemon' && store.get('mnLink', true))) {
      manualJobs.linked[j.id] = await linkManualToCars(j.key);
      renderLeft();
      renderProps();
      updateStatus();
    } else if (manualJobs.attach[j.id] && car && canEdit() && !(car.manuals || []).includes(j.key)) {
      car.manuals = [...(car.manuals || []), j.key];
      manual.use(car.manuals);
      carChanged();
      renderLeft();
      renderProps();
      updateStatus();
    }
    toast(`Installed ${j.label || j.key}`);
    drawManualTable();
  }
  if (jobs.some(j => ['fetching', 'checking', 'queued', 'installing'].includes(j.state)) || manualJobs.running) manualJobs.timer = setTimeout(refreshManualJobs, 1500);
  else if ($('.mn-lemon-f')) manualJobs.timer = setTimeout(refreshManualJobs, 3000);   // a LEMON download can start in the frame any time
  if (!box) return;
  const left = manualJobs.queue.length;
  const count = (st) => jobs.filter(j => j.state === st).length;
  const sum = jobs.length + left > 1 ? `<div class="small row" style="margin-bottom:6px;gap:10px;flex-wrap:wrap"><b style="font-weight:500">${jobs.length + left} manuals:</b>
      ${[['uploading', 'uploading'], ['fetching', 'downloading from LEMON'], ['done', 'installed'], ['installing', 'installing'], ['queued', 'waiting to install'], ['ready', 'to name and install'], ['skipped', 'skipped'], ['error', 'failed']]
        .filter(([st]) => count(st)).map(([st, l]) => `<span>${count(st)} ${l}</span>`).join('')}${left ? `<span>${left} still to upload</span>` : ''}
      ${jobs.some(j => ['done', 'error', 'skipped'].includes(j.state)) ? '<button class="btn sm" data-a="clear" style="margin-left:auto">Dismiss finished</button>' : ''}</div>` : '';
  const busy = (j, text) => `<div class="small row"><span class="spinner"></span> ${esc(text)}</div>`;
  box.innerHTML = sum + jobs.map(j => `<div class="up-job" data-j="${esc(j.id)}">
      <div class="row"><b style="font-weight:500">${esc(j.file)}</b><span class="faint">${fmtSize(j.size)}</span>
        ${['uploading', 'fetching', 'ready', 'done', 'error', 'skipped'].includes(j.state) ? `<button class="btn sm" data-a="x" style="margin-left:auto">${['uploading', 'fetching', 'ready'].includes(j.state) ? 'Cancel' : 'Dismiss'}</button>` : ''}</div>
      ${j.state === 'uploading' ? `<div class="progress"><div style="width:${(100 * j.received / j.size).toFixed(1)}%"></div></div><div class="small up-n">${fmtSize(j.received)} of ${fmtSize(j.size)}</div>` : ''}
      ${j.state === 'fetching' ? (j.size ? `<div class="progress"><div style="width:${(100 * j.received / j.size).toFixed(1)}%"></div></div>` : '')
        + `<div class="small up-n">Downloading from LEMON Manuals to the server: ${fmtSize(j.received)}${j.size ? ` of ${fmtSize(j.size)}` : ''}</div>` : ''}
      ${j.state === 'checking' ? busy(j, 'Checking the zip…') : ''}
      ${['queued', 'installing'].includes(j.state) ? busy(j, j.msg || 'Installing…') : ''}
      ${j.state === 'error' ? `<div class="small" style="color:var(--red)">${esc(j.msg)}</div>` : ''}
      ${j.state === 'done' ? `<div class="small" style="color:var(--green)">✓ Installed as “${esc(j.label || j.key)}”${manualJobs.linked[j.id]
        ? (manualJobs.linked[j.id].length ? ` and linked to ${esc(manualJobs.linked[j.id].join(', '))}` : '; none of your cars fits it')
        : (car?.manuals || []).includes(j.key) ? ` and linked to ${esc(car.name)}` : ''}.</div>` : ''}
      ${j.state === 'skipped' ? `<div class="small faint">Skipped: ${esc(j.msg)}.</div>` : ''}
      ${j.state === 'ready' && j.suggest.existing && manual.data?.manuals?.[j.suggest.key] && !canRemoveManuals()
        ? `<div class="small" style="margin:4px 0 6px">Found <b>${esc(j.info.name)}</b>. It's already installed as “${esc(j.suggest.label)}”;
            replacing an installed manual needs the <b>Remove or replace installed manuals</b> permission (the Manual management role).</div>`
        : ''}
      ${j.state === 'ready' && !(j.suggest.existing && manual.data?.manuals?.[j.suggest.key] && !canRemoveManuals()) ? `<div class="small" style="margin:4px 0 6px">Found <b>${esc(j.info.name)}</b>: ${esc(j.info.sections.join(', '))}.
          ${j.suggest.existing ? (manual.data?.manuals?.[j.suggest.key] ? ' <span style="color:var(--orange-t)">This replaces the installed copy.</span>' : ' This is the manual already listed as “' + esc(j.suggest.label) + '”, so cars that use it pick it up.') : ''}</div>
        <div class="form-grid"><label>Name</label><input class="field" data-f="label" value="${esc(j.suggest.label)}">
          <label>Badge</label><input class="field" data-f="short" value="${esc(j.suggest.short)}" maxlength="12" style="width:120px">
          ${car && canEdit() ? `<label></label><label class="row small"><input type="checkbox" data-f="attach" ${manualJobs.attach[j.id] !== false ? 'checked' : ''}> Link it to ${esc(car.name)}</label>` : ''}
          <label></label><div class="row"><button class="btn primary" data-a="install">Install</button></div></div>` : ''}
    </div>`).join('');
  const clear = $('[data-a=clear]', box);
  if (clear) clear.onclick = async () => {
    for (const j of jobs.filter(j => ['done', 'error', 'skipped'].includes(j.state))) await api(`/api/manuals/uploads/${j.id}`, { method: 'DELETE' }).catch(() => {});
    refreshManualJobs();
  };
  $$('[data-j]', box).forEach(el => {
    const id = el.dataset.j;
    const x = $('[data-a=x]', el);
    if (x) x.onclick = async () => { (manualJobs.cancelled ||= new Set()).add(id); await api(`/api/manuals/uploads/${id}`, { method: 'DELETE' }).catch(er => toast(er.message)); refreshManualJobs(); };
    const go = $('[data-a=install]', el);
    if (go) go.onclick = async () => {
      const at = $('[data-f=attach]', el);
      manualJobs.attach[id] = at ? at.checked : false;
      try { await api(`/api/manuals/uploads/${id}/install`, { method: 'POST', body: { label: $('[data-f=label]', el).value, short: $('[data-f=short]', el).value } }); }
      catch (er) { toast(er.message); }
      refreshManualJobs();
    };
  });
}

// ================================================================ vertical tabs + left panel
function renderVtabs() {
  const lt = $('#lefttabs');
  lt.innerHTML = '';
  for (const [id, title] of LEFT_TABS) {
    const b = h(`<button title="${title}" data-l="${id}">${I[id]}</button>`);
    b.onclick = () => setLeft(id);
    lt.append(b);
  }
  const pt = $('#proptabs');
  pt.innerHTML = '';
  for (const [id, title] of PROP_TABS) {
    const b = h(`<button title="${title}" data-p="${id}">${I[id]}</button>`);
    b.onclick = () => setProp(id);
    pt.append(b);
  }
}
function setLeft(mode) {
  state.left = mode;
  store.set('left', mode);
  $$('#lefttabs button').forEach(b => b.classList.toggle('on', b.dataset.l === mode));
  const t = LEFT_TABS.find(x => x[0] === mode);
  $('#left-title').textContent = t[1];
  $('#left-icon').innerHTML = I[mode];
  renderLeft();
}
function renderLeft() {
  const el = $('#leftpanel');
  const keepQ = el.querySelector('input.lp-q')?.value ?? '';
  ({ outliner: leftOutliner, manual: leftManual, search: leftSearch, projects: leftProjects, notes: leftNotes, checklists: leftChecklists, history: leftHistory, shopping: leftShopping, toolbox: leftToolbox })[state.left](el, keepQ);
}

function linkedCounts(pid) {
  return { n: ws.notesForPart(pid).length, c: ws.checklists.filter(c => c.part === pid).length, s: ws.shopping.filter(s => s.part === pid).length };
}
function miniBadges(pid) {
  const k = linkedCounts(pid);
  return `${k.n ? `<span class="mini n" title="notes">${k.n}</span>` : ''}${k.c ? `<span class="mini c" title="checklists">${I.checklists}${k.c}</span>` : ''}${k.s ? `<span class="mini s" title="shopping items">$${k.s}</span>` : ''}`;
}

function leftOutliner(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter…" value="${esc(q)}">
      <button class="hbtn" id="ol-exp" title="Expand all">⊞</button><button class="hbtn" id="ol-col" title="Collapse all">⊟</button></div></div>
    <div class="lp-body" id="ol"></div>`;
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#ol', el);
    list.innerHTML = '';
    list.append(h(`<div class="ol-row" style="--d:0"><span class="tw">▼</span><span class="ic">${I.car}</span><span class="ol-name"><b style="font-weight:500">${esc(car.name)}</b></span></div>`));
    for (const L of LAYERS) {
      const ps = carParts().filter(p => p.layer === L.id && (!f || (pname(p.id) + ' ' + p.terms.join(' ') + ' ' + p.kw.join(' ')).toLowerCase().includes(f)));
      if (f && !ps.length) continue;
      const open = f ? true : state.olOpen.has(L.id);
      const on = viewer.layerOn[L.id];
      const row = h(`<div class="ol-row ${on ? '' : 'off'}" style="--d:1"><span class="tw">${open ? '▼' : '▶'}</span><span class="ic">${I.folder}</span><span class="dot" style="background:${L.color}"></span><span class="ol-name">${esc(L.name)}</span>
        <span class="badges"><span class="faint" style="font-size:10px">${ps.length}</span><button class="eye ${on ? '' : 'off'}" title="Show / hide (Ctrl-click: show only this)">${on ? I.eye : I.eyeoff}</button></span></div>`);
      row.onclick = (e) => {
        if (e.target.closest('.eye')) {
          if (e.ctrlKey || e.shiftKey) LAYERS.forEach(x => viewer.setLayer(x.id, x.id === L.id || x.id === 'frame'));
          else viewer.setLayer(L.id, !viewer.layerOn[L.id]);
          clearPresetHL();
          viewer._paint();
          renderStickies();
          return draw();
        }
        if (state.olOpen.has(L.id)) state.olOpen.delete(L.id); else state.olOpen.add(L.id);
        store.set('olOpen', [...state.olOpen]);
        draw();
      };
      list.append(row);
      if (!open) continue;
      for (const p of ps) {
        const pr = h(`<div class="ol-row ${state.part === p.id ? 'sel' : ''} ${on ? '' : 'off'}" style="--d:2" data-id="${p.id}"><span class="tw"></span><span class="ic">${I.mesh}</span><span class="ol-name">${esc(pname(p.id))}</span><span class="badges">${miniBadges(p.id)}</span></div>`);
        pr.onclick = () => selectPart(p.id);
        pr.ondblclick = () => selectPart(p.id, { focus: true });
        list.append(pr);
      }
    }
  };
  $('.lp-q', el).oninput = draw;
  $('#ol-exp', el).onclick = () => { LAYERS.forEach(l => state.olOpen.add(l.id)); store.set('olOpen', [...state.olOpen]); draw(); };
  $('#ol-col', el).onclick = () => { state.olOpen.clear(); store.set('olOpen', []); draw(); };
  draw();
}

function leftManual(el) {
  el.innerHTML = `
    <div class="lp-head"><input class="lp-q" placeholder="Find section by title…"></div>
    <div class="lp-body"><div class="tree" id="mtree"></div></div>`;
  const tree = $('#mtree', el);
  const drawRoots = () => {
    tree.innerHTML = manual.keys.length ? '' : `<div class="empty">No manuals linked to this car. Add one in <a href="#" id="go-car">Car settings › Manuals</a>.</div>`;
    $('#go-car', tree)?.addEventListener('click', e => { e.preventDefault(); setProp('car', true); });
    for (const m of manual.keys) {
      tree.append(h(`<div class="grp-h">${mBadge(m)} ${esc(MANUAL_LABEL[m] || m)}</div>`));
      for (const r of manual.data.manuals[m].roots) tree.append(treeNode(m, r, [r.t]));
    }
  };
  const q = $('.lp-q', el);
  q.oninput = debounce(() => {
    if (!q.value.trim()) return drawRoots();
    const res = manual.findNodes(q.value, 80);
    tree.innerHTML = res.length ? '' : '<div class="empty">No section titles match. Try the Search tab for full text.</div>';
    for (const e of res) {
      const row = h(`<div class="li li-col"><span>${esc(e.t)} ${mBadge(e.m)}</span><span class="sub">${esc(e.path.slice(0, -1).join(' › '))}</span></div>`);
      row.onclick = () => openNode(e.m, e.node, e.path);
      tree.append(row);
    }
  }, 160);
  drawRoots();
}

function treeNode(m, node, path) {
  const kids = manual.children(m, node);
  const isFolder = kids.length > 0;
  const wrap = h(`<div></div>`);
  const row = h(`<div class="tn ${isFolder ? 'folder' : 'leaf'}"><span class="tw"></span><span>${esc(node.t)}</span></div>`);
  wrap.append(row);
  let kidsEl = null;
  row.onclick = (e) => {
    e.stopPropagation();
    if (!isFolder) return openPage(m, node.p, node.t);
    if (kidsEl) { kidsEl.remove(); kidsEl = null; row.classList.remove('open'); return; }
    kidsEl = h(`<div class="kids"></div>`);
    for (const k of kids) kidsEl.append(treeNode(m, k, [...path, k.t]));
    wrap.append(kidsEl);
    row.classList.add('open');
  };
  return wrap;
}
function openNode(m, node, path) {
  const kids = manual.children(m, node);
  if (!kids.length && node.p != null) return openPage(m, node.p, node.t);
  openTab({ id: `sec:${m}:${path.join('/')}`, type: 'section', m, path, title: node.t, node });
}

function leftSearch(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><input class="lp-q" placeholder="e.g. oil pressure, torque, DTC 24…" value="${esc(q)}">
      <div class="lp-row"><select id="sm" class="field" style="width:auto"><option value="">All of this car's manuals</option>${manual.keys.map(k => `<option value="${k}">${esc(MANUAL_LABEL[k] || k)}</option>`).join('')}</select>
      <span class="small" id="scount"></span></div></div>
    <div class="lp-body" id="sres"></div>`;
  const run = debounce(async () => {
    const v = $('.lp-q', el).value.trim();
    const out = $('#sres', el);
    if (v.length < 2) { out.innerHTML = '<div class="empty">Searches the text of every page in this car\'s manuals. Words are prefix-matched (“torq” finds torque).</div>'; return; }
    out.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    const res = await manual.search(v, $('#sm', el).value);
    $('#scount', el).textContent = res.length + ' results';
    out.innerHTML = res.length ? '' : '<div class="empty">Nothing found.</div>';
    for (const r of res) {
      const row = h(`<div class="li li-col"><span>${esc(r.title)} ${mBadge(r.m)}</span><span class="sub">${esc(r.crumbs)}</span><span class="small">${r.snippet.replace(/<(?!\/?mark>)[^>]*>/g, '')}</span></div>`);
      row.onclick = () => openPage(r.m, r.p, r.title);
      out.append(row);
    }
  }, 220);
  $('.lp-q', el).oninput = run;
  $('#sm', el).onchange = run;
  run();
  setTimeout(() => $('.lp-q', el).focus(), 0);
}

function leftNotes(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter notes or #tag…" value="${esc(q)}"><button class="btn primary sm" id="nn">+ New</button></div></div>
    <div class="lp-body" id="nlist"></div>`;
  $('#nn', el).onclick = () => openNote(ws.addNote({ parts: state.part ? [state.part] : [] }).id, true);
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#nlist', el);
    list.innerHTML = '';
    const notes = ws.notes.filter(n => !f || (f.startsWith('#') ? n.tags.some(t => ('#' + t).toLowerCase().startsWith(f)) : (n.title + ' ' + n.body + ' ' + n.tags.join(' ')).toLowerCase().includes(f)))
      .sort((a, b) => (b.pinned - a.pinned) || b.updated.localeCompare(a.updated));
    if (!notes.length) list.innerHTML = '<div class="empty">No notes yet.</div>';
    for (const n of notes) {
      const parts = (n.parts || []).map(id => pname(id)).filter(Boolean);
      const row = h(`<div class="li li-col ${state.active === 'note:' + n.id ? 'active' : ''}"><span>${n.pinned ? ic('pin') : ''}${esc(n.title || 'Untitled')}</span>
        <span class="sub">${timeAgo(n.updated)}${n.tags.length ? ' · ' + n.tags.map(t => '#' + esc(t)).join(' ') : ''}${parts.length ? ' · ' + esc(parts.join(', ')) : ''}</span></div>`);
      row.onclick = () => openNote(n.id);
      list.append(row);
    }
    const tags = [...new Set(ws.notes.flatMap(n => n.tags))].sort();
    if (tags.length) {
      list.append(h(`<div class="grp-h">Tags</div>`));
      const tg = h(`<div class="chips" style="padding:0 8px"></div>`);
      tags.forEach(t => { const c = h(`<span class="chip-x tag" style="cursor:pointer;padding-right:7px">#${esc(t)}</span>`); c.onclick = () => { $('.lp-q', el).value = '#' + t; draw(); }; tg.append(c); });
      list.append(tg);
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

function leftChecklists(el) {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><span class="small spacer">Job checklists for this car</span><button class="btn primary sm" id="nc">+ New</button><button class="btn sm" id="nd" title="A troubleshooting flowchart: checks, their answers and what it could be">+ Troubleshoot</button></div>
      <div class="lp-row" style="margin-top:4px"><button class="btn sm" id="cb" style="flex:1">Open checklist board</button></div></div>
    <div class="lp-body" id="clist"></div>`;
  $('#nc', el).onclick = () => openChecklist(ws.addChecklist({ part: state.part, title: state.part ? pname(state.part) + ' job' : 'New checklist' }).id);
  $('#nd', el).onclick = () => newTroubleshooting({ part: state.part, title: state.part ? pname(state.part) + ' – troubleshooting' : 'Troubleshooting' });
  $('#cb', el).onclick = openCkBoard;
  const list = $('#clist', el);
  if (!ws.checklists.length) list.innerHTML = '<div class="empty">No checklists yet. Open a manual procedure and press “Make checklist from steps”, or + Troubleshoot to work out what\'s wrong.</div>';
  for (const c of ws.checklists.map((x, i) => [x, i]).sort(([a, i], [b, j]) => rk(a) - rk(b) || i - j).map(([x]) => x)) {
    const s = ckSum(c);
    const row = h(`<div class="li li-col ${state.active === 'ck:' + c.id ? 'active' : ''}"><span>${isDiag(c) ? ic('diag') : ''}${esc(c.title)}</span>
      <span class="sub">${esc(s.text)}${c.part ? ' · ' + esc(pname(c.part)) : ''}</span>
      <div class="progress" style="width:100%;margin:3px 0 0;height:3px"><div style="width:${s.pct * 100}%"></div></div></div>`);
    row.onclick = () => openChecklist(c.id);
    list.append(row);
  }
}

function leftShopping(el) {
  const need = ws.shopping.filter(s => s.status === 'need');
  const total = need.reduce((a, s) => a + money(s.price) * (s.qty || 1), 0);
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><span class="small spacer">${need.length} to buy · est. ${fmtMoney(total)}</span><button class="btn primary sm" id="os">Open list</button></div></div>
    <div class="lp-body" id="slist"></div>`;
  $('#os', el).onclick = () => openShopping();
  const list = $('#slist', el);
  if (!ws.shopping.length) list.innerHTML = '<div class="empty">Nothing on the list. Add parts from a part\'s properties, the parts finder, or the clipper.</div>';
  for (const st of ['need', 'ordered', 'have']) {
    const items = ws.shopping.filter(s => s.status === st);
    if (!items.length) continue;
    list.append(h(`<div class="grp-h status-${st}">${{ need: 'To buy', ordered: 'Ordered', have: 'Have it' }[st]}</div>`));
    for (const s of items) {
      const row = h(`<div class="li li-col"><span>${esc(s.name || '(unnamed)')}</span><span class="sub">${esc(s.kind)}${s.price ? ' · ' + esc(s.price) : ''}${s.source ? ' · ' + esc(s.source) : ''}</span></div>`);
      row.onclick = () => openShopping();
      list.append(row);
    }
  }
}

function leftToolbox(el, keepQ = '') {
  const total = toolbox.tools.reduce((a, x) => a + money(x.price), 0);
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="field lp-q" placeholder="Filter tools…" value="${esc(keepQ)}"><button class="btn primary sm" id="tb-open">Open</button></div>
      <div class="small" style="margin-top:4px">${toolbox.tools.length} tool${toolbox.tools.length === 1 ? '' : 's'}${total ? ' · ' + fmtMoney(total) + ' paid' : ''} · yours, on every car${toolbox.coOwned.length ? ` · ${toolbox.coOwned.length} co-owned` : ''}${toolbox.seeOnly.length ? ` · ${toolbox.seeOnly.length} shared with you` : ''}${toolbox.parts.length ? ` · ${toolbox.parts.length} part${toolbox.parts.length === 1 ? '' : 's'} owned together` : ''}</div></div>
    <div class="lp-body" id="tblist"></div>`;
  $('#tb-open', el).onclick = () => openToolbox();
  const draw = () => {
    const q = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#tblist', el);
    const hit = (x) => !q || `${x.name} ${x.brand} ${x.pn} ${x.notes} ${x.owner || ''}`.toLowerCase().includes(q);
    const xs = [...toolbox.all.filter(hit).sort((a, b) => !!a.owner - !!b.owner || a.name.localeCompare(b.name)), ...toolbox.parts.filter(hit).sort((a, b) => a.name.localeCompare(b.name))];
    list.innerHTML = toolbox.all.length || toolbox.parts.length ? '' : '<div class="empty">No tools yet. Add the ones you own; tools marked bought on a shopping list show up here by themselves.</div>';
    for (const x of xs) {
      const row = h(`<div class="li li-col"><span>${x.kind === 'part' ? '<span class="faint">part · </span>' : ''}${esc(x.name || '(unnamed)')}</span><span class="sub">${[toolWhose(x), keptLabel(x.keptAt), x.brand, x.price, toolFrom(x)].filter(Boolean).map(esc).join(' · ')}</span></div>`);
      row.onclick = () => openToolbox({ focus: x.id });
      list.append(row);
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

// ================================================================ toolbox
function openToolbox(opts = {}) {
  openTab({ id: 'toolbox', type: 'toolbox', title: 'Toolbox' });
  if (opts.focus) setTimeout(() => { const r = $(`#view-doc [data-tool="${opts.focus}"]`); if (r) { r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); } }, 30);
}
/** a toolbox table's From cell: the project / car shopping list it was bought on (or "added by hand"), then the store link */
const fromCell = (x) => `<td class="small">${x.from ? `${x.from.car === car?.id && x.from.project && ws?.project(x.from.project) ? `<a href="#" data-pj="${esc(x.from.project)}">${esc(x.from.projectTitle || 'project')}</a>` : esc(x.from.projectTitle || '')}${x.from.projectTitle ? '<br>' : ''}<span class="faint">${esc(x.from.carName || '')} shopping list</span>` : '<span class="faint">added by hand</span>'}
  ${x.url ? `<br><a href="${extLink(x.url)}" target="_blank" rel="noopener">${esc(x.source || 'link')} ↗</a>` : ''}</td>`;
/** where a tool came from, in a few words */
const toolFrom = (x) => x.from ? `bought for ${x.from.projectTitle || x.from.carName || 'a car'}` : (x.source || '');
/** whose a tool is, for a tool from toolbox.all: '' (yours), "co-owned with bob" or "bob's" */
const toolWhose = (x) => !x.owner ? ((x.coowners || []).length ? `co-owned with ${x.coowners.join(', ')}` : '') : x.co ? `co-owned with ${x.owner}` : `${x.owner}'s`;
/** an entry of a share list: an account name, or "group:<id>" → "<name> group" */
const shareName = (u) => u.startsWith('group:') ? `${toolbox.group(u.slice(6))?.name || 'a'} group` : u;
/** a tool's sharing, for its Share button: co-owners first, then who can just see it */
function shareLabel(x) {
  const co = x.coowners || [], see = toolbox.sharedWith(x).filter(u => !co.includes(u)).map(shareName);
  return [co.length ? `co-owned with ${co.join(', ')}` : '', see.length ? `${see.join(', ')} can see` : ''].filter(Boolean).join(' · ') || 'Share…';
}
/** where something owned together is kept: '' | 'floats' | an account */
const keptLabel = (k) => !k ? '' : k === 'floats' ? 'floats between you' : k === me?.user ? 'kept at your place' : `kept at ${k}'s`;
/** a "kept at" picker for something `people` own together (set its value after creating it) */
const keptSel = (people) => `<select class="kept" data-kept title="Whose garage it's in"><option value="">Kept at: –</option>${people.map(u => `<option value="${esc(u)}">At ${u === me.user ? 'your place' : esc(u) + "'s"}</option>`).join('')}<option value="floats">Floats between you</option></select>`;
function renderToolbox(el, t) {
  const q = (t.q || '').toLowerCase();
  const xs = toolbox.tools.filter(x => !q || `${x.name} ${x.brand} ${x.pn} ${x.notes} ${x.source}`.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const total = toolbox.tools.reduce((a, x) => a + money(x.price), 0);
  const bought = toolbox.tools.filter(x => x.from).length;
  // projects on the open car that use a tool: added from the toolbox, or bought for that project
  const usedIn = (id) => !ws ? [] : ws.projects.filter(p => (p.tools || []).some(r => r.id === id) || ws.linked(p.id).shopping.some(x => Toolbox.shopId(car.id, x.id) === id));
  const all = toolbox.data.shareAll || [];
  const sq = (x) => !q || `${x.name} ${x.brand} ${x.pn} ${x.notes} ${x.source} ${x.owner}`.toLowerCase().includes(q);
  const byOwner = (a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name);
  const coXs = toolbox.coOwned.filter(sq).sort(byOwner);
  const theirs = toolbox.seeOnly.filter(x => !(x.groups || []).length).filter(sq).sort(byOwner);   // the rest show under their group
  const parts = toolbox.parts.filter(sq).sort((a, b) => a.name.localeCompare(b.name));
  const groups = toolbox.groups;
  el.innerHTML = `<div class="shop tbx">
    <h1>Toolbox</h1>
    <div class="small" style="margin:-4px 0 10px">Your tools, shared by all your cars. Tools marked <b>Ordered</b> or <b>Have it</b> on a shopping list are added to the toolbox of whoever bought them.
      Add a tool to a project from here and it costs that project nothing; a tool bought <i>for</i> a project still counts in that project's spending.
      Share a tool (or your whole toolbox) with a friend and it shows up in their toolbox as yours, so they don't buy it again.
      Make a friend a <b>co-owner</b> of a tool you bought together: it's in both toolboxes and either of you can edit it.
      Put your crew in a <b>group</b> and share tools into it: everyone in it sees them in that group's toolbox.
      Parts you own together with someone (the ${ic('people')} button on a shopping list item) are listed under <b>Parts owned together</b>, with whose garage they're in.</div>
    <div class="shop-summary">
      <div class="stat"><b>${toolbox.tools.length}</b><span>tools</span></div>
      <div class="stat"><b>${fmtMoney(total)}</b><span>paid for them</span></div>
      <div class="stat"><b>${bought}</b><span>from shopping lists</span></div>
      ${toolbox.coOwned.length ? `<div class="stat"><b>${toolbox.coOwned.length}</b><span>co-owned with others</span></div>` : ''}
      ${toolbox.seeOnly.length ? `<div class="stat"><b>${toolbox.seeOnly.length}</b><span>shared with you</span></div>` : ''}
      ${toolbox.parts.length ? `<div class="stat"><b>${toolbox.parts.length}</b><span>parts owned together</span></div>` : ''}
    </div>
    <form class="tb-add" id="tbadd" autocomplete="off">
      <input name="name" placeholder="Tool (e.g. 3/8 in. torque wrench)" required>
      <input name="brand" placeholder="Brand">
      <input name="url" placeholder="Paste a link: fills in the rest">
      <input name="price" placeholder="Paid">
      <input name="acquired" type="date" title="When you got it">
      <button class="btn primary">Add</button>
    </form>
    <div class="filters"><input class="field" id="tbq" placeholder="Filter…" value="${esc(t.q || '')}" style="max-width:240px">
      <span class="spacer"></span><span class="small">${all.length ? `Whole toolbox shared with <b>${all.map(shareName).map(esc).join(', ')}</b>` : ''}</span><button class="btn sm" id="tbshare">Share toolbox…</button><button class="btn sm" id="tbgroups" title="Make a group for the people you share tools with">Groups…</button></div>
    <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th><th>Shared with</th><th></th></tr></thead><tbody id="tbbody"></tbody></table>
    ${xs.length ? '' : `<div class="empty">${toolbox.tools.length ? 'No tool matches.' : 'No tools yet. Add the ones you own above.'}</div>`}
    ${parts.length ? `<h3 class="tb-h">Parts owned together</h3>
      <div class="small" style="margin:-4px 0 6px">Parts bought for (or with) someone else: mark them with ${ic('people')} on a shopping list item. They're in each owner's toolbox, even if the car isn't shared.</div>
      <table class="stable"><thead><tr><th>Part</th><th>Owned by</th><th>Kept at</th><th>Paid</th><th>From</th><th></th></tr></thead><tbody id="tbparts"></tbody></table>` : ''}
    ${groups.map(g => { const gx = toolbox.groupTools(g.id).filter(sq); return `<h3 class="tb-h tb-gh">${ic('people')}${esc(g.name)} <span class="small faint">${g.members.map(youOr).map(esc).join(', ')}</span>
      <span class="spacer"></span><button class="btn sm" data-gshare="${esc(g.id)}">Share tools into it…</button></h3>
      ${gx.length ? `<table class="stable"><thead><tr><th>Tool</th><th>Whose</th><th>Brand</th><th>Notes</th><th>Paid</th><th>From</th></tr></thead><tbody data-gbody="${esc(g.id)}"></tbody></table>`
        : `<div class="small faint">${q ? 'No tool matches.' : 'Nothing shared into this group yet. Share your tools into it so the others can see what you have.'}</div>`}`; }).join('')}
    ${coXs.length ? `<h3 class="tb-h">Co-owned with others</h3>
      <div class="small" style="margin:-4px 0 6px">Kept in the other person's toolbox; you own it together, so either of you can change its details.</div>
      <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Co-owner</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th><th></th></tr></thead><tbody id="tbco"></tbody></table>` : ''}
    ${theirs.length ? `<h3 class="tb-h">Shared with you</h3>
      <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Bought by</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th></tr></thead><tbody id="tbshared"></tbody></table>` : ''}</div>`;
  $('#tbshare', el).onclick = () => shareTools(null);
  $('#tbgroups', el).onclick = () => manageGroups();
  $$('[data-gshare]', el).forEach(b => b.onclick = () => shareIntoGroup(b.dataset.gshare));
  const form = $('#tbadd', el);
  form.acquired.value = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  let extra = {};
  form.url.onchange = async () => {
    const url = form.url.value.trim();
    if (!isLink(url) || !car) return;
    const r = await lookupLink(url);
    if (r.error || r.blocked || r.note) { if (r.note || r.blocked) toast(r.note || 'That store blocks lookups: fill it in by hand'); return; }
    const f = linkFields(r, r.choices?.length === 1 ? r.choices[0] : null);
    if (!form.name.value) form.name.value = f.name || '';
    if (!form.price.value) form.price.value = f.price || '';
    extra = { pn: f.pn, img: f.img, source: f.source, notes: f.notes };
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const url = form.url.value.trim();
    toolbox.add({ name: form.name.value.trim(), brand: form.brand.value.trim(), price: form.price.value.trim(), acquired: form.acquired.value,
      url: url ? cleanUrl(url) : '', source: url ? sourceOf(url) : '', ...extra });
    t.q = '';
    renderToolbox(el, t);
    $('#tbadd [name=name]', el)?.focus();
  };
  $('#tbq', el).oninput = debounce((e) => { t.q = e.target.value; renderToolbox(el, t); $('#tbq', el).focus(); $('#tbq', el).setSelectionRange(99, 99); }, 250);
  const tb = $('#tbbody', el);
  for (const x of xs) {
    const pjs = usedIn(x.id);
    const tr = h(`<tr data-tool="${esc(x.id)}">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input data-k="name" value="${esc(x.name)}"></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}
        <div style="padding-left:${x.img ? 36 : 0}px"><input data-k="notes" value="${esc(x.notes || '')}" placeholder="notes (size, where it's kept…)" class="tb-notes"></div></td>
      <td><input data-k="brand" value="${esc(x.brand || '')}" style="width:100px"></td>
      <td><input data-k="acquired" type="date" value="${esc(x.acquired || '')}" style="width:120px"></td>
      <td><input data-k="price" value="${esc(x.price || '')}" style="width:76px"></td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td>
      <td class="small"><button class="btn sm" data-a="share" title="Choose who can see this tool, or co-owns it with you">${esc(shareLabel(x))}</button>${(x.coowners || []).length ? `<div>${keptSel([me.user, ...x.coowners])}</div>` : ''}</td>
      <td><button class="hbtn" data-a="del" title="Remove from the toolbox">✕</button></td></tr>`);
    $('[data-a=share]', tr).onclick = () => shareTools(x);
    const kt = $('[data-kept]', tr);
    if (kt) { kt.value = x.keptAt || ''; kt.onchange = () => toolbox.update(x.id, { keptAt: kt.value }); }
    $$('[data-k]', tr).forEach(inp => inp.onchange = () => toolbox.update(x.id, { [inp.dataset.k]: inp.value.trim() }));
    $('[data-a=del]', tr).onclick = () => { if (confirm(`Remove “${x.name}” from your toolbox?`)) { toolbox.remove(x.id); renderToolbox(el, t); } };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tb.append(tr);
  }
  const tc = $('#tbco', el);
  for (const x of coXs) {
    const pjs = usedIn(x.id);
    const others = (x.coowners || []).filter(u => u !== me.user);
    const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-co">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input data-k="name" value="${esc(x.name)}"></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}
        <div style="padding-left:${x.img ? 36 : 0}px"><input data-k="notes" value="${esc(x.notes || '')}" placeholder="notes (size, where it's kept…)" class="tb-notes"></div></td>
      <td><input data-k="brand" value="${esc(x.brand || '')}" style="width:100px"></td>
      <td><span class="owner-tag">${esc(x.owner)}</span>${others.length ? `<div class="small faint">+ ${others.map(esc).join(', ')}</div>` : ''}${x.updatedBy ? `<div class="small faint">edited by ${esc(youOr(x.updatedBy))}</div>` : ''}<div>${keptSel([x.owner, ...x.coowners])}</div></td>
      <td><input data-k="acquired" type="date" value="${esc(x.acquired || '')}" style="width:120px"></td>
      <td><input data-k="price" value="${esc(x.price || '')}" style="width:76px"></td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td>
      <td><button class="btn sm" data-a="leave" title="Stop co-owning it (it stays in ${esc(x.owner)}'s toolbox)">Leave</button></td></tr>`);
    $$('[data-k]', tr).forEach(inp => inp.onchange = () => toolbox.coUpdate(x.owner, x.id, { [inp.dataset.k]: inp.value.trim() }));
    const kt = $('[data-kept]', tr);
    kt.value = x.keptAt || '';
    kt.onchange = () => toolbox.coUpdate(x.owner, x.id, { keptAt: kt.value });
    $('[data-a=leave]', tr).onclick = () => { if (confirm(`Stop co-owning “${x.name}”? It stays in ${x.owner}'s toolbox.`)) toolbox.coUpdate(x.owner, x.id, null, true); };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tc.append(tr);
  }
  const tp = $('#tbparts', el);
  for (const x of parts) {
    const people = x.owner ? [x.owner, ...(x.coowners || [])] : [me.user, ...(x.coowners || [])];
    const tr = h(`<tr data-tool="${esc(x.id)}">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}${x.notes ? `<div class="small" style="padding-left:${x.img ? 42 : 6}px">${esc(x.notes)}</div>` : ''}</td>
      <td>${people.map(u => `<span class="owner-tag">${esc(youOr(u))}</span>`).join(' ')}${x.owner ? `<div class="small faint">bought by ${esc(x.owner)}</div>` : '<div class="small faint">bought by you</div>'}</td>
      <td>${keptSel(people)}</td>
      <td class="small">${esc(x.price || '')}</td>
      ${fromCell(x)}
      <td>${x.owner ? `<button class="btn sm" data-a="leave" title="Stop co-owning it (it stays in ${esc(x.owner)}'s toolbox)">Leave</button>` : '<button class="hbtn" data-a="del" title="Remove from your toolbox (and theirs)">✕</button>'}</td></tr>`);
    const kt = $('[data-kept]', tr);
    kt.value = x.keptAt || '';
    kt.onchange = () => (x.owner ? toolbox.coUpdate(x.owner, x.id, { keptAt: kt.value }) : toolbox.update(x.id, { keptAt: kt.value }));
    const lv = $('[data-a=leave]', tr);
    if (lv) lv.onclick = () => { if (confirm(`Stop co-owning “${x.name}”? It stays in ${x.owner}'s toolbox.`)) toolbox.coUpdate(x.owner, x.id, null, true); };
    const dl = $('[data-a=del]', tr);
    if (dl) dl.onclick = () => { if (confirm(`Remove “${x.name}” from your toolbox? It goes from the co-owners' toolboxes too.`)) { toolbox.remove(x.id); renderToolbox(el, t); } };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tp.append(tr);
  }
  for (const g of groups) {
    const gb = $(`[data-gbody="${g.id}"]`, el);
    if (!gb) continue;
    for (const x of toolbox.groupTools(g.id).filter(sq).sort((a, b) => (a.owner || '').localeCompare(b.owner || '') || a.name.localeCompare(b.name))) {
      const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-theirs">
        <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}</td>
        <td><span class="owner-tag">${esc(x.owner ? x.owner : 'You')}</span>${x.keptAt ? `<div class="small faint">${esc(keptLabel(x.keptAt))}</div>` : ''}</td>
        <td class="small">${esc(x.brand || '')}</td>
        <td class="small">${esc(x.notes || '')}</td>
        <td class="small">${esc(x.price || '')}</td>
        ${fromCell(x)}</tr>`);
      $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
      gb.append(tr);
    }
  }
  const ts = $('#tbshared', el);
  for (const x of theirs) {
    const pjs = usedIn(x.id);
    const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-theirs">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}${x.notes ? `<div class="small" style="padding-left:${x.img ? 42 : 6}px">${esc(x.notes)}</div>` : ''}</td>
      <td class="small">${esc(x.brand || '')}</td>
      <td><span class="owner-tag">${esc(x.owner)}</span>${x.from?.carName ? `<div class="small faint">for ${esc(x.from.projectTitle || x.from.carName)}</div>` : ''}</td>
      <td class="small">${esc(fmtDate(x.acquired) || '')}</td>
      <td class="small">${esc(x.price || '')}</td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td></tr>`);
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    ts.append(tr);
  }
}
/** choose who can see one of your tools (x) or your whole toolbox (x = null); for one tool, also who co-owns it */
async function shareTools(x) {
  const users = (await api('/api/users').catch(() => [])).filter(u => u.user !== me.user);
  openModal(x ? `Share “${x.name}”` : 'Share your toolbox', `<div class="small" style="margin-bottom:6px">${x
    ? `<b>Can see</b>: it shows up in their toolbox as yours, so they can put it on their projects instead of buying one.<br>
       <b>Co-owner</b>: you own it together (bought it together, or it's shared gear). It's in their toolbox as theirs too, and either of you can edit its details.`
    : 'Tick who can see every tool in your toolbox, including ones you add later. To share just a few, or to make someone a co-owner, use the Share button on each tool.'}</div><div class="mlist" id="tsh"></div>`, true);
  const box = $('#tsh');
  if (!users.length) { box.innerHTML = '<div class="empty">No other accounts yet. An admin can add them under your name › Manage accounts.</div>'; return; }
  const groupRows = () => {
    const all = toolbox.data.shareAll || [];
    const tl = x && toolbox.tool(x.id);
    for (const g of toolbox.groups) {
      const key = 'group:' + g.id, whole = all.includes(key);
      const on = x ? whole || (tl?.shares || []).includes(key) : whole;
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''} ${x && whole ? 'disabled' : ''}><span style="flex:1">${ic('people')}${esc(g.name)}<small>${x && whole ? 'your whole toolbox is shared into it' : `group: ${g.members.filter(u => u !== me.user).map(esc).join(', ') || 'just you'}`}</small></span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x ? tl?.shares || [] : all);
        if (e.target.checked) cur.add(key); else cur.delete(key);
        if (x) toolbox.update(x.id, { shares: [...cur] }); else toolbox.setShareAll([...cur]);
        draw();
        refresh();
      };
      box.append(r);
    }
  };
  const refresh = () => {
    const open = state.tabs.find(z => z.id === state.active);
    if (open?.type === 'toolbox') renderDoc(open);   // even if a toolbox field still has focus
  };
  const draw = () => {
    box.innerHTML = '';
    groupRows();
    const all = toolbox.data.shareAll || [];
    const tl = x && toolbox.tool(x.id);
    if (x) {
      for (const u of users) {
        const whole = all.includes(u.user), co = (tl?.coowners || []).includes(u.user), see = whole || (tl?.shares || []).includes(u.user);
        const r = h(`<div class="mi row" style="flex-wrap:nowrap;gap:8px"><span style="flex:1">${esc(u.user)}${whole ? '<small>sees your whole toolbox</small>' : ''}</span>
          <select class="field" style="width:auto">${whole ? '' : '<option value="">—</option>'}<option value="see">Can see</option><option value="co">Co-owner</option></select></div>`);
        const sel = $('select', r);
        sel.value = co ? 'co' : see ? 'see' : '';
        sel.onchange = () => {
          const shares = new Set(tl?.shares || []), coowners = new Set(tl?.coowners || []);
          shares.delete(u.user); coowners.delete(u.user);
          if (sel.value === 'see') shares.add(u.user);
          if (sel.value === 'co') coowners.add(u.user);
          toolbox.update(x.id, { shares: [...shares], coowners: [...coowners] });
          draw();
          refresh();
        };
        box.append(r);
      }
      return;
    }
    for (const u of users) {
      const whole = all.includes(u.user);
      const on = x ? whole || (tl?.shares || []).includes(u.user) : whole;
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''} ${x && whole ? 'disabled' : ''}><span style="flex:1">${esc(u.user)}${x && whole ? '<small>sees your whole toolbox</small>' : ''}</span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x ? tl?.shares || [] : all);
        if (e.target.checked) cur.add(u.user); else cur.delete(u.user);
        if (x) toolbox.update(x.id, { shares: [...cur] }); else toolbox.setShareAll([...cur]);
        draw();
        refresh();
      };
      box.append(r);
    }
  };
  draw();
}

/** your groups: make one, change who's in it, rename, leave, delete */
async function manageGroups() {
  const users = (await api('/api/users').catch(() => [])).map(u => u.user);
  openModal('Groups', `<div class="small" style="margin-bottom:8px">A group is the people you share tools with (the crew that borrows each other's stuff).
    Share tools into a group (Share… on a tool, Share toolbox…, or Share tools into it on the group) and everyone in it sees them in the group's toolbox.
    Anyone in a group can add people; only whoever made it can take people out or delete it.</div>
    <div id="grl"></div>
    <h4 style="margin:12px 0 4px">New group</h4>
    <form id="grnew" autocomplete="off"><input class="field" name="name" placeholder="Group name (e.g. The garage guys)" required maxlength="60" style="width:100%">
      <div class="mlist" id="grnm" style="margin:6px 0"></div><button class="btn primary">Create group</button></form>`, true);
  const people = users.filter(u => u !== me.user);
  const nm = $('#grnm');
  nm.innerHTML = people.length ? people.map(u => `<label class="mi row" style="gap:8px"><input type="checkbox" value="${esc(u)}"><span>${esc(u)}</span></label>`).join('') : '<div class="empty">No other accounts yet.</div>';
  const run = async (fn) => {
    try { await fn(); } catch (e) { toast(e.message); }
    draw();
    const open = state.tabs.find(z => z.id === state.active);
    if (open?.type === 'toolbox') renderDoc(open);   // even if a toolbox field still has focus
  };
  $('#grnew').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    run(async () => { const g = await toolbox.groupSave(null, { name: f.name.value.trim(), members: $$('input:checked', nm).map(c => c.value) }); toast(`Made “${g.name}”`); f.reset(); });
  };
  const draw = () => {
    const box = $('#grl');
    if (!box) return;
    box.innerHTML = toolbox.groups.length ? '' : '<div class="empty">You aren\'t in any group yet.</div>';
    for (const g of toolbox.groups) {
      const boss = g.owner === me.user || me.admin;
      const r = h(`<div class="grp-box"><div class="row" style="gap:6px"><input class="field" value="${esc(g.name)}" maxlength="60" style="flex:1"><span class="small faint">made by ${esc(youOr(g.owner))}</span>
        <button class="btn sm" data-a="leave">Leave</button>${boss ? '<button class="btn sm" data-a="del">Delete</button>' : ''}</div>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:4px">${users.map(u => `<label class="small row" style="gap:4px"><input type="checkbox" value="${esc(u)}" ${g.members.includes(u) ? 'checked' : ''} ${u === g.owner || (!boss && g.members.includes(u)) ? 'disabled' : ''}>${esc(youOr(u))}</label>`).join('')}</div></div>`);
      $('input.field', r).onchange = (e) => run(() => toolbox.groupSave(g.id, { name: e.target.value.trim() }));
      $$('input[type=checkbox]', r).forEach(c => c.onchange = () => run(() => toolbox.groupSave(g.id, { members: $$('input[type=checkbox]:checked', r).map(x => x.value) })));
      $('[data-a=leave]', r).onclick = () => { if (confirm(`Leave “${g.name}”? Your tools shared into it stop showing there.`)) run(() => toolbox.groupSave(g.id, { leave: true })); };
      const del = $('[data-a=del]', r);
      if (del) del.onclick = () => { if (confirm(`Delete the group “${g.name}”? Nobody's tools are deleted; they just stop being shared through it.`)) run(() => toolbox.groupDelete(g.id)); };
      box.append(r);
    }
  };
  draw();
}
/** pick which of your tools go into a group's toolbox (or all of them, including later ones) */
function shareIntoGroup(gid) {
  const g = toolbox.group(gid);
  if (!g) return;
  const key = 'group:' + gid;
  openModal(`Share tools into “${g.name}”`, `<div class="small" style="margin-bottom:6px">Everyone in the group (${g.members.filter(u => u !== me.user).map(esc).join(', ') || 'just you so far'}) sees the tools you tick here.</div>
    <label class="mi row" style="gap:8px"><input type="checkbox" id="gsall"><b>All my tools</b><span class="small faint">including ones I add later</span></label><div class="mlist" id="gsl"></div>`, true);
  const refresh = () => { const open = state.tabs.find(z => z.id === state.active); if (open?.type === 'toolbox') renderDoc(open); };
  const draw = () => {
    const whole = (toolbox.data.shareAll || []).includes(key);
    $('#gsall').checked = whole;
    const box = $('#gsl');
    box.innerHTML = toolbox.tools.length ? '' : '<div class="empty">No tools in your toolbox yet.</div>';
    for (const x of [...toolbox.tools].sort((a, b) => a.name.localeCompare(b.name))) {
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${whole || (x.shares || []).includes(key) ? 'checked' : ''} ${whole ? 'disabled' : ''}><span style="flex:1">${esc(x.name || '(unnamed)')}${x.brand ? `<small>${esc(x.brand)}</small>` : ''}</span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x.shares || []);
        if (e.target.checked) cur.add(key); else cur.delete(key);
        toolbox.update(x.id, { shares: [...cur] });
        refresh();
      };
      box.append(r);
    }
  };
  $('#gsall').onchange = (e) => {
    const cur = new Set(toolbox.data.shareAll || []);
    if (e.target.checked) cur.add(key); else cur.delete(key);
    toolbox.setShareAll([...cur]);
    draw();
    refresh();
  };
  draw();
}

// ================================================================ viewport UI
function bindViewportUI() {
  $$('#presets button').forEach(b => b.onclick = () => {
    viewer.preset(b.dataset.preset);
    $$('#presets button').forEach(x => x.classList.toggle('on', x === b));
    if (b.dataset.preset === 'engine') goView('engine');
    if (state.left === 'outliner') renderLeft();
    renderStickies();
  });
  $('#btn-xray').onclick = toggleX;
  $('#btn-explode').onclick = toggleE;
  $('#btn-isolate').onclick = toggleI;
  $('#ov-stickies').onclick = () => setOverlay('stickies', !state.ov.stickies);
  $('#ov-pins').onclick = () => setOverlay('pins', !state.ov.pins);
  $('#ov-grid').onclick = () => setOverlay('grid', !state.ov.grid);
  ['stickies', 'pins', 'grid'].forEach(k => $('#ov-' + k).classList.toggle('on', !!state.ov[k]));
  $('#nav-home').onclick = () => goView('iso');
  $('#nav-sel').onclick = () => state.part ? viewer.focusPart(state.part) : toast('Select a part first');
  $('#nav-engine').onclick = () => goView('engine');
  $('#sb-hint').innerHTML = `<span><i class="mouse l"></i>Select</span><span><i class="mouse l"></i>drag Orbit</span><span><i class="mouse r"></i>drag Pan</span><span><i class="mouse m"></i>Zoom</span>`;
  buildGizmo();
}
function goView(v) { showTab('garage'); viewer.view(v); }
function clearPresetHL() { $$('#presets button').forEach(b => b.classList.remove('on')); }
function setOverlay(k, on) {
  state.ov[k] = on;
  store.set('overlays', state.ov);
  $('#ov-' + k).classList.toggle('on', on);
  if (k === 'grid') viewer.setFloor(on);
  renderStickies();
  renderPins();
}
const toggleX = () => { const on = !viewer.xray; viewer.setXray(on); $('#btn-xray').classList.toggle('on', on); };
const toggleE = () => { const on = viewer.explodeTarget === 0; viewer.setExplode(on); $('#btn-explode').classList.toggle('on', on); };
const toggleI = () => {
  if (!state.part) return toast('Select a part first');
  const on = !viewer.isolated; viewer.setIsolate(on); $('#btn-isolate').classList.toggle('on', on);
};

function onViewportHover(id, e, point) {
  const tip = $('#hovertip');
  if (!id) { tip.classList.add('hidden'); updateStatus(); return; }
  const r = $('#view-garage').getBoundingClientRect();
  tip.innerHTML = `${esc(pname(id))}<small>${esc(LAYER_BY_ID[PART_BY_ID[id].layer].name)}</small>`;
  tip.style.left = (e.clientX - r.left) + 'px';
  tip.style.top = (e.clientY - r.top) + 'px';
  tip.classList.remove('hidden');
  if (point) {
    const inch = (v) => (v * 39.37).toFixed(1).padStart(6, ' ');
    // Blender-style axes: X forward, Y driver side, Z up (inches from front-axle-centerline origin)
    $('#sb-mid').innerHTML = `<b>${esc(pname(id))}</b>   X ${inch(point.x)}″  Y ${inch(-point.z)}″  Z ${inch(point.y)}″`;
  }
}
function updateStatus() {
  if (!car) return;
  if (!viewer.hovered) $('#sb-mid').innerHTML = state.part ? `<b>${esc(pname(state.part))}</b> selected · ${linkedSummary(state.part)}` : '';
  const pages = manual.keys.map(k => MANUAL_SHORT[k] || k).join(', ') || 'no manuals';
  $('#sb-right').textContent = `${car.name}  |  Parts ${carParts().length}  |  Notes ${ws?.notes.length ?? 0}  |  History ${ws?.history.length ?? 0}  |  Manuals: ${pages}  |  ${garage.cars.length} car${garage.cars.length > 1 ? 's' : ''} in garage`;
}
function linkedSummary(pid) {
  const k = linkedCounts(pid);
  return [k.n && `${k.n} note${k.n > 1 ? 's' : ''}`, k.c && `${k.c} checklist${k.c > 1 ? 's' : ''}`, k.s && `${k.s} to buy`].filter(Boolean).join(' · ') || 'nothing linked';
}
function updateVpInfo() {
  if (!car) return;
  $('#vp-info').innerHTML = `${esc(viewer.viewName)}${car.role !== 'owner' ? ` · <span style="color:var(--c-ra)">shared by ${esc(car.owner)}${car.role === 'view' ? ', view only' : ''}</span>` : ''}<br>(${esc(car.nickname || car.model)}) | ${state.part ? `<span class="sel">${esc(pname(state.part))}</span>` : 'nothing selected'}`;
}

// navigation gizmo (Blender style: X red, Y green, Z blue; click an axis to look down it)
const GZ = { X: '#e5494d', Y: '#8bc34a', Z: '#4a8fe7' };
const GZ_VIEW = { X: 'front', '-X': 'rear', Y: 'left', '-Y': 'right', Z: 'top', '-Z': 'under' };
function buildGizmo() {
  const g = $('#gizmo');
  g.innerHTML = `<circle class="bg" r="46"/><g id="gz"></g>`;
  g.addEventListener('click', e => { const a = e.target.closest('[data-ax]'); if (a) goView(GZ_VIEW[a.dataset.ax]); });
}
function drawGizmo() {
  const ax = viewer.gizmoAxes();
  const items = [];
  for (const [k, [x, y, z]] of Object.entries(ax)) {
    items.push({ k, x: x * 34, y: y * 34, z, pos: true });
    items.push({ k: '-' + k, x: -x * 34, y: -y * 34, z: -z, pos: false, base: k });
  }
  items.sort((a, b) => a.z - b.z);
  let s = '';
  for (const it of items.filter(i => i.pos)) s += `<line x1="0" y1="0" x2="${it.x.toFixed(1)}" y2="${it.y.toFixed(1)}" stroke="${GZ[it.k]}" stroke-width="2.2" opacity="${it.z < 0 ? .55 : 1}"/>`;
  for (const it of items) {
    const col = GZ[it.pos ? it.k : it.base];
    s += it.pos
      ? `<g class="ax" data-ax="${it.k}"><title>${GZ_VIEW[it.k]}</title><circle cx="${it.x.toFixed(1)}" cy="${it.y.toFixed(1)}" r="8" fill="${col}"/><text x="${it.x.toFixed(1)}" y="${it.y.toFixed(1)}">${it.k}</text></g>`
      : `<g class="ax" data-ax="${it.k}"><title>${GZ_VIEW[it.k]}</title><circle cx="${it.x.toFixed(1)}" cy="${it.y.toFixed(1)}" r="7" fill="${col}" fill-opacity=".28" stroke="${col}" stroke-width="1.2"/></g>`;
  }
  $('#gz').innerHTML = s;
}

// per-frame overlay updates (gizmo, post-it leader lines, pins)
let frameN = 0;
function onFrame() {
  if (!viewer || !car || state.active !== 'garage') return;
  if ((frameN++ & 1) === 0) drawGizmo();
  drawLeaders();
  movePins();
}

// ================================================================ post-its
function stripMd(s) { return (s || '').replace(/\[\[(?:part|page):[^|\]]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a).replace(/[#*_`>]/g, '').replace(/^\s*[-+]\s+\[( |x)\]\s*/gm, '• ').replace(/\n{2,}/g, '\n').trim(); }

function renderStickies() {
  const box = $('#stickies');
  box.innerHTML = '';
  $('#leaders').innerHTML = '';
  if (!state.ov.stickies || !state.part || !ws) return;
  const pid = state.part;
  const notes = ws.notesForPart(pid);
  const cks = ws.checklists.filter(c => c.part === pid);
  const shop = ws.shopping.filter(s => s.part === pid && s.status !== 'have');
  const cards = [];
  notes.forEach(n => cards.push(() => {
    const body = stripMd(n.body.replace(/^#\s.*\n?/, ''));
    const el = h(`<div class="sticky note"><span class="pin"></span><span class="kind">note</span><h4>${esc(n.title)}</h4><p>${esc(body.slice(0, 260))}</p><div class="foot"><span>${timeAgo(n.updated)}</span><span>open ›</span></div></div>`);
    el.onclick = () => openNote(n.id);
    return el;
  }));
  cks.forEach(c => cards.push(() => {
    if (isDiag(c)) {
      const S = suspects(c).filter(s => s.st !== 'ruled-out').sort((a, b) => (b.st === 'found') - (a.st === 'found') || (b.st === 'likely') - (a.st === 'likely'));
      const el = h(`<div class="sticky check"><span class="pin"></span><span class="kind">troubleshooting</span><h4>${esc(c.title)}</h4><ul>${S.slice(0, 5).map(s => `<li class="${s.st === 'found' ? 'found' : ''}"><span>${s.st === 'found' ? '✓ ' : s.st === 'likely' ? '→ ' : '? '}${esc(s.n.text.slice(0, 70))}</span></li>`).join('')}</ul><div class="foot"><span>${esc(ckSum(c).text.slice(0, 40))}</span><span>open ›</span></div></div>`);
      el.onclick = () => openChecklist(c.id);
      return el;
    }
    const done = c.items.filter(i => i.done).length;
    const el = h(`<div class="sticky check"><span class="pin"></span><span class="kind">checklist</span><h4>${esc(c.title)}</h4><ul></ul><div class="foot"><span>${done}/${c.items.length} done</span><span>open ›</span></div></div>`);
    const ul = $('ul', el);
    const open = c.items.filter(i => !i.done);
    [...open.slice(0, 5), ...(open.length < 3 ? c.items.filter(i => i.done).slice(0, 2) : [])].forEach(it => {
      const li = h(`<li class="${it.done ? 'done' : ''}"><input type="checkbox" ${it.done ? 'checked' : ''}><span>${esc(it.text.replace(/^(Removal|Installation): /, '').slice(0, 70))}</span></li>`);
      $('input', li).onclick = (e) => { e.stopPropagation(); it.done = e.target.checked; ws.updateChecklist(c.id, {}); };
      ul.append(li);
    });
    el.onclick = (e) => { if (!e.target.closest('input')) openChecklist(c.id); };
    return el;
  }));
  if (shop.length) cards.push(() => {
    const total = shop.reduce((a, s) => a + money(s.price) * (s.qty || 1), 0);
    const el = h(`<div class="sticky shop"><span class="pin"></span><span class="kind">shopping</span><h4>To buy</h4><ul>${shop.slice(0, 6).map(s => `<li><span>${s.status === 'ordered' ? ic('box') : ''}${esc(s.name.slice(0, 46))}</span><span class="pr">${esc(s.price || '')}</span></li>`).join('')}</ul><div class="foot"><span>${shop.length} item${shop.length > 1 ? 's' : ''}${total ? ' · ' + fmtMoney(total) : ''}</span><span>list ›</span></div></div>`);
    el.onclick = () => openShopping();
    return el;
  });
  // service history for this part: jobs done (by me, shops, previous owners) and projects in progress
  const hist = ws.historySorted().filter(e => e.parts?.includes(pid));
  const dueHere = schedList().filter(r => r.x.part === pid && (r.s.st === 'overdue' || r.s.st === 'soon'));
  const histCard = hist.length || dueHere.length ? () => {
    const last = hist.find(e => e.status === 'done');
    const el = h(`<div class="sticky hist"><span class="pin"></span><span class="kind">service history</span><h4>Work done</h4>
      <ul>${dueHere.map(({ x, s }) => `<li><span><b class="mt-due">${esc(SCHED_ST[s.st])}</b> ${esc(x.title)}<br><small>${esc(dueText(s))}</small></span></li>`).join('')}${hist.slice(0, 5).map(e => `<li><span><b>${esc(e.date ? fmtDate(e.date) : 'undated')}</b> ${esc(e.title.slice(0, 48))}${e.status !== 'done' ? ` <i>(${esc(STATUS[e.status].toLowerCase())})</i>` : ''}<br><small>${e.mileage ? esc(fmtMiles(e.mileage)) + ' · ' : ''}${esc(BY[e.by] || e.by)}${e.who ? ' · ' + esc(e.who.slice(0, 30)) : ''}</small></span></li>`).join('')}</ul>
      <div class="foot"><span>${hist.length} job${hist.length === 1 ? '' : 's'}${last ? ' · last ' + esc(fmtDate(last.date)) : ''}</span><span>history ›</span></div></div>`);
    el.onclick = () => hist.length ? openHistory({ focus: hist[0].id }) : openMaint();
    return el;
  } : null;
  // shopping + history always show; notes / checklists fill the remaining slots
  const fixed = [cards.length && shop.length ? cards.pop() : null, histCard].filter(Boolean);
  const max = Math.max(1, 5 - fixed.length);
  const shown = [...cards.slice(0, max), ...fixed];
  shown.forEach((mk, i) => { const el = mk(); el.style.setProperty('--rot', ['-1.6deg', '1.2deg', '-0.6deg', '1.8deg', '-1deg'][i % 5]); box.append(el); });
  if (cards.length > max) { const m = h(`<div class="sticky more">+ ${cards.length - max} more in Properties › Notes & lists</div>`); m.onclick = () => setProp('part', true); box.append(m); }
  const add = h(`<div class="sticky add">+ note for ${esc(pname(pid))}</div>`);
  add.onclick = () => openNote(ws.addNote({ title: pname(pid) + ' – notes', parts: [pid], tags: [PART_BY_ID[pid].layer] }).id, true);
  box.append(add);
}
function drawLeaders() {
  const svg = $('#leaders');
  const stickies = $$('#stickies .sticky:not(.add):not(.more)');
  if (!stickies.length || !state.part) { if (svg.childElementCount) svg.innerHTML = ''; return; }
  const p = viewer.partScreenPos(state.part, true);
  if (!p) { svg.innerHTML = ''; return; }
  const host = $('#view-garage').getBoundingClientRect();
  const px = p[0], py = p[1] + 28;
  let s = '';
  for (const st of stickies.slice(0, 6)) {
    const r = st.getBoundingClientRect();
    const sx = r.left - host.left, sy = r.top - host.top + 18;
    const mx = (sx + px) / 2;
    s += `<path class="${st.classList.contains('shop') ? 's' : st.classList.contains('hist') ? 'h' : ''}" d="M${sx.toFixed(0)},${sy.toFixed(0)} C${mx.toFixed(0)},${sy.toFixed(0)} ${mx.toFixed(0)},${py.toFixed(0)} ${px.toFixed(0)},${py.toFixed(0)}"/>`;
  }
  s += `<circle cx="${px.toFixed(0)}" cy="${py.toFixed(0)}" r="4"/>`;
  svg.innerHTML = s;
}

// pins: small markers on every part that has notes / lists
function renderPins() {
  const box = $('#pins');
  box.innerHTML = '';
  if (!state.ov.pins || !ws) return;
  for (const p of carParts()) {
    const b = miniBadges(p.id);
    if (!b) continue;
    const el = h(`<div class="pinmark" data-id="${p.id}" title="${esc(pname(p.id))}">${b}</div>`);
    el.onclick = () => selectPart(p.id);
    box.append(el);
  }
}
function movePins() {
  if (!state.ov.pins) return;
  for (const el of $$('#pins .pinmark')) {
    const p = viewer.partScreenPos(el.dataset.id);
    el.style.display = p ? '' : 'none';
    if (p) { el.style.left = p[0] + 'px'; el.style.top = p[1] + 'px'; }
  }
}

// ================================================================ selection + properties
function selectPart(id, { focus = false, fromViewer = false } = {}) {
  state.part = id;
  if (!fromViewer && viewer.selected !== id) {
    if (id) {
      const layer = PART_BY_ID[id].layer;
      if (!viewer.layerOn[layer]) viewer.setLayer(layer, true);
      if (!OUTER_LAYERS.includes(layer) && viewer.layerOn.body && !viewer.xray) toggleX();
    }
    viewer.selected = id;
    viewer._paint();
  }
  if (id && fromViewer) {
    const layer = PART_BY_ID[id].layer;
    if (!OUTER_LAYERS.includes(layer) && viewer.layerOn.body && !viewer.xray) toggleX();
    viewer._paint();
  }
  if (!id && viewer.isolated) { viewer.setIsolate(false); $('#btn-isolate').classList.remove('on'); }
  // on a phone, picking a part in the Browse list shows it on the car
  if (id && !focus && !fromViewer && isPhone() && document.body.dataset.pane === 'left') focus = true;
  if (focus && id) { showTab('garage'); viewer.focusPart(id); }
  $('#mnav-r').textContent = id ? pname(id) : 'Details';
  $('#mnav [data-pane=right]').classList.toggle('sel', !!id);
  if (state.left === 'outliner') {
    if (id) state.olOpen.add(PART_BY_ID[id].layer);
    renderLeft();
    $('#ol .ol-row.sel')?.scrollIntoView({ block: 'nearest' });
  }
  if (id && document.body.classList.contains('right-off') === false) setProp('part');
  else if (state.prop === 'part') renderProps();
  updateVpInfo();
  updateStatus();
  renderStickies();
}

function setProp(tab, reveal = false) {
  state.prop = tab;
  $$('#proptabs button').forEach(b => b.classList.toggle('on', b.dataset.p === tab));
  if (reveal && document.body.classList.contains('right-off')) togglePanel('right');
  if (reveal && isPhone()) setPane('right');
  renderProps();
}
function renderProps() {
  const el = $('#props');
  el.innerHTML = '';
  const sc = h(`<div class="props-scroll"></div>`);
  el.append(sc);
  ({ part: propsPart, car: propsCar, paint: propsPaint })[state.prop](sc);
}
/** collapsible Blender-style sub-panel; remembers open/closed */
function panel(parent, key, title, badge = '') {
  const openState = store.get('pp', {});
  const d = h(`<details class="pp" ${openState[key] === false ? '' : 'open'}><summary>${esc(title)}${badge !== '' ? `<span class="badge" data-badge>${badge}</span>` : ''}</summary><div class="pp-b"></div></details>`);
  d.addEventListener('toggle', () => { const s = store.get('pp', {}); s[key] = d.open; store.set('pp', s); });
  parent.append(d);
  return $('.pp-b', d);
}

function propsPart(sc) {
  const id = state.part;
  if (!id) {
    sc.innerHTML = `<div class="insp-empty"><h3>No part selected</h3>
      <p>Click something on the car, or pick it in the Outliner. You'll get the matching manual sections, labor times, OEM numbers, parts lookups and anything you've linked to it.</p>
      <p>To reach hidden parts use <b>Body off</b>, <b>X-ray</b> <span class="kbd">X</span>, or the eye icons in the Outliner.</p>
      <div class="grp-h" style="padding-left:0">Quick jobs</div>
      <div class="mlist">${['oil-system', 'front-calipers', 'spark-plugs', 'water-pump', 'optispark', 'fuel-pump', 'transmission', 'alternator'].map(p => `<span class="chip" data-p="${p}">${esc(pname(p))}</span>`).join('')}</div></div>`;
    $$('.chip[data-p]', sc).forEach(c => c.onclick = () => selectPart(c.dataset.p, { focus: true }));
    return;
  }
  const p = PART_BY_ID[id];
  const L = LAYER_BY_ID[p.layer];
  const head = h(`<div class="pp-title">
      <h2><span class="dot" style="background:${L.color}"></span>${esc(pname(id))}<span class="spacer"></span><button class="hbtn" id="insp-x" title="Deselect (Esc)">✕</button></h2>
      <div class="small">${esc(L.name)}</div>
      <div class="btnrow"><button class="btn" id="i-focus">Zoom to</button><button class="btn" id="i-iso">${viewer.isolated ? 'Un-isolate' : 'Isolate'}</button><button class="btn" id="i-note">+ Note</button><button class="btn" id="i-ck">+ Checklist</button></div>
    </div>`);
  sc.append(head);
  $('#insp-x', head).onclick = () => viewer.select(null);
  $('#i-focus', head).onclick = () => { showTab('garage'); viewer.focusPart(id); };
  $('#i-iso', head).onclick = () => { showTab('garage'); toggleI(); renderProps(); };
  $('#i-note', head).onclick = () => openNote(ws.addNote({ title: pname(id) + ' – notes', parts: [id], tags: [p.layer] }).id, true);
  $('#i-ck', head).onclick = () => openChecklist(ws.addChecklist({ title: pname(id) + ' job', part: id }).id);

  if ((viewer.meshesByPart[id] || []).some(m => m.userData.paint === 'body')) panelColor(sc, id);

  const box = panel(sc, 'manual', 'Service manual', '…');
  box.classList.add('mlist');
  const histBox = panel(sc, 'hist', 'Service history', ws.historyForPart(id).length);
  histBox.id = 'i-hist';
  partHistory(histBox, id);
  const phBox = panel(sc, 'photos', 'Photos', ws.photosFor({ part: id }).length);
  phBox.append(photoStrip({ part: id }, { onChange: () => { phBox.closest('details').querySelector('[data-badge]').textContent = ws.photosFor({ part: id }).length; } }));
  const linksBox = panel(sc, 'links', 'Notes & lists', '');
  linksBox.id = 'i-links';
  const laborBox = panel(sc, 'labor', 'Labor times & OEM parts', '…');
  laborBox.innerHTML = '<span class="spinner"></span>';
  const shopBox = panel(sc, 'shop', 'Parts & tools');

  if (!manual.keys.length) {
    box.innerHTML = `<div class="empty">No manuals linked to this car yet. <a href="#" id="go-car">Car settings › Manuals</a></div>`;
    $('#go-car', box).onclick = (e) => { e.preventDefault(); setProp('car'); };
    box.closest('details').querySelector('[data-badge]').textContent = 0;
    laborBox.innerHTML = '<div class="empty">Needs a manual.</div>';
  } else {
    const matches = manual.matchPart(p);
    const repair = matches.filter(m => !/^(Parts and Labor|Labor Times)$/.test(m.root));
    const labor = matches.filter(m => /^(Parts and Labor|Labor Times)$/.test(m.root));
    box.closest('details').querySelector('[data-badge]').textContent = repair.length;
    if (!repair.length) box.innerHTML = `<div class="empty">No direct section match. Try full-text search.</div>`;
    const groups = {};
    repair.forEach(r => (groups[r.m] ||= []).push(r));
    for (const m of manual.keys) {
      if (!groups[m]) continue;
      box.append(h(`<div class="grp-h" style="padding-left:2px">${mBadge(m)} ${esc(MANUAL_LABEL[m] || m)}</div>`));
      const list = groups[m].slice(0, 14);
      list.forEach(r => box.append(matchItem(r)));
      if (groups[m].length > list.length) {
        const more = h(`<div class="mi small">+ ${groups[m].length - list.length} more…</div>`);
        more.onclick = () => { groups[m].slice(list.length).forEach(r => more.before(matchItem(r))); more.remove(); };
        box.append(more);
      }
    }
    const fts = h(`<div class="row" style="margin-top:6px"><button class="btn sm">Full-text search “${esc(p.terms[0] || p.kw[0] || p.name)}”</button></div>`);
    $('button', fts).onclick = () => { if (document.body.classList.contains('left-off')) togglePanel('left'); setLeft('search'); const q = $('#leftpanel .lp-q'); q.value = (p.terms[0] || p.kw[0] || p.name); q.dispatchEvent(new Event('input')); };
    box.append(fts);
    renderLabor(p, labor, laborBox);
  }
  renderShop(p, shopBox);
  renderLinks();
}

const PAINT_SWATCHES = ['#f2f1ec', '#d9d6cc', '#b9bcc0', '#6b6f74', '#2a2c30', '#121315', '#6d1a2a', '#a3161f', '#1d2c4d', '#4a6f9c', '#8aa9c9', '#1f3a2c', '#5c6b3f', '#c9b48a', '#8a6a3f', '#4a3326', '#8a8d8f'];
function panelColor(sc, id) {
  const b = panel(sc, 'pcolor', 'Panel color');
  const ov = car.paint.overrides[id];
  b.innerHTML = `
    <div class="prop"><label>Color</label><div class="colorrow"><input type="color" id="pc" value="${esc(ov || car.paint.body)}"><button class="btn sm" id="pc-reset" ${ov ? '' : 'disabled'} title="Use the body color">Match body</button></div></div>
    <div class="prop"><label>Finish</label><select class="field" id="pc-fin"><option value="paint">Same as body</option><option value="primer">Primer / flat</option></select></div>
    <div class="swatches">${PAINT_SWATCHES.map(c => `<button style="background:${c}" data-c="${c}" title="${c}"></button>`).join('')}</div>
    <div class="small" style="margin:4px 0 0 98px">${ov ? 'This panel has its own color.' : 'Follows the car\'s body paint.'} Set it to match a replacement or primered panel.</div>`;
  car.paint.overrideFinish ||= {};
  $('#pc-fin', b).value = car.paint.overrideFinish[id] || 'paint';
  const apply = (col) => {
    car.paint.overrides[id] = col;
    car.paint.overrideFinish[id] = $('#pc-fin', b).value;
    viewer.applyPaint(car.paint); carChanged();
  };
  $('#pc', b).oninput = (e) => apply(e.target.value);
  $('#pc-fin', b).onchange = () => apply($('#pc', b).value);
  $$('.swatches button', b).forEach(x => x.onclick = () => { $('#pc', b).value = x.dataset.c; apply(x.dataset.c); propsPartRefreshColor(); });
  $('#pc-reset', b).onclick = () => { delete car.paint.overrides[id]; delete car.paint.overrideFinish[id]; viewer.applyPaint(car.paint); carChanged(); renderProps(); };
}
const propsPartRefreshColor = debounce(() => { if (state.prop === 'part') renderProps(); }, 50);

function matchItem(r) {
  const kids = manual.children(r.m, r.node);
  const crumbs = r.path.slice(1, -1).join(' › ');
  const el = h(`<div class="mi"><b>${esc(r.t)}</b><small>${esc(crumbs)}</small></div>`);
  if (kids.length) {
    const k = h(`<div></div>`);
    kids.slice(0, 14).forEach(c => k.append(chip(r.m, c, [...r.path, c.t])));
    if (kids.length > 14) k.append(h(`<span class="chip faint">+${kids.length - 14}</span>`));
    el.append(k);
    el.onclick = (e) => { if (e.target === el || e.target.tagName === 'B' || e.target.tagName === 'SMALL') openNode(r.m, r.node, r.path); };
  } else el.onclick = () => openPage(r.m, r.node.p, r.t);
  if (r.also?.length) {
    const more = h(`<small class="faint" style="cursor:pointer">+ also in ${r.also.length} other section${r.also.length > 1 ? 's' : ''} ▸</small>`);
    more.onclick = (e) => {
      e.stopPropagation();
      const bx = h(`<div></div>`);
      r.also.forEach(a => { const c = h(`<span class="chip" title="${esc(a.path.join(' › '))}">${esc(a.path.slice(-3, -1).join(' › ') || a.t)}</span>`); c.onclick = (ev) => { ev.stopPropagation(); openNode(a.m, a.node, a.path); }; bx.append(c); });
      more.replaceWith(bx);
    };
    el.append(more);
  }
  return el;
}
function chip(m, node, path) {
  const kids = manual.children(m, node);
  const c = h(`<span class="chip">${esc(node.t)}${kids.length ? ' ▸' : ''}</span>`);
  c.onclick = (e) => { e.stopPropagation(); openNode(m, node, path); };
  return c;
}

async function renderLabor(p, labor, box) {
  const pid = p.id;
  const pages = [];
  for (const r of labor.slice(0, 10)) {
    const kids = manual.children(r.m, r.node);
    if (!kids.length && r.node.p != null) pages.push({ m: r.m, p: r.node.p, name: r.path.slice(-2).join(' – ') });
    for (const k of kids) {
      if (/Labor Times|Remove & Replace|Replace|Overhaul|R&R/i.test(k.t) && k.p != null) pages.push({ m: r.m, p: k.p, name: r.t });
      for (const g of manual.children(r.m, k)) if (g.p != null && /Labor|Remove|Replace|Overhaul/i.test(g.t)) pages.push({ m: r.m, p: g.p, name: k.t });
    }
  }
  const uniq = [...new Map(pages.map(x => [x.m + x.p, x])).values()].slice(0, 8);
  const [oem, ...pgs] = await Promise.all([
    Promise.all((p.terms.length ? p.terms.slice(0, 4) : [p.kw[0] || p.name]).map(t => manual.partsInfo(t))).then(a => a.flat()),
    ...uniq.map(x => fetch(`/api/labor?m=${x.m}&p=${x.p}`).then(r => r.json()).then(l => ({ ...x, l })).catch(() => null)),
  ]);
  if (state.part !== pid || !box.isConnected) return;
  const jobs = [];
  for (const x of pgs.filter(Boolean)) {
    const head = x.l.crumbs?.length > 2 && /Labor Times$/.test(x.l.title || '') ? (x.l.crumbs.slice(-2, -1)[0] || x.name) : (x.l.title || x.name);
    for (const r of x.l.rows || []) jobs.push({ group: head, job: r.job, hrs: r.hrs, notes: r.notes, m: x.m, p: x.p });
  }
  const seen = new Set();
  const oemU = oem.filter(o => { const k = o.oem + o.part; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
  box.closest('details').querySelector('[data-badge]').textContent = jobs.length + oemU.length;
  box.innerHTML = '';
  if (jobs.length) {
    const t = h(`<table class="oem"></table>`);
    let last = null, shown = 0;
    for (const j of jobs) {
      if (shown >= 24) break;
      if (j.group !== last) {
        const gr = h(`<tr class="g"><td colspan="2"><a href="#"><b>${esc(j.group)}</b></a> ${mBadge(j.m)}</td></tr>`);
        $('a', gr).onclick = (e) => { e.preventDefault(); openPage(j.m, j.p, j.group + ' labor'); };
        t.append(gr);
        last = j.group;
      }
      t.append(h(`<tr><td title="${esc(j.notes || '')}">${esc(j.job)}</td><td class="pr">${esc(j.hrs)} h</td></tr>`));
      shown++;
    }
    box.append(t);
  }
  if (oemU.length) {
    box.append(h(`<div class="grp-h" style="padding-left:0">OEM part numbers</div>`));
    const t = h(`<table class="oem"></table>`);
    oemU.forEach(o => {
      const tr = h(`<tr><td>${esc(o.component)}<div class="small">${esc(o.part)}</div></td><td class="pn">${esc(o.oem)}</td><td class="pr">${o.price ? '$' + esc(o.price) : ''}</td>
        <td style="white-space:nowrap"><button class="hbtn" title="Look up this number on RockAuto" data-a="ra">RA</button><button class="hbtn" title="Add to shopping list" data-a="add">+</button></td></tr>`);
      $('[data-a=ra]', tr).onclick = () => openFinder({ partnum: o.oem, part: pid, label: o.component });
      $('[data-a=add]', tr).onclick = () => { ws.addShop({ name: `${o.component} – ${o.part} (OEM ${o.oem})`, kind: 'part', part: pid, pn: o.oem, price: o.price ? '$' + o.price : '', source: 'GM dealer', notes: 'OEM list price from manual' }); toast('Added to shopping list'); };
      t.append(tr);
    });
    box.append(t);
    box.append(h(`<div class="small" style="margin-top:4px">OEM prices are old dealer list prices from the manual.</div>`));
  }
  if (!jobs.length && !oemU.length) box.innerHTML = '<div class="empty">No labor or parts data for this one.</div>';
}

function carQuery(q) { return `${car.year} ${car.make} ${car.model} ${q}`.trim(); }
function renderShop(p, box) {
  box.innerHTML = `
    <div class="btnrow" style="margin-bottom:6px">
      <button class="btn primary" id="s-ra">Compare prices</button>
      <a class="btn" target="_blank" rel="noopener" href="${amazonUrl(carQuery(p.ra || p.name))}">Amazon ↗</a>
      <a class="btn" target="_blank" rel="noopener" href="${harborFreightUrl(p.tools[0] || p.ra || p.name)}">Harbor Freight ↗</a>
      <button class="btn" id="s-add">+ Item</button>
    </div>
    ${p.tools.length ? `<div class="small" style="margin:6px 0 4px">Tools that help:</div><div class="toolchips">${p.tools.map(t => { const o = toolbox.owned(t); return o ? `<a href="#" class="owned" data-tool="${esc(o.id)}" title="${o.co ? `You co-own it with ${esc(o.owner)}` : o.owner ? `${esc(o.owner)} shares one with you` : 'In your toolbox'}: ${esc(o.name)}">✓ ${esc(t)}${o.owner ? ` <span class="faint">(${o.co ? 'co-owned' : esc(o.owner)})</span>` : ''}</a>` : `<a href="${harborFreightUrl(t)}" target="_blank" rel="noopener" title="Search Harbor Freight">${esc(t)} ↗</a>`; }).join('')}</div>
    <div class="row" style="margin-top:6px"><button class="btn sm" id="s-tools">+ Add these tools to list</button></div>` : ''}`;
  $('#s-ra', box).onclick = () => openFinder({ q: p.ra || p.name, part: p.id });
  $('#s-add', box).onclick = () => openShopping({ prefill: { part: p.id, name: pname(p.id) } });
  $$('.toolchips .owned', box).forEach(a => a.onclick = (e) => { e.preventDefault(); openToolbox({ focus: a.dataset.tool }); });
  const st = $('#s-tools', box);
  if (st) st.onclick = () => {
    const owned = p.tools.filter(t => toolbox.owned(t));
    p.tools.filter(t => !owned.includes(t)).forEach(t => { if (!ws.shopping.some(s => s.kind === 'tool' && s.name.toLowerCase() === t.toLowerCase())) ws.addShop({ name: t, kind: 'tool', part: p.id, url: harborFreightUrl(t), source: 'Harbor Freight' }); });
    toast(owned.length === p.tools.length ? 'You already have all of these (in your toolbox or shared with you)' : `Tools added to shopping list${owned.length ? ` (skipped ${owned.length} you already have)` : ''}`);
  };
}

function renderLinks() {
  const box = $('#i-links');
  if (!box || !state.part) return;
  const id = state.part;
  const notes = ws.notesForPart(id), cks = ws.checklists.filter(c => c.part === id), shop = ws.shopping.filter(s => s.part === id);
  const pjs = ws.projects.filter(p => p.parts?.includes(id) && p.status !== 'done');
  const badge = box.closest('details')?.querySelector('[data-badge]');
  if (badge) badge.textContent = pjs.length + notes.length + cks.length + shop.length;
  box.innerHTML = '';
  if (!pjs.length && !notes.length && !cks.length && !shop.length) box.innerHTML = '<div class="empty" style="padding:4px 2px">Nothing yet. Projects on this part, notes that link it with [[…]], its checklists and its shopping items show here and as post-its in the 3D view.</div>';
  const list = h(`<div class="mlist"></div>`);
  pjs.forEach(p => { const r = h(`<div class="mi">${ic('projects')}${esc(p.title)}<small>Project · ${esc(PSTATUS[p.status])} · ${pct(ws.projectStats(p.id).pct)} done</small></div>`); r.onclick = () => openProject(p.id); list.append(r); });
  notes.forEach(n => { const r = h(`<div class="mi">${ic('notes')}${esc(n.title)}<small>${timeAgo(n.updated)}</small></div>`); r.onclick = () => openNote(n.id); list.append(r); });
  cks.forEach(c => { const r = h(`<div class="mi">${ic(isDiag(c) ? 'diag' : 'checklists')}${esc(c.title)}<small>${esc(ckSum(c).text)}</small></div>`); r.onclick = () => openChecklist(c.id); list.append(r); });
  shop.forEach(s => { const r = h(`<div class="mi">${ic('shopping')}${esc(s.name)}<small class="status-${esc(s.status)}">${esc(s.status)}${s.price ? ' · ' + esc(s.price) : ''}</small></div>`); r.onclick = () => openShopping(); list.append(r); });
  box.append(list);
  // something wrong with this part: a troubleshooting flowchart (no room for a 5th button in the header's button group)
  const dg = h(`<button class="btn sm" style="margin-top:4px" title="A troubleshooting flowchart: checks, their answers and what it could be">${I.diag} Troubleshoot this part</button>`);
  dg.onclick = () => newTroubleshooting({ title: pname(id) + ' – troubleshooting', part: id });
  box.append(dg);
}

// ---------------------------------------------------------------- Car tab
function propsCar(sc) {
  const v = panel(sc, 'vehicle', 'Vehicle');
  const fields = [['name', 'Name'], ['nickname', 'Nickname'], ['year', 'Year'], ['make', 'Make'], ['model', 'Model'], ['trim', 'Trim'], ['engine', 'Engine'], ['trans', 'Transmission'], ['vin', 'VIN'], ['mileage', 'Mileage']];
  const choice = { engine: 'engines', trans: 'transmissions' };
  v.innerHTML = fields.map(([k, l]) => `<div class="prop"><label>${l}</label>${choice[k] ? `<div><select class="field hidden" data-sel="${k}"></select>` : ''}<input class="field" data-k="${k}" value="${esc(car[k] ?? '')}" ${k === 'vin' ? 'style="font-family:var(--mono)"' : ''}>${choice[k] ? '</div>' : ''}</div>`).join('');
  const t = () => TEMPLATES[tplKey(car)];
  // engine / transmission dropdowns list what this car's model offered in its year; a pick goes through the text field's handler
  const syncChoices = () => Object.entries(choice).forEach(([k, kind]) => {
    const inp = $(`[data-k="${k}"]`, v);
    choiceField(inp, $(`[data-sel="${k}"]`, v), optionLabels(tplKey(car), car.year, kind), () => inp.dispatchEvent(new Event('input')));
  });
  $$('input', v).forEach(inp => inp.oninput = debounce(() => {
    const k = inp.dataset.k, before = car.template === 'auto' ? JSON.stringify(resolveAuto(car)) : '';
    car[k] = k === 'year' ? (+inp.value || inp.value) : inp.value;
    const autoMoved = car.template === 'auto' && JSON.stringify(resolveAuto(car)) !== before;   // Automatic now picks another model
    // rebuild the 3D model when the year picks a different variant / engine list, or the engine is one with its own build
    carChanged({ model: autoMoved || (k === 'year' && !!(t()?.variants || t()?.engines)) || (k === 'engine' && !!t()?.engines) });
    if (k === 'year' || autoMoved) syncChoices();
    if (autoMoved) drawModelNote();
    if (['year', 'make', 'model', 'trim'].includes(k)) syncManuals();
    if (['engine', 'trans'].includes(k) && state.left === 'outliner') renderLeft();
  }, 300));
  syncChoices();
  let syncManuals = () => {}, drawModelNote = () => {};

  const m = panel(sc, 'manuals', 'Manuals', (car.manuals || []).length);
  m.innerHTML = `<div class="checklist-box"></div>
    <div class="small" style="margin-top:6px"><a href="#" id="go-manuals">${canUpload() ? 'Upload or manage manuals…' : 'See installed manuals…'}</a></div>`;
  $('#go-manuals', m).onclick = (e) => { e.preventDefault(); openManuals(); };
  const mans = manualChecks($('.checklist-box', m), {
    checked: car.manuals || [],
    label: (k) => `${esc(MANUAL_LABEL[k])} ${mBadge(k)}${manual.data?.manuals?.[k] ? '' : ' <span class="faint">not installed</span>'}`,
    onChange: (keys) => {
      car.manuals = keys;
      manual.use(car.manuals);
      carChanged();
      renderLeft();
      m.closest('details').querySelector('[data-badge]').textContent = car.manuals.length;
    },
  });
  syncManuals = () => mans.set(manualCrit(car));
  syncManuals();

  const r = panel(sc, 'rockauto', 'RockAuto catalog');
  r.innerHTML = `
    <div class="prop"><label>Catalog link</label><input class="field" id="ra-url" value="${esc(car.rockauto || '')}" placeholder="https://www.rockauto.com/en/catalog/…"></div>
    <div class="row" style="margin-left:98px"><button class="btn sm" id="ra-find">Find for ${esc(car.year)} ${esc(car.make)} ${esc(car.model)}</button>${car.rockauto ? `<a class="btn sm" href="${extLink(car.rockauto)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</div>
    <div id="ra-opts" class="checklist-box" style="margin:6px 0 0 98px"></div>`;
  $('#ra-url', r).onchange = (e) => { car.rockauto = e.target.value.trim(); carChanged(); };
  $('#ra-find', r).onclick = async () => {
    const o = $('#ra-opts', r);
    o.innerHTML = '<span class="spinner"></span>';
    try {
      const res = await api(`/api/rockauto/vehicle?year=${car.year}&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}`);
      o.innerHTML = res.options.length ? res.options.map(x => `<label><input type="radio" name="raopt" value="${esc(x.url)}" ${x.url === car.rockauto ? 'checked' : ''}> ${esc(x.label)}</label>`).join('') : '<span class="small">No match on RockAuto.</span>';
      $$('input', o).forEach(x => x.onchange = () => { car.rockauto = x.value; $('#ra-url', r).value = x.value; carChanged(); toast('RockAuto catalog linked'); });
    } catch (e) { o.innerHTML = `<span class="small">${esc(e.message)}</span>`; }
  };

  const pgAuto = `https://www.partsgeek.com/catalog/${car.year}/${String(car.make || '').toLowerCase().replace(/[^a-z0-9]+/g, '_')}/${String(car.model || '').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const pgp = panel(sc, 'partsgeek', 'PartsGeek catalog');
  pgp.innerHTML = `<div class="prop"><label>Catalog</label><input class="field" id="pg-url" value="${esc(car.partsgeek || '')}" placeholder="${esc(pgAuto)}"></div>
    <div class="small" style="margin-left:98px">Worked out from year / make / model. Only fill this in if PartsGeek names the model differently. <a href="${extLink((car.partsgeek || pgAuto).replace('/catalog/', '/ymm/') + '.html')}" target="_blank" rel="noopener">Check ↗</a></div>`;
  $('#pg-url', pgp).onchange = (e) => { car.partsgeek = e.target.value.trim().replace(/\/+$/, ''); carChanged(); };

  const mo = panel(sc, 'model', '3D model');
  mo.innerHTML = `<div class="prop"><label>Template</label><select class="field" id="tpl">${modelOptions(car.template)}</select></div>
    <div class="prop" id="tpl-body"><label>Body</label><select class="field" id="tpl-b">${BODY_OPTS(car.body || '')}</select></div>
    <div class="small" style="margin-left:98px" id="tpl-note"></div>`;
  drawModelNote = () => {
    const auto = car.template === 'auto';
    $('#tpl-body', mo).classList.toggle('hidden', !auto);
    $('#tpl-note', mo).innerHTML = auto ? '→ ' + autoNote(car)
      : car.template === 'fleetwood94' && car.model !== 'Fleetwood' ? 'Stand-in body until this car gets its own model. Try Automatic.' : 'Low-poly model with clickable parts.';
  };
  drawModelNote();
  $('#tpl', mo).onchange = (e) => { car.template = e.target.value; carChanged({ model: true }); drawModelNote(); syncChoices(); syncManuals(); };
  $('#tpl-b', mo).onchange = (e) => { car.body = e.target.value; carChanged({ model: true }); drawModelNote(); syncChoices(); };

  const rc = panel(sc, 'recalls', 'Safety recalls');
  const drawRc = () => {
    const k = openRecallCount();
    rc.innerHTML = `<div class="small">${k == null ? (RECALLS.loading ? 'Checking NHTSA…' : 'Recalls NHTSA lists for this year, make and model.') : k ? `<b style="color:var(--orange-t)">${k} open recall${k === 1 ? '' : 's'}</b> listed for this model.` : 'No open recalls listed for this model.'}</div>
      <div class="row" style="margin-top:6px"><button class="btn sm" id="rc-open">${ic('recall')}Show recalls</button></div>`;
    $('#rc-open', rc).onclick = openRecalls;
  };
  drawRc();
  if (RECALLS.car !== car.id || RECALLS.key !== recallKey()) loadRecalls().then(() => rc.isConnected && drawRc());

  const g = panel(sc, 'garage', 'Garage', garage.cars.length);
  g.innerHTML = `<div class="mlist">${garage.cars.map(c => `<div class="mi" data-c="${c.id}"><span class="swatch" style="background:${esc(c.paint?.body || '#888')};margin-right:6px;vertical-align:-2px"></span>${esc(c.name)}${c.id === car.id ? ' <span class="faint">(open)</span>' : ''}<small>${c.role === 'owner' ? (c.shares?.length ? 'shared with ' + esc(c.shares.map(s => s.user).join(', ')) : 'yours') : esc(ownerLabel(c).slice(3))}</small></div>`).join('')}</div>
    <div class="row" style="margin-top:6px"><button class="btn sm primary" id="g-add">+ Add car</button><span class="spacer"></span><button class="btn sm danger" id="g-rm">${isOwner() ? 'Remove this car' : 'Leave this car'}</button></div>
    <div class="small" style="margin-top:6px">Each car keeps its own notes, checklists, shopping list, paint and manuals. Cars live on the server; share one with other accounts under Sharing below.</div>`;
  $$('[data-c]', g).forEach(x => x.onclick = () => switchCar(x.dataset.c));
  $('#g-add', g).onclick = openAddCar;
  $('#g-rm', g).onclick = removeCar;
  propsSharing(sc);
  if (carPeople().length) {
    const ab = panel(sc, 'activity', 'Recent activity');
    ab.innerHTML = '<span class="spinner"></span>';
    api(`/api/cars/${encodeURIComponent(car.id)}/activity?limit=6`).then(list => {
      ab.innerHTML = `<div class="mlist act-list">${list.length ? actRows(list) : '<div class="empty">Nothing yet.</div>'}</div><div class="small" style="margin-top:4px"><a href="#" id="act-all">All activity…</a></div>`;
      $$('.act-row', ab).forEach(r => r.onclick = () => actOpen(list[+r.dataset.i]));
      $('#act-all', ab).onclick = (e) => { e.preventDefault(); openActivity(); };
    }).catch(e => { ab.innerHTML = `<div class="small">${esc(e.message)}</div>`; });
  }
  if (!canEdit()) $$('input, select', sc).forEach(x => { if (!x.closest('#share-panel')) x.disabled = true; });
}

async function propsSharing(sc) {
  const b = panel(sc, 'sharing', 'Sharing', (car.shares || []).length);
  b.id = 'share-panel';
  if (!isOwner()) {
    b.innerHTML = `<div class="small">${esc(car.owner)} shared this car with you as <b>${car.role === 'view' ? 'view only' : 'can edit'}</b>.${car.role === 'view' ? ' You can look at everything but changes aren\'t saved.' : ' You can edit notes, lists, history and car details; only the owner can share or remove it.'}</div>
      <div class="row" style="margin-top:6px"><button class="btn sm" id="sh-leave">Leave this car</button></div>`;
    $('#sh-leave', b).onclick = removeCar;
    return;
  }
  const users = await api('/api/users').catch(() => []);
  const draw = () => {
    const shares = car.shares || [];
    const others = users.filter(u => u.user !== me.user && !shares.some(s => s.user === u.user));
    b.innerHTML = `${shares.length ? '' : '<div class="small" style="margin-bottom:6px">Only you can see this car.</div>'}
      ${shares.map(s => `<div class="prop" data-s="${esc(s.user)}"><label>${esc(s.user)}</label><div class="row" style="flex-wrap:nowrap"><select class="field" style="flex:1"><option value="edit" ${s.role === 'edit' ? 'selected' : ''}>Can edit</option><option value="view" ${s.role === 'view' ? 'selected' : ''}>View only</option></select><button class="hbtn" title="Stop sharing">✕</button></div></div>`).join('')}
      ${others.length ? `<div class="prop"><label>Share with</label><div class="row" style="flex-wrap:nowrap"><select class="field" id="sh-u" style="flex:1">${others.map(u => `<option value="${esc(u.user)}">${esc(u.user)}</option>`).join('')}</select><select class="field" id="sh-r" style="width:auto"><option value="edit">Can edit</option><option value="view">View only</option></select><button class="btn sm primary" id="sh-add">Share</button></div></div>`
        : `<div class="small">${users.length > 1 ? 'Shared with everyone who has an account.' : 'No other accounts yet. An admin can add them under your name › Manage accounts.'}</div>`}
      <div class="small" style="margin-top:6px">People you share with see it in their Garage menu. "Can edit" lets them change notes, lists, history and details; only you can share or remove the car.</div>`;
    const save = async (shares) => {
      try { const c = await api(`/api/cars/${car.id}/shares`, { method: 'PUT', body: { shares } }); car.shares = c.shares; draw(); b.closest('details').querySelector('[data-badge]').textContent = car.shares.length; }
      catch (e) { toast(e.message); }
    };
    $$('[data-s]', b).forEach(row => {
      const u = row.dataset.s;
      $('select', row).onchange = (e) => save(car.shares.map(s => s.user === u ? { ...s, role: e.target.value } : s));
      $('button', row).onclick = () => save(car.shares.filter(s => s.user !== u));
    });
    const add = $('#sh-add', b);
    if (add) add.onclick = () => save([...(car.shares || []), { user: $('#sh-u', b).value, role: $('#sh-r', b).value }]);
  };
  draw();
}

// ---------------------------------------------------------------- Paint tab
function propsPaint(sc) {
  const p = car.paint;
  const b = panel(sc, 'paint-body', 'Body paint');
  b.innerHTML = `
    <div class="prop"><label>Color</label><input type="color" id="pb" value="${esc(p.body)}"></div>
    <div class="swatches">${PAINT_SWATCHES.map(c => `<button style="background:${c}" data-c="${c}"></button>`).join('')}</div>
    <div class="prop"><label>Finish</label><select class="field" id="pf">${['metallic', 'gloss', 'matte', 'primer'].map(f => `<option value="${f}" ${p.finish === f ? 'selected' : ''}>${f[0].toUpperCase() + f.slice(1)}</option>`).join('')}</select></div>`;
  const setBody = (c) => { p.body = c; $('#pb', b).value = c; viewer.applyPaint(p); carChanged(); };
  $('#pb', b).oninput = (e) => setBody(e.target.value);
  $$('.swatches button', b).forEach(x => x.onclick = () => setBody(x.dataset.c));
  $('#pf', b).onchange = (e) => { p.finish = e.target.value; viewer.applyPaint(p); carChanged(); };

  const t = panel(sc, 'paint-trim', 'Roof & interior');
  t.innerHTML = `
    <div class="prop"><label>Vinyl top</label><div class="colorrow"><input type="color" id="pr" value="${esc(p.roof || p.body)}"><button class="btn sm" id="pr-m">Match body</button></div></div>
    <div class="prop"><label>Interior</label><input type="color" id="pi" value="${esc(p.interior || '#8a6e57')}"></div>`;
  $('#pr', t).oninput = (e) => { p.roof = e.target.value; viewer.applyPaint(p); carChanged(); };
  $('#pr-m', t).onclick = () => { p.roof = p.body; $('#pr', t).value = p.body; viewer.applyPaint(p); carChanged(); };
  $('#pi', t).oninput = (e) => { p.interior = e.target.value; viewer.applyPaint(p); carChanged(); };

  const ovs = Object.entries(p.overrides || {});
  const o = panel(sc, 'paint-ov', 'Panel overrides', ovs.length);
  const paintable = PARTS.filter(x => (viewer.meshesByPart[x.id] || []).some(m => m.userData.paint === 'body'));
  o.innerHTML = `${ovs.length ? '' : '<div class="small" style="margin-bottom:6px">Every panel uses the body color. Give one panel its own color, e.g. a replacement fender in primer.</div>'}
    <div id="ovl"></div>
    <div class="row" style="margin-top:6px"><select class="field" id="ov-add" style="flex:1"><option value="">+ Override a panel…</option>${paintable.filter(x => !p.overrides[x.id]).map(x => `<option value="${x.id}">${esc(pname(x.id))}</option>`).join('')}</select></div>`;
  const ovl = $('#ovl', o);
  for (const [pid, col] of ovs) {
    const row = h(`<div class="prop"><label title="${esc(pname(pid))}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(pname(pid))}</label><div class="colorrow"><input type="color" value="${esc(col)}"><button class="hbtn" title="Select">${I.target}</button><button class="hbtn" title="Remove override">✕</button></div></div>`);
    $('input', row).oninput = (e) => { p.overrides[pid] = e.target.value; viewer.applyPaint(p); carChanged(); };
    $$('.hbtn', row)[0].onclick = () => selectPart(pid, { focus: true });
    $$('.hbtn', row)[1].onclick = () => { delete p.overrides[pid]; delete p.overrideFinish?.[pid]; viewer.applyPaint(p); carChanged(); renderProps(); };
    ovl.append(row);
  }
  $('#ov-add', o).onchange = (e) => { if (!e.target.value) return; p.overrides[e.target.value] = '#8a8d8f'; p.overrideFinish ||= {}; p.overrideFinish[e.target.value] = 'primer'; viewer.applyPaint(p); carChanged(); renderProps(); };
}

// ================================================================ tabs
function openTab(t) {
  if (!state.tabs.some(x => x.id === t.id)) {
    const idx = state.tabs.findIndex(x => x.id === state.active);
    state.tabs.splice(idx + 1, 0, t);
  }
  showTab(t.id);
}
function closeTab(id) {
  const i = state.tabs.findIndex(t => t.id === id);
  if (i <= 0) return;
  state.tabs.splice(i, 1);
  if (state.active === id) showTab(state.tabs[Math.max(0, i - 1)].id);
  else renderTabs();
}
function persistTabs() { if (car) store.set('tabs:' + car.id, { tabs: state.tabs.filter(t => t.type !== 'section').map(({ node, ...t }) => t), active: state.active }); }
function tabInfo(t) {
  if (t.type === 'note') return [I.notes, ws.note(t.nid)?.title || 'Note'];
  if (t.type === 'checklist') return [I.checklists, ws.checklist(t.cid)?.title || 'Checklist'];
  if (t.type === 'shopping') return [I.shopping, 'Shopping list'];
  if (t.type === 'toolbox') return [I.toolbox, 'Toolbox'];
  if (t.type === 'history') return [I.history, 'Service history'];
  if (t.type === 'projects') return [I.projects, 'Projects'];
  if (t.type === 'ckboard') return [I.checklists, 'Checklists'];
  if (t.type === 'fun') return [I.cards, 'Fun stuff'];
  if (t.type === 'maint') return [I.maint, 'Maintenance'];
  if (t.type === 'recalls') return [I.recall, 'Recalls'];
  if (t.type === 'project') return [I.projects, ws.project(t.pid)?.title || 'Project'];
  if (t.type === 'garage') return [I.garage, '3D Viewport'];
  if (t.type === 'section') return [I.folder, t.title];
  return [I.page, t.title];
}
function renderTabs() {
  const bar = $('#tabs');
  bar.innerHTML = '';
  for (const t of state.tabs) {
    const [icon, title] = tabInfo(t);
    const el = h(`<div class="tab ${t.id === state.active ? 'active' : ''}" title="${esc(title)}">${icon}<span>${esc(title)}</span>${t.type !== 'garage' ? '<button class="x">✕</button>' : ''}</div>`);
    el.onclick = () => showTab(t.id);
    // middle click closes; stop the middle-button press first, or Chrome starts autoscroll on the scrollable bar and the click never comes
    el.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
    el.onauxclick = (e) => { if (e.button !== 1) return; e.preventDefault(); if (t.type !== 'garage') closeTab(t.id); };
    const x = $('.x', el);
    if (x) x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    bar.append(el);
  }
  // too many tabs to fit: the bar scrolls sideways (mouse wheel too) and keeps the open tab in view
  bar.onwheel = (e) => {
    if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    bar.scrollLeft += e.deltaY;
  };
  $('.tab.active', bar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  persistTabs();
}
function showTab(id) {
  const t = state.tabs.find(x => x.id === id) || state.tabs[0];
  state.active = t.id;
  $('#view-garage').classList.toggle('active', t.type === 'garage');
  $('#view-doc').classList.toggle('active', t.type !== 'garage');
  if (t.type === 'garage') setTimeout(() => viewer.resize(), 0);
  else renderDoc(t);
  if (isPhone()) setPane('center');
  renderTabs();
  if (['notes', 'checklists', 'projects'].includes(state.left)) renderLeft();
}
function renderDoc(t) {
  const el = $('#view-doc');
  el.scrollTop = 0;
  ({ page: renderPage, section: renderSection, note: renderNote, checklist: renderChecklist, shopping: renderShopping, toolbox: renderToolbox, history: renderHistory, projects: renderProjects, project: renderProject, ckboard: renderCkBoard, fun: renderFun, maint: renderMaint, recalls: renderRecalls })[t.type](el, t);
}

// ================================================================ manual pages
function openPage(m, p, title) {
  if (p == null) return;
  state.recentPages = [{ m, p, title }, ...state.recentPages.filter(r => !(r.m === m && r.p === p))].slice(0, 30);
  store.set('recentPages', state.recentPages);
  openTab({ id: `page:${m}:${p}`, type: 'page', m, p, title: title || 'Manual page' });
}
// breadcrumbs above a manual page / section: each level opens that section (or its page)
function crumbNode(m, path) {
  if (path.length === 1) return manual.data.manuals[m]?.roots.find(r => r.t === path[0]);
  const key = path.join('\u0000');
  return manual.flat.find(f => f.m === m && f.path.length === path.length && f.path.join('\u0000') === key)?.node;
}
const crumbBar = (m, path) => `<div class="doc-crumbs">${mBadge(m)} ${path.map((c, i) => `<a href="#" data-ci="${i}" title="Open ${esc(c)}">${esc(c)}</a>`).join('')}</div>`;
function bindCrumbs(el, m, path, pages = []) {
  $$('.doc-crumbs [data-ci]', el).forEach(a => a.onclick = (e) => {
    e.preventDefault();
    const i = +a.dataset.ci, sub = path.slice(0, i + 1), node = crumbNode(m, sub);
    if (node) return openNode(m, node, sub);
    if (pages[i] != null) return openPage(m, pages[i], path[i]);
    toast(`“${path[i]}” isn't in this car's manual browser`);
  });
}
function renderSection(el, t) {
  const node = t.node || manual.flat.find(f => f.m === t.m && f.path.join('/') === t.path.join('/'))?.node;
  el.innerHTML = `<div class="doc">${crumbBar(t.m, t.path.slice(0, -1))}<h1>${esc(t.title)}</h1><div class="tree" id="sectree"></div></div>`;
  bindCrumbs(el, t.m, t.path);
  if (!node) return;
  const tr = $('#sectree', el);
  manual.children(t.m, node).forEach(k => tr.append(treeNode(t.m, k, [...t.path, k.t])));
  $$('#sectree > div > .tn.folder', el).slice(0, 6).forEach(r => r.click());
}
async function renderPage(el, t) {
  el.innerHTML = `<div class="doc"><span class="spinner"></span></div>`;
  let pg;
  try { pg = await manual.page(t.m, t.p); } catch { el.innerHTML = '<div class="doc"><h1>Page not found</h1></div>'; return; }
  if (state.active !== t.id) return;
  t.title = pg.title; renderTabs();
  el.innerHTML = `<div class="doc">
    ${crumbBar(t.m, pg.crumbs.slice(0, -1))}
    <h1>${esc(pg.title)}</h1>
    <div class="doc-actions">
      <button class="btn" id="pa-note">+ Add to note</button>
      <button class="btn" id="pa-pj"></button>
      <button class="btn" id="pa-ck">Make checklist from steps</button>
      ${state.part ? `<button class="btn" id="pa-part">↩ ${esc(pname(state.part))}</button>` : ''}
      <span class="spacer"></span>
      <button class="btn" id="pa-print">Print</button>
      <a class="btn" href="/m/${t.m}/pages/${t.p}.html" target="_blank" rel="noopener">Original ↗</a>
    </div>
    <div class="manual-body" id="mbody">${cleanHtml(pg.html)}</div></div>`;
  bindCrumbs(el, t.m, pg.crumbs, pg.crumbPages || []);
  const body = $('#mbody', el);
  body.addEventListener('click', e => {
    const a = e.target.closest('a[data-page]');
    if (a) { e.preventDefault(); const [m, p] = a.dataset.page.split(':'); openPage(m, +p, a.textContent.trim()); return; }
    if (e.target.closest('a[data-dead]')) { e.preventDefault(); return; }
    const img = e.target.closest('img.big-img');
    if (img) { const lb = h(`<div class="lightbox"><img src="${img.src}"></div>`); lb.onclick = () => lb.remove(); document.body.append(lb); }
  });
  $('#pa-note', el).onclick = () => pickNote(`[[page:${t.m}:${t.p}|${pg.title}]]`);
  const pjBtn = $('#pa-pj', el);
  const pjLabel = () => { const n = ws.projectsWithPage(t.m, t.p).length; pjBtn.innerHTML = n ? `${I.projects} In ${n} project${n > 1 ? 's' : ''}` : '+ Add to project'; pjBtn.classList.toggle('primary', !!n); };
  pjLabel();
  pjBtn.onclick = () => pickProject({ m: t.m, p: t.p, title: pg.title }, pjLabel);
  $('#pa-ck', el).onclick = () => {
    const steps = extractSteps(body);
    const c = ws.addChecklist({ title: pg.title, part: state.part, items: steps.length ? steps : [`Read: ${pg.title}`], src: { m: t.m, p: t.p } });
    toast(steps.length ? `Checklist created with ${steps.length} steps` : 'No numbered steps found; created an empty checklist');
    openChecklist(c.id);
  };
  const back = $('#pa-part', el);
  if (back) back.onclick = () => { showTab('garage'); viewer.focusPart(state.part); };
  $('#pa-print', el).onclick = () => {
    const w = window.open('', '_blank');
    w.document.write(`<title>${esc(pg.title)}</title><style>body{font-family:sans-serif;max-width:800px;margin:20px auto}img{max-width:100%}td{border:1px solid #999;padding:4px}table{border-collapse:collapse}</style><h2>${esc(pg.title)}</h2><p style="color:#666">${esc(car.name)} · ${esc(pg.crumbs.join(' › '))}</p>${body.innerHTML}`);
    w.document.close(); setTimeout(() => w.print(), 400);
  };
}
// keep a manual page on one or more projects (tick / untick), or start a new project with it
function pickProject(ref, onChange) {
  if (!canEdit()) return toast(`View only: you can't change projects on ${car.name}`);
  openModal('Add this page to a project', `<div class="small" style="margin-bottom:6px">“${esc(ref.title)}” · tick the projects it belongs to.</div><div class="mlist" id="pjp"></div>`, true);
  const box = $('#pjp');
  const draw = () => {
    box.innerHTML = '';
    const nn = h(`<div class="mi"><b>+ New project with this page</b><small>Starts a project; name it on the next screen</small></div>`);
    nn.onclick = () => { closeModal(); const np = newProject({ title: ref.title, manuals: [{ m: ref.m, p: +ref.p, title: ref.title, added: new Date().toISOString() }] }); if (np) onChange?.(); };
    box.append(nn);
    const list = [...ws.projects].sort((a, b) => (a.status === 'done') - (b.status === 'done') || pjSort(a, b));
    for (const pj of list) {
      const on = (pj.manuals || []).some(x => x.m === ref.m && +x.p === +ref.p);
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''}><span style="flex:1">${esc(pj.title || '(untitled)')}<small>${esc(PSTATUS[pj.status] || pj.status)}${(pj.manuals || []).length ? ` · ${pj.manuals.length} manual page${pj.manuals.length > 1 ? 's' : ''}` : ''}</small></span></label>`);
      $('input', r).onchange = () => {
        const added = ws.toggleProjectManual(pj.id, ref);
        toast(added ? `Added to “${pj.title}”` : `Removed from “${pj.title}”`);
        onChange?.();
        draw();
      };
      box.append(r);
    }
  };
  draw();
}
function pickNote(linkText) {
  openModal('Add to note', `<div class="mlist" id="pn"></div>`, true);
  const box = $('#pn');
  const nn = h(`<div class="mi"><b>+ New note</b><small>Creates a note with this link</small></div>`);
  nn.onclick = () => { const n = ws.addNote({ title: linkText.replace(/^\[\[[^|]*\||\]\]$/g, ''), body: `- ${linkText}\n`, parts: state.part ? [state.part] : [] }); closeModal(); openNote(n.id); };
  box.append(nn);
  ws.notes.forEach(n => {
    const r = h(`<div class="mi">${esc(n.title)}<small>${timeAgo(n.updated)}</small></div>`);
    r.onclick = () => { ws.updateNote(n.id, { body: (n.body.trimEnd() + `\n- ${linkText}\n`) }); closeModal(); toast('Link added to “' + n.title + '”'); };
    box.append(r);
  });
}

// ================================================================ notes
function openNote(id, edit = false) { openTab({ id: 'note:' + id, type: 'note', nid: id, mode: edit ? 'edit' : undefined }); }
function renderMarkdown(src) {
  let s = src || '';
  s = s.replace(/\[\[part:([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => `<a class="wl" data-part="${id}" href="#">${esc(label || pname(id) || id)}</a>`);
  s = s.replace(/\[\[page:([a-z0-9_-]+):(\d+)(?:\|([^\]]+))?\]\]/g, (_, m, p, label) => `<a class="wl page" data-page="${m}:${p}" href="#">${esc(label || 'Manual page ' + p)}</a>`);
  s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, name, label) => {
    const part = PARTS.find(p => pname(p.id).toLowerCase() === name.toLowerCase().trim());
    if (part) return `<a class="wl" data-part="${part.id}" href="#">${esc(label || pname(part.id))}</a>`;
    const note = ws.notes.find(n => n.title.toLowerCase() === name.toLowerCase().trim());
    if (note) return `<a class="wl" data-note="${esc(note.id)}" href="#">${esc(label || note.title)}</a>`;
    return `<a class="wl" data-newnote="${esc(name)}" href="#" style="opacity:.6">${esc(label || name)}</a>`;
  });
  s = s.replace(/(^|\s)#([A-Za-z][\w-]*)/g, (_, pre, tag) => `${pre}<a class="tag" data-tag="${tag}" href="#">#${tag}</a>`);
  const html = window.marked ? window.marked.parse(s, { gfm: true, breaks: true }) : esc(s).replace(/\n/g, '<br>');
  return cleanHtml(html);
}
function bindWikiLinks(root) {
  root.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.part) { e.preventDefault(); selectPart(a.dataset.part, { focus: true }); }
    else if (a.dataset.page) { e.preventDefault(); const [m, p] = a.dataset.page.split(':'); openPage(m, +p, a.textContent); }
    else if (a.dataset.note) { e.preventDefault(); openNote(a.dataset.note); }
    else if (a.dataset.newnote) { e.preventDefault(); openNote(ws.addNote({ title: a.dataset.newnote }).id, true); }
    else if (a.dataset.tag) { e.preventDefault(); if (document.body.classList.contains('left-off')) togglePanel('left'); setLeft('notes'); const q = $('#leftpanel .lp-q'); q.value = '#' + a.dataset.tag; q.dispatchEvent(new Event('input')); }
    else if (a.href) { a.target = '_blank'; a.rel = 'noopener'; }
  });
}
function renderNote(el, t) {
  const n = ws.note(t.nid);
  if (!n) { el.innerHTML = '<div class="doc"><h1>Note deleted</h1></div>'; return; }
  const mode = t.mode || store.get('noteMode', 'split');
  el.innerHTML = `<div class="editor">
    <div class="editor-head">
      <div class="row" style="flex-wrap:nowrap"><input class="title" value="${esc(n.title)}" placeholder="Title">
        <div class="grp" id="nmode"><button data-m="edit">Edit</button><button data-m="split">Split</button><button data-m="read">Read</button></div>
        <button class="hbtn${n.pinned ? ' on' : ''}" id="npin" title="${n.pinned ? 'Unpin' : 'Pin to top'}">${I.pin}</button>
        <button class="hbtn" id="ndel" title="Delete note">${I.trash}</button></div>
      <div class="chips" id="nchips"></div>
      <div id="nphotos"></div>
    </div>
    <div class="editor-split mode-${mode}">
      <textarea id="nbody" spellcheck="true" placeholder="Write anything… Markdown works. Type [[ to link a part, manual page or note. - [ ] makes a checkbox.">${esc(n.body)}</textarea>
      <div class="md" id="nprev"></div>
    </div></div>`;
  const ta = $('#nbody', el), prev = $('#nprev', el);
  // marked renders "- [ ]" task boxes disabled; switch them on so they can be ticked (the change handler below writes it back)
  const draw = () => { prev.innerHTML = renderMarkdown(ta.value) + backlinksHtml(n); $$('input[type=checkbox]', prev).forEach(x => { x.disabled = !canEdit(); }); };
  draw();
  bindWikiLinks(prev);
  prev.addEventListener('change', e => {
    if (e.target.type !== 'checkbox') return;
    const idx = $$('input[type=checkbox]', prev).indexOf(e.target);
    let k = -1;
    ta.value = ta.value.replace(/^(\s*[-*] )\[( |x|X)\]/gm, (all, pre) => (++k === idx ? `${pre}[${e.target.checked ? 'x' : ' '}]` : all));
    ws.updateNote(n.id, { body: ta.value });
  });
  $$('#nmode button', el).forEach(b => {
    b.classList.toggle('on', b.dataset.m === mode);
    b.onclick = () => { t.mode = b.dataset.m; store.set('noteMode', b.dataset.m); renderNote(el, t); };
  });
  $('.title', el).oninput = debounce(e => { ws.updateNote(n.id, { title: e.target.value }); }, 300);
  ta.addEventListener('input', debounce(() => { ws.updateNote(n.id, { body: ta.value }); draw(); }, 250));
  ta.addEventListener('input', () => wikiAutocomplete(ta));
  ta.addEventListener('keydown', e => acKeys(e, ta));
  ta.addEventListener('blur', () => setTimeout(closeAc, 150));
  $('#npin', el).onclick = () => { ws.updateNote(n.id, { pinned: !n.pinned }); renderNote(el, t); };
  $('#ndel', el).onclick = () => { ws.deleteNote(n.id); closeTab(t.id); trashed(n.id, `Note “${n.title}”`); };
  drawNoteChips(n, $('#nchips', el));
  $('#nphotos', el).append(photoStrip({ note: n.id }, { compact: true }));
  if (t.mode === 'edit') setTimeout(() => ta.focus(), 0);
}
function backlinksHtml(n) {
  const refs = ws.notes.filter(o => o.id !== n.id && (o.body || '').toLowerCase().includes('[[' + n.title.toLowerCase()));
  if (!refs.length) return '';
  return `<hr><div class="small">Linked from: ${refs.map(r => `<a class="wl" data-note="${esc(r.id)}" href="#">${esc(r.title)}</a>`).join(', ')}</div>`;
}
function drawNoteChips(n, box) {
  box.innerHTML = '';
  (n.parts || []).forEach(pid => {
    const c = h(`<span class="chip-x part">${esc(pname(pid) || pid)}<button title="Unlink">✕</button></span>`);
    c.onclick = () => selectPart(pid, { focus: true });
    $('button', c).onclick = (e) => { e.stopPropagation(); ws.updateNote(n.id, { parts: n.parts.filter(x => x !== pid) }); drawNoteChips(n, box); };
    box.append(c);
  });
  n.tags.forEach(tg => {
    const c = h(`<span class="chip-x tag">#${esc(tg)}<button>✕</button></span>`);
    $('button', c).onclick = () => { ws.updateNote(n.id, { tags: n.tags.filter(x => x !== tg) }); drawNoteChips(n, box); };
    box.append(c);
  });
  const ti = h(`<input class="chip-input" placeholder="+ tag">`);
  ti.onkeydown = (e) => { if (e.key === 'Enter' && ti.value.trim()) { ws.updateNote(n.id, { tags: [...new Set([...n.tags, ti.value.trim().replace(/^#/, '')])] }); drawNoteChips(n, box); box.querySelector('.chip-input')?.focus(); } };
  box.append(ti);
  box.append(partPicker({ adder: true, placeholder: '+ link part', exclude: n.parts || [],
    onChange: (id) => { ws.updateNote(n.id, { parts: [...new Set([...(n.parts || []), id])] }); drawNoteChips(n, box); } }));
}
let ac = null;
function closeAc() { ac?.el.remove(); ac = null; }
function wikiAutocomplete(ta) {
  const before = ta.value.slice(0, ta.selectionStart);
  const m = before.match(/\[\[([^\]\n]*)$/);
  if (!m) return closeAc();
  const q = m[1].toLowerCase();
  const opts = [
    ...carParts().filter(p => pname(p.id).toLowerCase().includes(q)).slice(0, 8).map(p => ({ icon: 'part', label: pname(p.id), ins: `[[part:${p.id}|${pname(p.id)}]]` })),
    ...ws.notes.filter(n => n.title.toLowerCase().includes(q)).slice(0, 4).map(n => ({ icon: 'notes', label: n.title, ins: `[[${n.title}]]` })),
    ...state.recentPages.filter(r => manual.keys.includes(r.m) && (r.title || '').toLowerCase().includes(q)).slice(0, 5).map(r => ({ icon: 'page', label: r.title, ins: `[[page:${r.m}:${r.p}|${r.title}]]` })),
  ];
  if (!opts.length) return closeAc();
  closeAc();
  const r = ta.getBoundingClientRect();
  const lines = before.split('\n').length;
  const el = h(`<div class="ac"></div>`);
  el.style.left = (r.left + 24) + 'px';
  el.style.top = Math.min(window.innerHeight - 280, r.top + 18 + lines * 21 - ta.scrollTop) + 'px';
  ac = { el, opts, i: 0, start: before.length - m[0].length, ta };
  opts.forEach((o, i) => {
    const it = h(`<div class="dd-item ${i === 0 ? 'kb' : ''}">${o.icon ? ic(o.icon) : ''}${esc(o.label)}</div>`);
    it.onmousedown = (e) => { e.preventDefault(); ac.i = i; acPick(); };
    el.append(it);
  });
  document.body.append(el);
}
function acKeys(e) {
  if (!ac) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + ac.opts.length) % ac.opts.length;
    $$('.dd-item', ac.el).forEach((x, i) => x.classList.toggle('kb', i === ac.i));
  } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acPick(); }
  else if (e.key === 'Escape') closeAc();
}
function acPick() {
  const { ta, start, opts, i } = ac;
  const after = ta.value.slice(ta.selectionStart).replace(/^[^\]\n]*\]\]/, '');
  ta.value = ta.value.slice(0, start) + opts[i].ins + after;
  const pos = start + opts[i].ins.length;
  ta.setSelectionRange(pos, pos);
  closeAc();
  ta.dispatchEvent(new Event('input'));
}

// ================================================================ checklists
function openChecklist(id) { openTab({ id: 'ck:' + id, type: 'checklist', cid: id }); }
/** progress of a checklist or a troubleshooting checklist, for lists, post-its and project rows */
function ckSum(c) {
  if (isDiag(c)) { const s = diagSummary(c); return { text: s.text, short: s.found.length ? 'found' : s.total ? `${s.out}/${s.total} out` : `${s.answered}/${s.tests}`, pct: s.pct }; }
  const d = c.items.filter(i => i.done).length, n = c.items.length;
  return { text: `${d}/${n} done`, short: `${d}/${n}`, pct: n ? d / n : 0 };
}
const newTroubleshooting = (fields) => openChecklist(ws.addChecklist({ title: 'Troubleshooting', ...newDiag(), ...fields }).id);

// ---- checklist board: every checklist and troubleshooting chart of the car as cards, in columns (by status, type, project or part)
function openCkBoard() { openTab({ id: 'ckboard', type: 'ckboard', title: 'Checklists' }); }
/** to do / in progress / done, from the ticks (checklist) or the answers (troubleshooting: done = a cause found) */
function ckStatus(c) {
  if (isDiag(c)) {
    const s = diagSummary(c);
    return s.found.length ? 'done' : s.answered || s.out || (c.nodes || []).some(n => n.done || n.status || (n.checks || []).some(g => g.res)) ? 'active' : 'todo';
  }
  const n = c.items.length, d = c.items.filter(i => i.done).length;
  return n && d === n ? 'done' : d ? 'active' : 'todo';
}
const CK_STATUS = { todo: 'To do', active: 'In progress', done: 'Done' };
const CK_GROUP = { status: 'Status', kind: 'Type', project: 'Project', part: 'Car part' };
const CK_SORT = {
  manual: ['My order (drag cards)', (a, b) => rk(a) - rk(b)],
  updated: ['Recently changed', (a, b) => (b.updated || '').localeCompare(a.updated || '')],
  progress: ['Progress', (a, b) => ckSum(b).pct - ckSum(a).pct],
  title: ['Name', (a, b) => String(a.title || '').localeCompare(String(b.title || ''))],
};
function renderCkBoard(el, t) {
  const group = CK_GROUP[store.get('ckGroup', 'status')] ? store.get('ckGroup', 'status') : 'status';
  const sortBy = CK_SORT[store.get('ckSortBy', 'manual')] ? store.get('ckSortBy', 'manual') : 'manual';
  const showDone = t.showDone ?? true, q = (t.q || '').toLowerCase().trim();
  const keyOf = {
    status: ckStatus,
    kind: (c) => isDiag(c) ? 'diag' : 'list',
    project: (c) => c.project && ws.project(c.project) ? c.project : '',
    part: (c) => c.part || '',
  }[group];
  const hit = (c) => !q || [c.title, c.symptom, c.part ? pname(c.part) : '', ws.project(c.project)?.title, ...(c.items || []).map(i => i.text), ...(c.nodes || []).map(n => n.text)]
    .join(' ').toLowerCase().includes(q);
  const all = ws.checklists, shown = all.filter(c => hit(c) && (showDone || ckStatus(c) !== 'done'));
  const order = (xs) => xs.map((x, i) => [x, i]).sort(([a, i], [b, j]) => CK_SORT[sortBy][1](a, b) || rk(a) - rk(b) || i - j).map(([x]) => x);
  const cols = group === 'status' ? Object.entries(CK_STATUS).filter(([k]) => showDone || k !== 'done')
    : group === 'kind' ? [['list', 'Checklists'], ['diag', 'Troubleshooting']]
    : group === 'project' ? [...ws.projects.filter(p => p.status !== 'done' || all.some(c => c.project === p.id)).sort(pjOrder).map(p => [p.id, p.title || '(untitled)']), ['', 'No project']]
    : [...[...new Set(all.map(c => c.part).filter(Boolean))].map(p => [p, pname(p)]).sort((a, b) => a[1].localeCompare(b[1])), ['', 'No car part']];
  const inCol = (k) => order(shown.filter(c => keyOf(c) === k));
  const count = (st) => all.filter(c => ckStatus(c) === st).length;
  el.innerHTML = `<div class="hist pj-wrap">
    <h1>Checklists · ${esc(car.name)}</h1>
    <div class="shop-summary">
      <div class="stat"><b>${all.length}</b><span>checklists &amp; charts</span></div>
      <div class="stat"><b>${count('todo')}</b><span>to do</span></div>
      <div class="stat"><b>${count('active')}</b><span>in progress</span></div>
      <div class="stat"><b>${count('done')}</b><span>done</span></div>
      <div class="stat"><b>${all.filter(c => isDiag(c) && ckStatus(c) !== 'done').length}</b><span>troubleshooting still open</span></div>
    </div>
    <form class="filters" id="ckadd" autocomplete="off"><input class="field" name="title" placeholder="New checklist or troubleshooting, e.g. “Cluster backlight dead”" style="max-width:340px">
      <button class="btn sm primary" name="list">+ Checklist</button><button class="btn sm" type="button" id="ckdiag">${I.diag} + Troubleshoot</button>
      <input class="field" id="ckq" placeholder="Find…" value="${esc(t.q || '')}" style="max-width:180px">
      <span class="spacer"></span>
      <label class="row small">Columns <select class="field" id="ckgroup" style="width:auto">${Object.entries(CK_GROUP).map(([k, v]) => `<option value="${k}" ${k === group ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small">Sort <select class="field" id="cksort" style="width:auto">${Object.entries(CK_SORT).map(([k, [v]]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small"><input type="checkbox" id="ckdone" ${showDone ? 'checked' : ''}> Show done</label></form>
    <div class="pj-board" style="--cols:${cols.length}">${cols.map(([k, v]) => `<div class="pj-col" data-col="${esc(k)}"><div class="pj-col-h">${esc(v)}<span class="faint">${inCol(k).length}</span></div><div class="pj-cards"></div></div>`).join('')}</div>
    <p class="small" style="margin-top:10px">${{ status: 'To do / In progress / Done follow the ticked steps (troubleshooting: done once a cause is found).', kind: '', project: 'Drag a card to another project to move it there.', part: 'Drag a card to another part to file it there.' }[group]}
      Drag cards up and down a column to put them in your own order (Sort: My order). Click one to open it.</p>
  </div>`;
  for (const col of $$('.pj-col', el)) $('.pj-cards', col).append(...inCol(col.dataset.col).map(ckCard));
  const fa = $('#ckadd', el), title = () => fa.title.value.trim();
  fa.onsubmit = (e) => { e.preventDefault(); if (!canEdit()) return; openChecklist(ws.addChecklist({ title: title() || 'New checklist', part: null }).id); };
  $('#ckdiag', el).onclick = () => { if (canEdit()) newTroubleshooting({ title: title() || 'Troubleshooting', part: null }); };
  $('#ckq', el).oninput = debounce((e) => { t.q = e.target.value; renderCkBoard(el, t); const f = $('#ckq', el); f.focus(); f.setSelectionRange(99, 99); }, 250);
  $('#ckgroup', el).onchange = (e) => { store.set('ckGroup', e.target.value); renderCkBoard(el, t); };
  $('#cksort', el).onchange = (e) => { store.set('ckSortBy', e.target.value); renderCkBoard(el, t); };
  $('#ckdone', el).onchange = (e) => { t.showDone = e.target.checked; renderCkBoard(el, t); };
  boardDrag(el, 'text/x-checklist', (id, k, before) => {
    const c = ws.checklist(id);
    if (!c || !canEdit()) return;
    if (keyOf(c) !== k) {
      if (group === 'project') ws.updateChecklist(id, { project: k || null });
      else if (group === 'part') ws.updateChecklist(id, { part: k || null });
      else return toast(group === 'status' ? 'Its status follows its ticks / answers: open it to change them' : "A checklist can't turn into a troubleshooting chart (or back)");
    }
    if (sortBy !== 'manual') {
      for (const [ck] of cols) inCol(ck).forEach((x, n) => { if (x.rank !== n) touch(x, { rank: n }); });
      store.set('ckSortBy', 'manual');
      toast('Sort is now My order: the board keeps the order you drag');
    }
    // the hand-made order is shared by every grouping: rank the cards of the column it lands in
    const into = all.filter(x => x.id === id || keyOf(x) === k).map((x, i) => [x, i]).sort(([a, i], [b, j]) => rk(a) - rk(b) || i - j).map(([x]) => x);
    rankInto(into, id, before, (x, f) => touch(ws.checklist(x), f));
    ws.updateChecklist(id, {});
    renderCkBoard(el, t);
  });
}
function ckCard(c) {
  const s = ckSum(c), d = isDiag(c), st = ckStatus(c), pj = c.project && ws.project(c.project);
  const el = h(`<div class="pj-card ck-card st-${st}" draggable="${canEdit()}" data-id="${esc(c.id)}">
    <div class="t">${ic(d ? 'diag' : 'checklists')}${esc(c.title || '(untitled)')}</div>
    ${d && c.symptom ? `<div class="g">${esc(c.symptom.split('\n')[0].slice(0, 140))}</div>` : ''}
    <div class="progress"><div style="width:${s.pct * 100}%"></div></div>
    <div class="m"><span class="${st === 'done' ? 'ck-done' : ''}">${esc(s.text.slice(0, 80))}</span>${pj ? `<span>${ic('projects')}${esc(pj.title || '(untitled)')}</span>` : ''}<span>${esc(timeAgo(c.updated))}</span></div>
    ${c.part ? `<div class="chips" style="margin-top:5px"><span class="chip-x part" style="padding-right:7px">${esc(pname(c.part))}</span></div>` : ''}
  </div>`);
  el.ondragstart = (e) => { e.dataTransfer.setData('text/x-checklist', c.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); };
  el.ondragend = () => el.classList.remove('dragging');
  el.onclick = () => openChecklist(c.id);
  return el;
}
function renderChecklist(el, t) {
  const c = ws.checklist(t.cid);
  if (!c) { el.innerHTML = '<div class="doc"><h1>Checklist deleted</h1></div>'; return; }
  if (isDiag(c)) return renderDiag(el, t, c);
  const done = c.items.filter(i => i.done).length;
  el.innerHTML = `<div class="ck">
    <div class="row" style="flex-wrap:nowrap"><input class="title" value="${esc(c.title)}"><button class="btn" id="clog" title="Add this job to the car's service history">Log in history</button><button class="btn" id="cprint" title="A printable sheet with the steps, parts and notes">Print</button><button class="btn danger" id="cdel">Delete</button></div>
    <div class="row small" style="margin-top:6px">
      <span>Part</span><span id="cpart" class="ck-part"></span>
      <span>Project</span><select id="cproj" class="field" style="width:auto;max-width:200px"><option value="">— none —</option>${ws.projects.map(pj => `<option value="${esc(pj.id)}" ${c.project === pj.id ? 'selected' : ''}>${esc(pj.title)}</option>`).join('')}</select>
      ${c.src ? `<a href="#" id="csrc">source procedure</a>` : ''}
      <span class="spacer"></span><span>${done}/${c.items.length} done</span><button class="hbtn" id="cclear">Uncheck all</button>
    </div>
    <div class="progress"><div style="width:${c.items.length ? done / c.items.length * 100 : 0}%"></div></div>
    <div id="citems"></div>
    <div class="ck-add"><input class="field" id="cnew" placeholder="Add a step and press Enter…" style="height:24px"><button class="btn primary" id="cadd" style="height:24px">Add</button></div>
    <div class="small" style="margin-top:12px">Click a step to edit it. Paste several lines to add several steps.</div></div>`;
  $('.title', el).oninput = debounce(e => ws.updateChecklist(c.id, { title: e.target.value }), 300);
  $('#cpart', el).replaceWith(partPicker({ value: c.part || '', placeholder: '— none — type to search', onChange: (id) => ws.updateChecklist(c.id, { part: id || null }) }));
  $('#cproj', el).onchange = (e) => ws.updateChecklist(c.id, { project: e.target.value || null });
  $('#cdel', el).onclick = () => { ws.deleteChecklist(c.id); closeTab(t.id); trashed(c.id, `Checklist “${c.title}”`); };
  $('#clog', el).onclick = () => {
    const done = c.items.filter(i => i.done);
    openHistory({ draft: { title: c.title, parts: c.part ? [c.part] : [], by: 'me', status: done.length === c.items.length && c.items.length ? 'done' : 'in-progress',
      notes: done.length ? 'Done:\n' + done.map(i => '- ' + i.text).join('\n') : '', refs: { checklist: c.id } } });
  };
  $('#cclear', el).onclick = () => { c.items.forEach(i => (i.done = false)); ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
  $('#cprint', el).onclick = () => jobSheetDialog(checklistSheet(c));
  const src = $('#csrc', el);
  if (src) src.onclick = (e) => { e.preventDefault(); openPage(c.src.m, c.src.p, c.title); };
  const list = $('#citems', el);
  c.items.forEach((it, i) => {
    const row = h(`<div class="ck-item ${it.done ? 'done' : ''}"><span class="ck-grip" title="Drag to move this step">⠿</span><input type="checkbox" ${it.done ? 'checked' : ''}><div class="txt" contenteditable="true">${esc(it.text)}</div>
      <div class="tools"><button class="hbtn" data-a="photo" title="Add a photo of this step">${I.camera}</button><button class="hbtn" data-a="up">↑</button><button class="hbtn" data-a="down">↓</button><button class="hbtn" data-a="del">✕</button></div></div>`);
    $('input', row).onchange = (e) => { it.done = e.target.checked; ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
    $('.txt', row).oninput = debounce(e => { it.text = e.target.innerText; ws.updateChecklist(c.id, {}); }, 300);
    $('[data-a=up]', row).onclick = () => { if (i > 0) { [c.items[i - 1], c.items[i]] = [c.items[i], c.items[i - 1]]; ws.updateChecklist(c.id, {}); renderChecklist(el, t); } };
    $('[data-a=down]', row).onclick = () => { if (i < c.items.length - 1) { [c.items[i + 1], c.items[i]] = [c.items[i], c.items[i + 1]]; ws.updateChecklist(c.id, {}); renderChecklist(el, t); } };
    $('[data-a=del]', row).onclick = () => { c.items.splice(i, 1); ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
    $('[data-a=photo]', row).onclick = () => pickImages(async (files) => { toast('Adding photos…'); if (await addPhotosTo({ checklist: c.id, step: it.id }, files)) renderChecklist(el, t); });
    // drag by the grip to move a step (the row is only draggable while the grip is held, so selecting text still works)
    $('.ck-grip', row).onmousedown = () => { row.draggable = true; };
    row.onmouseup = () => { row.draggable = false; };
    row.ondragstart = (e) => { e.dataTransfer.setData('text/x-step', it.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); };
    row.ondragend = () => { row.draggable = false; row.classList.remove('dragging'); };
    row.ondragover = (e) => {
      if (!e.dataTransfer.types.includes('text/x-step')) return;
      e.preventDefault();
      const r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
      row.classList.toggle('drop-below', below); row.classList.toggle('drop-above', !below);
    };
    row.ondragleave = () => row.classList.remove('drop-above', 'drop-below');
    row.ondrop = (e) => {
      e.preventDefault();
      const below = row.classList.contains('drop-below');
      row.classList.remove('drop-above', 'drop-below');
      const from = c.items.findIndex(x => x.id === e.dataTransfer.getData('text/x-step'));
      if (from < 0 || c.items[from] === it) return;
      const [moved] = c.items.splice(from, 1);
      c.items.splice(c.items.indexOf(it) + (below ? 1 : 0), 0, moved);
      ws.updateChecklist(c.id, {}); renderChecklist(el, t);
    };
    list.append(row);
    if (ws.photosFor({ checklist: c.id, step: it.id }).length) list.append(photoStrip({ checklist: c.id, step: it.id }, { compact: true }));
  });
  const add = () => {
    $('#cnew', el).value.split('\n').map(s => s.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim()).filter(Boolean).forEach(s => c.items.push({ id: Math.random().toString(36).slice(2), text: s, done: false }));
    ws.updateChecklist(c.id, {});
    renderChecklist(el, t);
    setTimeout(() => $('#cnew', el)?.focus(), 0);
  };
  $('#cadd', el).onclick = add;
  $('#cnew', el).onkeydown = (e) => { if (e.key === 'Enter') add(); };
  $('#cnew', el).onpaste = (e) => { const tx = e.clipboardData.getData('text'); if (tx.includes('\n')) { e.preventDefault(); $('#cnew', el).value = tx; add(); } };
}

// ================================================================ troubleshooting: flowchart + suspect list (diag.js)
// t.sel = the selected box (edited in the panel beside the chart). Box kinds: check (answers), action (something you do, then
// on), group (several checks in one place, each OK / Bad) and possible cause. Click the answer you got on a check's line, tick an
// action done, mark a group's checks OK / Bad: the lines the answers lead down light up, the rest fade, and causes down faded
// lines count as ruled out. Boxes can be dragged: onto a box = hang it under that box; onto a line's label = put it in that
// line (moving just that step in the timeline); onto Start = make it the first step. The panel's Move menu does the same.
const DG_NEW = { test: 'Next check', action: 'Next action', group: 'Group of checks', cause: 'Possible cause' };
const DG_TEXT = { test: 'What to check', action: 'What to do', group: 'Where (several checks in one place)', cause: 'What it could be' };
const DG_HOLD = { test: 'e.g. Fuse #12 (instrument lamps) OK?', action: 'e.g. Take the cluster out of the dash', group: 'e.g. Fuse & relay panel (under the dash cover)', cause: 'e.g. Bad relay' };
const SHOP_ST = [['need', 'To buy'], ['ordered', 'Ordered'], ['have', 'Have it']];
// shopping items linked to a possible cause or an action (n.shop = shopping ids; ones deleted from the list are skipped)
const nodeShop = (n) => (n?.shop || []).map(id => ws.shopping.find(x => x.id === id)).filter(Boolean);
const shopAvail = (n) => ws.shopping.filter(x => !(n?.shop || []).includes(x.id))
  .sort((a, b) => (a.status === 'have') - (b.status === 'have') || String(a.name).localeCompare(String(b.name)));
// short badge for a cause's / action's linked parts: "[cart] Lamp relay $14.07" / "[cart] 3 parts $52.10 · 1 have"
function shopBadge(n) {
  const xs = nodeShop(n);
  if (!xs.length) return '';
  const sum = xs.reduce((a, x) => a + money(x.price) * (+x.qty || 1), 0), have = xs.filter(x => x.status === 'have').length;
  const st = have === xs.length ? 'have' : xs.some(x => x.status === 'need') ? 'need' : 'ordered';
  const what = xs.length === 1 ? (xs[0].name || 'Part').slice(0, 28) : `${xs.length} ${xs.every(x => (x.kind || 'part') === 'part') ? 'parts' : xs.every(x => x.kind === 'tool') ? 'tools' : 'items'}`;
  const tail = xs.length === 1 ? (st !== 'need' ? ' · ' + SHOP_ST.find(([k]) => k === st)[1].toLowerCase() : '') : have ? ` · ${have} have` : '';
  return `<span class="dg-buy b-${st}" title="${esc(xs.map(x => `${x.name || 'Part'}${x.price ? ' ' + x.price : ''} (${SHOP_ST.find(([k]) => k === x.status)?.[1] || x.status})`).join('\n'))}">${ic('shopping')}${esc(what)}${sum ? ' ' + fmtMoney(sum) : ''}${esc(tail)}</span>`;
}
function renderDiag(el, t, c) {
  const ro = !canEdit();
  const root = rootOf(c);
  if (!byId(c, t.sel)) t.sel = root?.id || null;
  const sel = byId(c, t.sel);
  const S = suspects(c), sum = diagSummary(c), stOf = new Map(S.map(s => [s.n.id, s]));
  const stLabel = (s) => s.st ? DSTATUS[s.st] + (s.auto ? ' · by the answers' : '') : 'Untested';
  const ord = (p) => (k) => (p.type === 'group' && k.via ? (p.checks || []).findIndex(x => x.id === k.via) : 999);
  const kidsOf = (n) => n.type === 'cause' ? [] : kids(c, n.id).sort((a, b) => ord(n)(a) - ord(n)(b));
  const box = (n) => {
    const s = stOf.get(n.id);
    const cls = n.type + (n.type === 'cause' ? ' st-' + (s.st || 'open') : '') + (n.type === 'action' && n.done ? ' done' : '') + (t.sel === n.id ? ' sel' : '');
    const body = n.type === 'action' ? `<button class="dg-done${n.done ? ' on' : ''}" data-done="${esc(n.id)}" title="${n.done ? 'Not done after all' : 'Tick it once it\'s done'}">${n.done ? '✓ Done' : '○ Done?'}</button>`
      : n.type === 'group' ? `<div class="dg-subs">${(n.checks || []).map(x => `<div class="dg-subrow r-${esc(x.res || 'open')}" data-sub="${esc(n.id)}:${esc(x.id)}"><span class="grow">${esc(x.text) || '<span class="faint">(empty)</span>'}</span><button data-res="ok" title="It's fine">OK</button><button data-res="bad" title="It's bad">Bad</button></div>`).join('') || '<div class="faint">No checks yet: add them in the panel.</div>'}</div>`
      : '';
    return `<div class="dg-n ${esc(cls)}" data-n="${esc(n.id)}" draggable="${ro ? 'false' : 'true'}">
      <span class="dg-k">${n === root ? 'First: ' : ''}${esc(KINDS[n.type] || n.type)}</span>
      <div class="dg-t">${esc(n.text) || '<span class="faint">(empty)</span>'}</div>
      ${n.notes ? `<div class="dg-note">${esc(n.notes.slice(0, 160))}</div>` : ''}${body}
      ${n.type === 'cause' || n.type === 'action' ? shopBadge(n) : ''}${s ? `<span class="dg-st">${esc(stLabel(s))}</span>` : ''}</div>`;
  };
  const pill = (p, k) => {
    const e = edge(c, p, k), lb = esc(edgeLabel(c, p, k)), line = `data-line="${esc(p.id)}:${esc(k.id)}"`;
    if (p.type === 'test') return `<button class="dg-a" ${line} data-pick="${esc(p.id)}:${esc(k.id)}" title="${e === 'on' ? 'Undo this answer' : 'Pick this answer: it is what you got'}">${lb}</button>`;
    if (p.type === 'action') return `<button class="dg-a" ${line} data-done="${esc(p.id)}" title="${p.done ? 'Not done after all' : 'Done: carry on'}">${lb}</button>`;
    return `<span class="dg-a auto" ${line} title="Follows from the group's checks (OK / Bad)">${lb}</span>`;
  };
  const tree = (n, depth) => {
    const ks = depth < 60 ? kidsOf(n) : [];
    return box(n) + (ks.length ? `<ul>${ks.map(k => `<li class="${{ on: 'on', off: 'off' }[edge(c, n, k)] || ''}">${pill(n, k)}${tree(k, depth + 1)}</li>`).join('')}</ul>` : '');
  };
  const free = loose(c);
  const inChart = c.nodes.filter(n => n.parent || n === root);
  const short = (n) => esc((n.text || '(empty)').slice(0, 48));
  const moveMenu = () => {
    if (!sel) return '';
    const before = sel.type === 'cause' ? [] : inChart.filter(y => y !== sel && y.parent && y.parent !== sel.id);
    const under = inChart.filter(x => x !== sel && x.type !== 'cause');
    return `<select class="field" data-a="move"><option value="">Move it…</option>
      ${sel.type !== 'cause' && sel !== root ? `<option value="start">First, before “${short(root)}”</option>` : ''}
      ${before.length ? `<optgroup label="Into the line, just before">${before.map(y => `<option value="line:${esc(y.parent)}:${esc(y.id)}">${short(y)}</option>`).join('')}</optgroup>` : ''}
      <optgroup label="Under (as another answer / way on)">${under.map(x => `<option value="under:${esc(x.id)}">${short(x)}</option>${x.type === 'group' ? (x.checks || []).map(g => `<option value="under:${esc(x.id)}:${esc(g.id)}">${short(x)} › when “${esc((g.text || '?').slice(0, 30))}” is bad</option>`).join('') : ''}`).join('')}</optgroup></select>`;
  };
  const addForm = (p) => `<form class="dg-addans" autocomplete="off"><input class="field" name="label" placeholder="${p.type === 'test' ? 'Answer: Yes / 0 V / Blown' : p.type === 'action' ? 'Then' : 'All OK'}"><select class="field" name="to">
      <option value="test">→ check</option><option value="action">→ action</option><option value="group">→ group of checks</option><option value="cause">→ possible cause</option>
      ${free.map(f => `<option value="${esc(f.id)}">→ ${esc(f.text || '(empty)')}</option>`).join('')}</select>
      <input class="field" name="text" placeholder="What comes next"><button class="btn sm primary">Add</button></form>`;
  const kidRow = (p, k) => `<div class="dg-ans${edge(c, p, k) === 'on' ? ' on' : ''}" ${p.type === 'test' ? `data-pick="${esc(p.id)}:${esc(k.id)}"` : `data-go="${esc(k.id)}"`}><span class="dg-radio"></span><b>${esc(edgeLabel(c, p, k))}</b><span class="faint">→ ${esc(k.text || DG_NEW[k.type])}</span></div>`;
  const inspector = () => {
    if (!sel) return '';
    const ty = sel.type, ks = kidsOf(sel), s = stOf.get(sel.id), par = byId(c, sel.parent);
    const types = Object.entries(KINDS).filter(([k]) => !(sel === root && k === 'cause'));
    return `<div class="dg-insp">
      <div class="row" style="flex-wrap:wrap;gap:4px"><b>${esc(KINDS[ty])}</b><span class="spacer"></span>
        <span class="grp">${types.map(([k, v]) => `<button class="btn sm${ty === k ? ' on' : ''}" data-ty="${k}" ${k === 'cause' && ks.length ? 'disabled title="Take what\'s under it away first"' : `title="${esc(v)}"`}>${{ test: 'Check', action: 'Action', group: 'Group', cause: 'Cause' }[k]}</button>`).join('')}</span></div>
      ${par?.type === 'group' ? `<label>Comes from (in “${esc(par.text || '?')}”)<select class="field" data-i="via"><option value="">All OK: the way on</option>${(par.checks || []).map(g => `<option value="${esc(g.id)}" ${sel.via === g.id ? 'selected' : ''}>“${esc(g.text || '?')}” is bad</option>`).join('')}</select></label>` : ''}
      ${par && !(par.type === 'group' && sel.via) ? `<label>${par.type === 'test' ? 'Answer that leads here' : 'Label on the line'} (from “${esc(par.text || '?')}”)<input class="field" data-i="label" value="${esc(sel.label)}" placeholder="${par.type === 'test' ? 'Yes, No, 0 V, Blown…' : par.type === 'action' ? 'Then' : 'All OK'}"></label>` : ''}
      <label>${DG_TEXT[ty]}<input class="field" data-i="text" value="${esc(sel.text)}" placeholder="${DG_HOLD[ty]}"></label>
      <label>Notes<textarea class="field" data-i="notes" data-size="dg-notes" rows="3" placeholder="${ty === 'cause' ? 'Why, part number, how it was fixed…' : 'How to do it, what you measured, the manual page…'}">${esc(sel.notes)}</textarea></label>
      ${ty === 'test' ? `<div class="dg-sub">Answers ${ks.length ? '<span class="faint">click the one you got</span>' : ''}</div>
        ${ks.map(k => kidRow(sel, k)).join('')}${addForm(sel)}${ks.length ? '' : '<button class="btn sm" data-a="yn">+ Yes / No</button>'}` : ''}
      ${ty === 'action' ? `<label class="dg-chk"><input type="checkbox" data-a="adone" ${sel.done ? 'checked' : ''}> Done</label>
        ${partsSec()}
        <div class="dg-sub">Then</div>${ks.map(k => kidRow(sel, k)).join('')}${addForm(sel)}` : ''}
      ${ty === 'group' ? `<div class="dg-sub">Checks done here <span class="faint">OK / Bad</span></div>
        ${(sel.checks || []).map(g => `<div class="dg-gc"><input class="field" data-gc="${esc(g.id)}" value="${esc(g.text)}" placeholder="What to check"><span class="grp"><button class="btn sm${g.res === 'ok' ? ' on' : ''}" data-gres="${esc(g.id)}:ok">OK</button><button class="btn sm${g.res === 'bad' ? ' on bad' : ''}" data-gres="${esc(g.id)}:bad">Bad</button></span><button class="hbtn" data-gcause="${esc(g.id)}" title="Add what it means when this is bad">+ cause</button><button class="hbtn" data-gdel="${esc(g.id)}" title="Remove this check">✕</button></div>`).join('')}
        <form class="ck-add dg-addgc" autocomplete="off" style="margin-top:2px"><input class="field" name="text" placeholder="Add a check here, e.g. Lamp relay clicks"><button class="btn sm primary">Add</button></form>
        <div class="dg-sub">When they're all OK</div>${ks.filter(k => !k.via).map(k => kidRow(sel, k)).join('')}${addForm(sel)}` : ''}
      ${ty === 'cause' ? `<div class="dg-sub">Status${s?.auto && s.st ? ` <span class="faint">now ${esc(DSTATUS[s.st])} by the answers</span>` : ''}</div>
        <div class="grp">${Object.entries(DSTATUS).map(([k, v]) => `<button class="btn sm${(sel.status || '') === k ? ' on' : ''}" data-cst="${k}">${k ? v : 'Auto'}</button>`).join('')}</div>
        ${partsSec()}` : ''}
      <div class="dg-foot">${moveMenu()}${sel === root ? '' : `<button class="btn sm danger" data-a="delnode" ${ks.length ? 'title="Delete this box and everything under it"' : ''}>Delete${ks.length ? ' with what\'s under it' : ''}</button>`}</div>
    </div>`;
  };
  // parts and tools for a cause (what fixes it) or an action (what it takes: a trim tool, new clips…): linked shopping items
  const partsSec = () => {
    const act = sel.type === 'action';
    return `<label><span>Car part <span class="faint">${act ? "it's done on" : "it's in"} (new parts to get are filed under it)</span></span><span id="dg-cpart"></span></label>
        <div class="dg-sub">${act ? 'Parts &amp; tools for it' : 'Parts to get'} <span class="faint">on the shopping list</span></div>
        ${nodeShop(sel).map(x => `<div class="dg-shop"><span class="grow" data-openshop title="Open the shopping list">${ic('shopping')}${esc(x.name || '(unnamed)')}<small>${[x.price, (+x.qty || 1) > 1 ? '×' + x.qty : '', x.source].filter(Boolean).map(esc).join(' · ')}</small></span>
          <select class="field" data-shst="${esc(x.id)}">${SHOP_ST.map(([k, v]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <button class="hbtn" data-unshop="${esc(x.id)}" title="Unlink it (it stays on the shopping list)">✕</button></div>`).join('')}
        ${shopAvail(sel).length ? `<select class="field" data-a="linkshop"><option value="">Link one already on the shopping list…</option>${shopAvail(sel).map(x => `<option value="${esc(x.id)}">${esc(x.name || '(unnamed)')}${x.price ? ' · ' + esc(x.price) : ''} (${esc(SHOP_ST.find(([k]) => k === x.status)?.[1] || x.status)})</option>`).join('')}</select>` : ''}
        <form class="ck-add dg-addshop" autocomplete="off" style="margin-top:2px"><input class="field" name="name" placeholder="${act ? 'Add a part or tool, e.g. Trim panel tool' : 'Add a part to get'}, or paste a link"><select class="field" name="kind" title="Part, tool or supply"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select><input class="field" name="price" placeholder="$" style="width:64px"><button class="btn sm primary">Add</button></form>`;
  };
  const scroll = [$('.dg-flow', el)?.scrollLeft || 0, $('.dg-flow', el)?.scrollTop || 0];
  el.innerHTML = `<div class="ck dg">
    <div class="row" style="flex-wrap:nowrap"><input class="title" value="${esc(c.title)}"><button class="btn" id="clog" title="Add this job to the car's service history, with the answers and what you found">Log in history</button><button class="btn danger" id="cdel">Delete</button></div>
    <div class="row small" style="margin-top:6px">
      <span>Part</span><span id="cpart" class="ck-part"></span>
      <span>Project</span><select id="cproj" class="field" style="width:auto;max-width:200px"><option value="">— none —</option>${ws.projects.map(pj => `<option value="${esc(pj.id)}" ${c.project === pj.id ? 'selected' : ''}>${esc(pj.title)}</option>`).join('')}</select>
      <span class="spacer"></span><span>${esc(sum.text)}</span><button class="hbtn" id="dg-reset" title="Forget every answer, tick and status (the flowchart stays)">Clear answers</button>
    </div>
    <label class="dg-sym">Symptom: what's wrong<textarea class="field" id="dg-sym" data-size="dg-sym" rows="2" placeholder="e.g. Cluster backlight dead; gauges work, dimmer does nothing">${esc(c.symptom || '')}</textarea></label>
    <div class="progress"><div style="width:${sum.pct * 100}%"></div></div>
    <div class="dg-wrap">
      <div class="dg-flow">${root ? `<div class="dg-start" title="Drop a box here to make it the first step">Start</div><ul class="dg-root"><li>${tree(root, 0)}</li></ul>` : ''}</div>
      <div class="dg-side">${inspector()}
        <div class="dg-sub">Possible causes <span class="faint">${S.length}</span></div>
        ${S.map(s => `<div class="dg-s st-${esc(s.st || 'open')}${t.sel === s.n.id ? ' sel' : ''}" data-n="${esc(s.n.id)}" draggable="${ro ? 'false' : 'true'}"><span class="dg-dot"></span>
          <span class="grow" title="${esc(pathText(c, s.n))}">${esc(s.n.text) || '<span class="faint">(empty)</span>'}<small>${s.n.parent ? esc(pathText(c, s.n).split(' › ').pop()) : 'not in the chart yet: drag it onto a box (or a group\'s check)'}</small>${shopBadge(s.n)}</span>
          <select class="field" data-sst="${esc(s.n.id)}">${Object.entries(DSTATUS).map(([k, v]) => `<option value="${k}" ${(s.n.status || '') === k ? 'selected' : ''}>${k ? v : s.auto && s.st ? DSTATUS[s.st] + ' (auto)' : 'Untested'}</option>`).join('')}</select></div>`).join('') || '<div class="empty">None yet. List what it could be here, then drag each onto the check that proves it.</div>'}
        <form class="ck-add" id="dg-newc" autocomplete="off"><input class="field" name="text" placeholder="Add a possible cause, e.g. Bad dimmer switch"><button class="btn sm primary">Add</button></form>
      </div>
    </div>
    <div class="small" style="margin-top:12px">Boxes: <b>check</b> (answers lead on), <b>action</b> (something you do to get at things, then on), <b>group</b> (several checks in one place, each OK / Bad) and <b>possible cause</b>. Click a box to edit it beside the chart. As you go, click the answer you got on the line under a check, tick actions done and mark a group's checks: those lines light up and the causes on the others are ruled out.
      <b>Drag</b> a box onto another box to hang it under it, onto a line's label to put that step there in the order (what came after it closes up), or onto Start to do it first. On a phone use Move it… in the box's panel.</div></div>`;
  // keep the chart where you scrolled it (per tab); the first time, centre it on the first box
  const flow = $('.dg-flow', el);
  if (t.dgScroll) [flow.scrollLeft, flow.scrollTop] = t.dgScroll;
  else if (scroll[0] || scroll[1]) [flow.scrollLeft, flow.scrollTop] = scroll;
  else { const rb = $('.dg-root > li > .dg-n', flow); if (rb) flow.scrollLeft = rb.offsetLeft + rb.offsetWidth / 2 - flow.clientWidth / 2; }
  flow.onscroll = () => { t.dgScroll = [flow.scrollLeft, flow.scrollTop]; };
  const rr = () => renderChecklist(el, t);
  const save = () => ws.updateChecklist(c.id, {});
  const change = (fn) => (e) => { e?.stopPropagation?.(); if (ro) return; fn(e); save(); rr(); };
  $('.title', el).oninput = debounce(e => ws.updateChecklist(c.id, { title: e.target.value }), 300);
  $('#cpart', el).replaceWith(partPicker({ value: c.part || '', placeholder: '— none — type to search', onChange: (id) => ws.updateChecklist(c.id, { part: id || null }) }));
  $('#cproj', el).onchange = (e) => ws.updateChecklist(c.id, { project: e.target.value || null });
  $('#cdel', el).onclick = () => { ws.deleteChecklist(c.id); closeTab(t.id); trashed(c.id, `“${c.title}”`); };
  $('#dg-sym', el).onchange = (e) => ws.updateChecklist(c.id, { symptom: e.target.value });
  $('#clog', el).onclick = () => openHistory({ draft: { title: c.title, parts: c.part ? [c.part] : [], by: 'me', kind: 'repair', status: sum.found.length ? 'done' : 'in-progress',
    notes: [c.symptom ? 'Symptom: ' + c.symptom : '', diagText(c, n => nodeShop(n).map(x => x.name + (x.price ? ' ' + x.price : '')))].filter(Boolean).join('\n\n'), refs: { checklist: c.id }, ...(c.project ? { project: c.project } : {}) } });
  $('#dg-reset', el).onclick = () => {
    if (!confirm('Forget every answer, tick and cause status? The boxes stay.')) return;
    c.nodes.forEach(n => { n.pick = null; n.status = ''; n.done = false; (n.checks || []).forEach(g => { g.res = ''; }); });
    save(); rr();
  };
  const select = (id) => { t.sel = id; rr(); $(`.dg-flow .dg-n[data-n="${CSS.escape(id)}"]`, el)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  $$('[data-n]', el).forEach(b => b.onclick = (e) => { if (!e.target.closest('select, button, input')) select(b.dataset.n); });
  $$('[data-go]', el).forEach(b => b.onclick = () => select(b.dataset.go));
  // answers, ticks and OK / Bad (in the chart and the panel)
  $$('[data-pick]', el).forEach(b => b.onclick = change(() => {
    const [tid, kid] = b.dataset.pick.split(':'), tn = byId(c, tid);
    if (tn) tn.pick = tn.pick === kid ? null : kid;
  }));
  $$('[data-done]', el).forEach(b => b.onclick = change(() => { const n = byId(c, b.dataset.done); if (n) n.done = !n.done; }));
  $$('[data-sub] [data-res]', el).forEach(b => b.onclick = change(() => {
    const [gid, sid] = b.closest('[data-sub]').dataset.sub.split(':'), g = (byId(c, gid)?.checks || []).find(x => x.id === sid);
    if (g) g.res = g.res === b.dataset.res ? '' : b.dataset.res;
  }));
  $$('[data-sst]', el).forEach(s => s.onchange = change(() => { const n = byId(c, s.dataset.sst); if (n) n.status = s.value; }));
  $('#dg-newc', el).onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text || ro) return;
    c.nodes.push(diagNode({ type: 'cause', text }));
    save(); rr();
    $('#dg-newc input', el)?.focus();
  };
  // ---- drag and drop: boxes in the chart and suspects in the list; targets = boxes, a group's checks, line labels, Start
  let dragId = null;
  const tried = new Map();
  const canGo = (to) => {
    const k = JSON.stringify(to);
    if (!tried.has(k)) { const copy = { nodes: JSON.parse(JSON.stringify(c.nodes)), root: c.root }; tried.set(k, moveNode(copy, dragId, to)); }
    return tried.get(k);
  };
  const target = (x) => {
    const sub = x.closest?.('[data-sub]');
    if (sub) { const [g, s] = sub.dataset.sub.split(':'); return { el: sub, to: { kind: 'under', id: g, via: s } }; }
    const ln = x.closest?.('[data-line]');
    if (ln) { const [p, k] = ln.dataset.line.split(':'); return { el: ln, to: { kind: 'line', parent: p, child: k } }; }
    const st = x.closest?.('.dg-start');
    if (st) return { el: st, to: { kind: 'start' } };
    const bx = x.closest?.('.dg-flow .dg-n');
    if (bx) return { el: bx, to: { kind: 'under', id: bx.dataset.n } };
    return null;
  };
  const unmark = (keep) => $$('.drop-ok', el).forEach(x => { if (x !== keep) x.classList.remove('drop-ok'); });
  $$('[data-n][draggable=true]', el).forEach(b => {
    b.ondragstart = (e) => {
      dragId = b.dataset.n; tried.clear();
      e.dataTransfer.setData('text/x-diag', dragId);
      e.dataTransfer.effectAllowed = 'move';
      b.classList.add('dragging'); flow.classList.add('dragging-on');
    };
    b.ondragend = () => { dragId = null; b.classList.remove('dragging'); flow.classList.remove('dragging-on'); unmark(); };
  });
  flow.ondragover = (e) => {
    if (!dragId) return;
    const tg = target(e.target);
    unmark(tg?.el);
    if (!tg || !canGo(tg.to)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    tg.el.classList.add('drop-ok');
  };
  flow.ondragleave = (e) => { if (!flow.contains(e.relatedTarget)) unmark(); };
  flow.ondrop = (e) => {
    e.preventDefault();
    const tg = target(e.target), id = dragId;
    dragId = null;
    if (!id || !tg) return;
    if (moveNode(c, id, tg.to)) { t.sel = id; save(); } else toast("It can't go there");
    rr();
  };
  if (sel) {
    const ins = $('.dg-insp', el);
    const saveSoon = debounce(save, 400);
    // redraw (suspect list, paths) once you leave the panel, but not while you're typing in another field of the page
    // (redrawing would replace the field you just clicked into)
    const done = () => {
      save();
      setTimeout(() => { const a = document.activeElement; if (ins.isConnected && !ins.contains(a) && !(el.contains(a) && a.matches('input, textarea, select, [contenteditable]'))) rr(); }, 0);
    };
    const live = (k, inp) => {
      inp.oninput = () => {
        sel[k] = inp.value;
        if (k === 'text') {
          const tx = $(`.dg-flow .dg-n[data-n="${CSS.escape(sel.id)}"] .dg-t`, el); if (tx) tx.textContent = inp.value;
          const row = $(`.dg-s[data-n="${CSS.escape(sel.id)}"] .grow`, el); if (row?.firstChild?.nodeType === 3) row.firstChild.textContent = inp.value;
        }
        if (k === 'label') { const a = $(`.dg-flow .dg-a[data-line$=":${CSS.escape(sel.id)}"]`, el); if (a) a.textContent = inp.value || '?'; }
        saveSoon();
      };
      inp.onchange = done;
    };
    $$('[data-i]', ins).forEach(inp => {
      if (inp.dataset.i === 'notes') inp.onchange = () => { sel.notes = inp.value; done(); };
      else if (inp.dataset.i === 'via') inp.onchange = change(() => { sel.via = inp.value || null; if (!sel.via) sel.label = sel.label || 'All OK'; });
      else live(inp.dataset.i, inp);
    });
    $$('[data-ty]', ins).forEach(b => b.onclick = change(() => {
      const ty = b.dataset.ty;
      if (ty === sel.type || (ty === 'cause' && (kids(c, sel.id).length || sel === root))) return;
      if (sel.type === 'group') kids(c, sel.id).forEach(k => { if (k.via) { k.label = edgeLabel(c, sel, k).replace(/: bad$/, ' bad'); k.via = null; } });
      sel.type = ty;
      sel.pick = null;
      if (ty !== 'cause') sel.status = '';
      if (ty === 'group') sel.checks ||= [];
    }));
    const addKid = (label, to, text, via) => {
      const was = byId(c, to);
      const lb = via ? '' : label || newLabel(sel);
      if (was) { was.parent = sel.id; was.label = lb; was.via = via || null; return; }
      if (!DG_NEW[to]) return;
      c.nodes.push(diagNode({ type: to, text: text || DG_NEW[to], parent: sel.id, label: lb, ...(via ? { via } : {}), ...(to === 'group' ? { checks: [] } : {}) }));
    };
    $$('.dg-addans', ins).forEach(fa => fa.onsubmit = (e) => {
      e.preventDefault();
      if (ro) return;
      addKid(fa.label.value.trim(), fa.to.value, fa.text.value.trim());
      save(); rr();
      $('.dg-addans input', el)?.focus();
    });
    const act = (a, fn) => { const b = $(`[data-a=${a}]`, ins); if (b) b[b.tagName === 'SELECT' || b.type === 'checkbox' ? 'onchange' : 'onclick'] = fn; };
    act('yn', change(() => { addKid('Yes', 'test', ''); addKid('No', 'test', ''); }));
    act('adone', change(() => { sel.done = !sel.done; }));
    // parts for a possible cause: the car part, and shopping items (linked from the list or added here)
    const cp = $('#dg-cpart', ins);
    if (cp) cp.replaceWith(partPicker({ value: sel.part || '', placeholder: c.part ? `— same as the checklist (${pname(c.part)}) —` : '— none — type to search',
      onChange: (id) => { if (ro) return; sel.part = id || null; save(); } }));
    const linkShop = (id) => { const n = byId(ws.checklists.find(x => x.id === c.id) || c, sel.id); if (n && id && !(n.shop ||= []).includes(id)) n.shop.push(id); };
    act('linkshop', change((e) => linkShop(e.target.value)));
    $$('[data-unshop]', ins).forEach(b => b.onclick = change(() => { sel.shop = (sel.shop || []).filter(x => x !== b.dataset.unshop); }));
    $$('[data-shst]', ins).forEach(x => x.onchange = () => { if (ro) return; ws.updateShop(x.dataset.shst, { status: x.value }); rr(); });
    $$('[data-openshop]', ins).forEach(x => x.onclick = () => openShopping());
    const as = $('.dg-addshop', ins);
    if (as) as.onsubmit = async (e) => {
      e.preventDefault();
      const v = as.name.value.trim() || sel.text.trim(), price = as.price.value.trim();   // empty = the cause's own name
      if (!v || ro) return;
      const base = { kind: as.kind.value || 'part', part: sel.part || c.part || null, notes: [c.title, sel.text].filter(Boolean).join(': '), ...(c.project ? { project: c.project } : {}) };
      let f = { name: v, price };
      if (isLink(v)) {
        as.name.disabled = true;
        const r = await lookupLink(v);
        const ok = !(r.error || r.blocked || r.note);
        const g = ok ? linkFields(r, r.choices?.length === 1 ? r.choices[0] : null) : null;
        f = { ...(g?.kind && g.kind !== 'part' ? { kind: g.kind } : {}), name: g?.name || sel.text || 'Part', price: price || g?.price || '', url: cleanUrl(v), source: g?.source || sourceOf(v) || '',
          ...(g ? { pn: g.pn, img: g.img } : {}), ...(g?.notes ? { notes: base.notes + ' · ' + g.notes } : {}) };
        if (!ok) toast(r.note || (r.blocked ? 'That store blocks lookups: fill in the name and price on the shopping list' : 'Link: ' + r.error));
      }
      const it = ws.addShop({ ...base, ...f });
      linkShop(it.id);
      save(); rr();
      $('.dg-addshop [name=name]', el)?.focus();
    };
    act('move', (e) => {
      const v = e.target.value;
      if (!v || ro) return;
      const [k, a, b] = v.split(':');
      const to = k === 'start' ? { kind: 'start' } : k === 'line' ? { kind: 'line', parent: a, child: b } : { kind: 'under', id: a, via: b || null };
      if (moveNode(c, sel.id, to)) save(); else toast("It can't go there");
      rr();
    });
    act('delnode', () => {
      const n = kids(c, sel.id).length;
      if (n && !confirm(`Delete “${sel.text || 'this box'}” and everything under it?`)) return;
      const up = sel.parent;
      removeNode(c, sel.id);
      t.sel = up || rootOf(c)?.id;
      save(); rr();
    });
    $$('[data-cst]', ins).forEach(b => b.onclick = change(() => { sel.status = b.dataset.cst; }));
    // a group's checks
    const gOf = (id) => (sel.checks || []).find(x => x.id === id);
    $$('[data-gc]', ins).forEach(inp => {
      inp.oninput = () => {
        const g = gOf(inp.dataset.gc); if (!g) return;
        g.text = inp.value;
        const r = $(`.dg-flow [data-sub="${CSS.escape(sel.id + ':' + g.id)}"] .grow`, el); if (r) r.textContent = inp.value;
        saveSoon();
      };
      inp.onchange = done;
    });
    $$('[data-gres]', ins).forEach(b => b.onclick = change(() => { const [id, r] = b.dataset.gres.split(':'), g = gOf(id); if (g) g.res = g.res === r ? '' : r; }));
    $$('[data-gcause]', ins).forEach(b => b.onclick = change(() => { const g = gOf(b.dataset.gcause); if (g) addKid('', 'cause', g.text ? `${g.text}: bad` : '', g.id); }));
    $$('[data-gdel]', ins).forEach(b => b.onclick = change(() => dropSubCheck(c, sel, b.dataset.gdel)));
    const ag = $('.dg-addgc', ins);
    if (ag) ag.onsubmit = (e) => {
      e.preventDefault();
      const text = ag.text.value.trim();
      if (!text || ro) return;
      (sel.checks ||= []).push(subCheck(text));
      save(); rr();
      $('.dg-addgc input', el)?.focus();
    };
  }
  if (ro) $$('.dg-side input, .dg-side select, .dg-side textarea, .dg-side button, .dg-a, .dg-done, [data-res], #dg-sym, #dg-reset', el).forEach(x => { x.disabled = true; });
}

// ================================================================ service history
const BY = { me: 'Me', shop: 'Shop', dealer: 'Dealer', 'previous-owner': 'Previous owner', other: 'Other' };
const KIND = { maintenance: 'Maintenance', repair: 'Repair', upgrade: 'Upgrade / mod', inspection: 'Inspection', project: 'Project', other: 'Other' };
const STATUS = { done: 'Done', 'in-progress': 'In progress', planned: 'Planned' };
const fmtMiles = (m) => { const n = parseInt(String(m).replace(/[^0-9]/g, ''), 10); return isNaN(n) ? '' : n.toLocaleString() + ' mi'; };
const fmtDate = (d) => { if (!d) return 'no date'; const [y, m, dd] = d.split('-'); return new Date(+y, (+m || 1) - 1, +dd || 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: dd ? 'numeric' : undefined }); };
const fmtStamp = (iso) => new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function openHistory(opts = {}) {
  openTab({ id: 'history', type: 'history', title: 'Service history' });
  const t = state.tabs.find(x => x.id === 'history');
  t.draft = opts.draft || null;
  t.focus = opts.focus || null;
  if ('q' in opts) t.q = opts.q;
  renderDoc(t);
}

function leftHistory(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter jobs, shops, notes…" value="${esc(q)}"><button class="btn primary sm" id="hn">+ Log</button></div></div>
    <div class="lp-body"><div id="hdue"></div><div id="hlist"></div></div>`;
  $('#hn', el).onclick = () => openHistory({ draft: { parts: state.part ? [state.part] : [] } });
  const due = schedDue();
  const dueBox = $('#hdue', el);
  dueBox.innerHTML = `<div class="grp-h">${I.maint} Maintenance${due.length ? ` <span class="mt-count">${due.length} due</span>` : ''}</div>${due.slice(0, 5).map(({ x, s }) => `<div class="li li-col" data-sched="${esc(x.id)}"><span>${esc(x.title)} <span class="mt-st st-${esc(s.st)}">${esc(SCHED_ST[s.st])}</span></span><span class="sub">${esc(dueText(s))}</span></div>`).join('')}
    <div class="li li-col" data-sched=""><span class="sub">${ws.schedule.length ? `All ${ws.schedule.length} items ›` : 'Set up a maintenance schedule ›'}</span></div>`;
  $$('[data-sched]', dueBox).forEach(r => r.onclick = openMaint);
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#hlist', el);
    list.innerHTML = '';
    const items = ws.historySorted().filter(e => historyHit(e, f));
    if (!items.length) list.innerHTML = `<div class="empty">${ws.history.length ? 'Nothing matches.' : 'No history yet. Log past work from shops or previous owners (receipts, Carfax, records in the glovebox) and your own jobs as you do them.'}</div>`;
    let year = null;
    for (const e of items) {
      const y = (e.date || '').slice(0, 4) || 'Undated';
      if (y !== year) { list.append(h(`<div class="grp-h">${esc(y)}</div>`)); year = y; }
      const row = h(`<div class="li li-col"><span><span class="hdot ${esc(e.by)}"></span>${esc(e.title || '(untitled job)')}${e.status !== 'done' ? ` <span class="badge">${esc(STATUS[e.status])}</span>` : ''}</span>
        <span class="sub">${esc(fmtDate(e.date))}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · ${esc(BY[e.by] || e.by)}${e.who ? ' (' + esc(e.who) + ')' : ''}${e.cost ? ' · ' + esc(e.cost) : ''}</span></div>`);
      row.onclick = () => openHistory({ focus: e.id });
      list.append(row);
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

function partHistory(box, pid) {
  const items = ws.historySorted().filter(e => e.parts?.includes(pid));
  box.innerHTML = '';
  if (items.length) {
    const last = items.find(e => e.status === 'done');
    if (last) box.append(h(`<div class="small" style="margin-bottom:4px">Last done <b style="color:var(--text)">${esc(fmtDate(last.date))}</b>${last.mileage ? ' at ' + esc(fmtMiles(last.mileage)) : ''}${car.mileage && last.mileage ? ` (${(parseInt(String(car.mileage).replace(/\D/g, ''), 10) - parseInt(String(last.mileage).replace(/\D/g, ''), 10)).toLocaleString()} mi ago)` : ''}</div>`));
    const list = h(`<div class="mlist"></div>`);
    items.slice(0, 8).forEach(e => {
      const r = h(`<div class="mi"><span class="hdot ${esc(e.by)}"></span>${esc(e.title)}<small>${esc(fmtDate(e.date))}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · ${esc(BY[e.by])}${e.who ? ' (' + esc(e.who) + ')' : ''}${e.status !== 'done' ? ' · ' + esc(STATUS[e.status]) : ''}</small></div>`);
      r.onclick = () => openHistory({ focus: e.id });
      list.append(r);
    });
    box.append(list);
  } else box.append(h(`<div class="empty" style="padding:2px 2px 6px">No service logged for this part.</div>`));
  const b = h(`<div class="row"><button class="btn sm">+ Log a job on ${esc(pname(pid))}</button></div>`);
  $('button', b).onclick = () => openHistory({ draft: { parts: [pid], title: pname(pid) + ' – ' } });
  box.append(b);
}

// ---------------------------------------------------------------- service report files: photos / PDFs stored on the server
// (data/cars/<car>/files), their text read in the browser (scan.js) and kept on the history entry as `docs` so it's searchable:
// docs = [{ id, thumb (preview file id), view (JPEG copy of a HEIC photo, opened instead of it), name, type, size, kind, pages, text, scanned, note }]
// kind 'photo' = a job / part photo (attached as is, nothing read); otherwise (no kind) a scanned report
const fileUrl = (id) => `/api/cars/${encodeURIComponent(car.id)}/files/${encodeURIComponent(id)}`;
async function uploadFile(blob, name) {
  const r = await fetch(`/api/cars/${encodeURIComponent(car.id)}/files?name=${encodeURIComponent(name || 'scan')}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `upload failed (HTTP ${r.status})`);
  return j;
}
/** delete stored files of these docs (originals and previews) */
const dropFiles = (docs) => (docs || []).forEach(d => [d.id, d.thumb, d.view].filter(Boolean).forEach(id => fetch(fileUrl(id), { method: 'DELETE' }).catch(() => {})));
/** store the preview and the JPEG copy (HEIC) made for file f → { thumb, view } file ids */
async function storeExtras(f, made, pre, status) {
  let thumb = null, view = null;
  if (made.thumb) { try { thumb = (await uploadFile(made.thumb, `preview of ${f.name}.jpg`)).id; } catch { /* no preview */ } }
  if (made.copy) { status(`${pre}: saving a JPEG copy…`); try { view = (await uploadFile(made.copy, f.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg')).id; } catch { /* the original still opens in Safari */ } }
  return { thumb, view };
}
const filePrefix = (files, i, f) => (files.length > 1 ? `${i + 1} of ${files.length} · ${f.name}` : f.name);
/** store photos / PDFs of reports and read their text; status(text) shows progress. → docs */
async function scanFiles(files, status) {
  const docs = [];
  for (const [i, f] of [...files].entries()) {
    const pre = filePrefix(files, i, f);
    status(`${pre}: uploading…`);
    const meta = await uploadFile(f, f.name);   // the original first: it's kept even if reading it fails
    let read = { pages: [''], thumb: null, note: '' };
    try { read = await readDocument(f, (m) => status(`${pre} · ${m}`)); } catch (e) { read.note = `Couldn't read its text (${e.message || e}).`; }
    docs.push({ id: meta.id, ...(await storeExtras(f, read, pre, status)), name: meta.name, type: meta.type, size: meta.size, pages: read.pages.length,
      text: read.pages.join('\n\n— next page —\n\n').slice(0, 60000), scanned: new Date().toISOString(), note: read.note || '' });
  }
  return docs;
}
/** store job / part photos as they are (nothing is read, no fields change). → docs */
async function addPhotos(files, status) {
  const docs = [];
  for (const [i, f] of [...files].entries()) {
    const pre = filePrefix(files, i, f);
    status(`${pre}: uploading…`);
    const meta = await uploadFile(f, f.name);
    let made = { thumb: null, copy: null, note: '' };
    try { made = await preparePhoto(f, (m) => status(`${pre} · ${m}`)); } catch { /* attached without a preview */ }
    docs.push({ id: meta.id, ...(await storeExtras(f, made, pre, status)), name: meta.name, type: meta.type, size: meta.size, kind: 'photo',
      added: new Date().toISOString(), note: made.note || '' });
  }
  return docs;
}
// ---------------------------------------------------------------- Activity on a car (owner request 37)
// The server works out who added / changed / deleted what from each save (GET /api/cars/<id>/activity, newest first).
const ACT_KIND = { notes: ['notes', 'note'], checklists: ['checklists', 'checklist'], shopping: ['shopping', 'shopping item'], history: ['history', 'history entry'],
  projects: ['projects', 'project'], schedule: ['maint', 'maintenance item'], photos: ['camera', 'photo'] };
const ACT_VERB = { added: 'added', changed: 'changed', deleted: 'deleted', restored: 'put back' };
function actOpen(e) {
  if (e.action === 'deleted') return openTrash();
  if (e.kind === 'notes' && ws.note(e.id)) return openNote(e.id);
  if (e.kind === 'checklists' && ws.checklist(e.id)) return openChecklist(e.id);
  if (e.kind === 'history') return openHistory({ focus: e.id });
  if (e.kind === 'projects' && ws.project(e.id)) return openProject(e.id);
  if (e.kind === 'shopping') return openShopping();
  if (e.kind === 'schedule') return openMaint();
  if (e.kind === 'photos') { const x = ws.photos.find(y => y.id === e.id); if (x) photoViewer([x], 0); }
}
function actRows(list) {
  return list.map((e, i) => {
    const [icon, what] = ACT_KIND[e.kind] || ['page', e.kind];
    return `<div class="li li-col act-row" data-i="${i}"><span>${ic(icon)}<b style="font-weight:500">${esc(youOr(e.user))}</b> ${esc(ACT_VERB[e.action] || e.action)} ${esc(what)} <span class="act-t">${esc(e.title || '')}</span>${e.detail ? ` <span class="faint">(${esc(e.detail)})</span>` : ''}</span>
      <span class="sub">${esc(timeAgo(e.at))}${e.n > 1 ? ` · ${e.n} saves` : ''}</span></div>`;
  }).join('');
}
async function openActivity() {
  openModal(`Activity · ${esc(car.name)}`, '<div id="act-box"><span class="spinner"></span></div>');
  const box = $('#act-box');
  let list;
  try { list = await api(`/api/cars/${encodeURIComponent(car.id)}/activity?limit=300`); } catch (e) { box.innerHTML = `<p class="small">${esc(e.message)}</p>`; return; }
  const people = [...new Set(list.map(e => e.user))];
  let who = '';
  const draw = () => {
    const rows = list.filter(e => !who || e.user === who);
    box.innerHTML = `<div class="small" style="margin-bottom:6px">Who added, changed or deleted what on ${esc(car.name)} (the last ${list.length} changes; quick edits to the same thing are counted as one).</div>
      ${people.length > 1 ? `<div class="filters" style="margin-bottom:6px"><button class="btn sm ${who ? '' : 'primary'}" data-u="">Everyone</button>${people.map(u => `<button class="btn sm ${who === u ? 'primary' : ''}" data-u="${esc(u)}">${esc(youOr(u))}</button>`).join('')}</div>` : ''}
      <div class="mlist act-list">${rows.length ? actRows(rows) : '<div class="empty">Nothing yet. Changes show up here as people save them.</div>'}</div>`;
    $$('[data-u]', box).forEach(b => b.onclick = () => { who = b.dataset.u; draw(); });
    $$('.act-row', box).forEach(r => r.onclick = () => { closeModal(); actOpen(rows[+r.dataset.i]); });
  };
  draw();
}

// ---------------------------------------------------------------- Trash (owner request 37)
// Deleted notes, checklists, shopping items, history entries, projects, maintenance items and photos stay in ws.trash for
// TRASH_DAYS days (Garage › Trash). Files (history attachments, photos, photos of a note / checklist) are deleted only when
// the entry leaves the trash: Delete forever, Empty trash, or the purge of old entries when a car is opened.
const trashTitle = (x) => x.rec?.title || x.rec?.name || x.rec?.caption || (x.kind === 'photos' ? photoWhere(x.rec) : '') || '(untitled)';
function dropTrashFiles(entries) {
  for (const x of entries || []) {
    const r = x.rec || {};
    if (x.kind === 'history') dropFiles(r.docs);
    if (x.kind === 'photos') dropFiles([{ id: r.file, thumb: r.thumb, view: r.view }]);
    if (x.kind === 'notes') dropFiles(ws.dropPhotos(p => p.note === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
    if (x.kind === 'checklists') dropFiles(ws.dropPhotos(p => p.checklist === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
  }
}
/** after a delete: "Moved to the trash" with Undo */
function trashed(id, label) {
  toast(`${label} moved to the trash`, { label: 'Undo', go: () => { if (ws.restore('t-' + id)) toast('Put back'); } });
}
function openTrash() {
  const ro = !canEdit();
  openModal('Trash', '<div id="tr-box"></div>');
  const box = $('#tr-box');
  const draw = () => {
    const list = [...ws.trash].sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    const left = (x) => Math.max(0, Math.ceil((Date.parse(x.at) + TRASH_DAYS * 864e5 - Date.now()) / 864e5));
    box.innerHTML = `<div class="small" style="margin-bottom:8px">Deleted things stay here for ${TRASH_DAYS} days, then they're gone for good (with their photos and files). Everyone who can edit ${esc(car.name)} sees the same trash.</div>
      ${list.length ? `<table class="stable tr-table"><thead><tr><th>What</th><th>Deleted</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-id="${esc(x.id)}">
        <td><span class="badge">${esc(TRASHABLE[x.kind] || x.kind)}</span> ${esc(trashTitle(x))}</td>
        <td class="small">${x.at ? esc(timeAgo(x.at)) : ''}${x.by ? ' · ' + esc(x.by) : ''}<div class="faint">${left(x)} day${left(x) === 1 ? '' : 's'} left</div></td>
        <td style="text-align:right;white-space:nowrap">${ro ? '' : '<button class="btn sm primary" data-a="restore">Restore</button> <button class="btn sm" data-a="forget" title="Delete for good">Delete forever</button>'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">The trash is empty.</p>'}
      <div class="row" style="margin-top:10px"><span class="spacer"></span>${list.length && !ro ? '<button class="btn sm danger" id="tr-empty">Empty trash</button>' : ''}<button class="btn sm" id="tr-close">Close</button></div>`;
    $$('tr[data-id]', box).forEach(tr => {
      const id = tr.dataset.id;
      const b = (a) => $(`[data-a=${a}]`, tr);
      if (b('restore')) b('restore').onclick = () => { const r = ws.restore(id); if (r) toast(`Put back: ${r.title || r.name || r.caption || 'item'}`); draw(); };
      if (b('forget')) b('forget').onclick = () => {
        const x = ws.trash.find(y => y.id === id);
        if (!confirm(`Delete “${trashTitle(x)}” for good? This can't be undone.`)) return;
        dropTrashFiles([ws.forget(id)]);
        draw();
      };
    });
    const empty = $('#tr-empty', box);
    if (empty) empty.onclick = () => {
      if (!confirm(`Delete all ${list.length} item${list.length === 1 ? '' : 's'} in the trash for good? This can't be undone.`)) return;
      dropTrashFiles(list.map(x => ws.forget(x.id)));
      draw();
    };
    $('#tr-close', box).onclick = closeModal;
  };
  draw();
}

// ---------------------------------------------------------------- Photos on parts, notes and checklist steps (owner request 37)
// ws.photos = [{ id, file, thumb, view, name, caption, part | note | checklist + step, by, created }]. The files sit in the car's
// files folder like service-report photos. A deleted photo goes to the trash; its files are deleted when it leaves the trash.
const photoSrc = (x, big = false) => fileUrl(big ? (x.view || x.file) : (x.thumb || x.view || x.file));
function pickImages(onFiles) {
  const inp = h('<input type="file" accept="image/*" multiple hidden>');
  inp.onchange = () => { const f = [...inp.files]; inp.remove(); if (f.length) onFiles(f); };
  document.body.append(inp);
  inp.click();
}
async function addPhotosTo(where, files, status = () => {}) {
  if (!canEdit()) { toast(`View only: you can't add photos to ${car.name}`); return 0; }
  try {
    const docs = await addPhotos(files, status);
    docs.forEach(d => ws.addPhoto({ file: d.id, thumb: d.thumb, view: d.view, name: d.name, ...where, by: me.user }));
    const notes = docs.map(d => d.note).filter(Boolean);
    toast(notes.length ? notes[0] : `${docs.length} photo${docs.length === 1 ? '' : 's'} added`);
    return docs.length;
  } catch (e) { toast(e.message || String(e)); return 0; }
  finally { status(''); }
}
/** thumbnails of the photos at `where` plus an Add photo button; onChange() after an add / delete */
function photoStrip(where, { compact = false, onChange = () => {} } = {}) {
  const box = h(`<div class="ph-strip${compact ? ' compact' : ''}"></div>`);
  const draw = () => {
    const list = ws.photosFor(where);
    box.innerHTML = list.map((x, i) => `<button type="button" class="ph-th" data-i="${i}" title="${esc(x.caption || x.name || 'Photo')}"><img src="${esc(photoSrc(x))}" alt="" loading="lazy"></button>`).join('')
      + (canEdit() ? `<button type="button" class="ph-add" title="Take or add photos">${I.camera}${compact ? '' : '<span>Add photo</span>'}</button><span class="small ph-status"></span>` : (list.length ? '' : '<span class="small faint">No photos.</span>'));
    $$('.ph-th', box).forEach(b => b.onclick = () => photoViewer(list, +b.dataset.i, () => { draw(); onChange(); }));
    const add = $('.ph-add', box);
    if (add) add.onclick = () => pickImages(async (files) => {
      add.disabled = true;
      await addPhotosTo(where, files, (m) => { const st = $('.ph-status', box); if (st) st.textContent = m; });
      draw(); onChange();
    });
  };
  draw();
  return box;
}
function photoWhere(x) {
  if (x.part) return pname(x.part);
  if (x.note) return ws.note(x.note) ? 'Note: ' + ws.note(x.note).title : 'a deleted note';
  if (x.checklist) {
    const c = ws.checklist(x.checklist), st = c?.items?.find(i => i.id === x.step);
    return c ? `${c.title}${st ? ' › ' + st.text.slice(0, 60) : ''}` : 'a deleted checklist';
  }
  return '';
}
function photoViewer(list, i, onChange = () => {}) {
  const ro = !canEdit();
  const lb = h(`<div class="lightbox ph-view"><div class="ph-box"><img alt="">
    <div class="ph-bar"><button class="btn sm" data-a="prev" title="Previous (Left arrow)">‹</button><span class="small ph-n"></span><button class="btn sm" data-a="next" title="Next (Right arrow)">›</button>
      <input class="field" data-a="cap" placeholder="${ro ? '' : 'Caption…'}" ${ro ? 'disabled' : ''}><a class="btn sm" data-a="orig" target="_blank" rel="noopener">Original ↗</a>
      ${ro ? '' : '<button class="btn sm danger" data-a="del" title="Delete (it goes to the trash)">Delete</button>'}<button class="btn sm" data-a="x" title="Close (Esc)">✕</button></div>
    <div class="small ph-meta"></div></div></div>`);
  const b = (a) => $(`[data-a=${a}]`, lb);
  const close = () => { lb.remove(); document.removeEventListener('keydown', key, true); };
  const show = () => {
    const x = list[i];
    $('img', lb).src = photoSrc(x, true);
    $('.ph-n', lb).textContent = `${i + 1} of ${list.length}`;
    b('prev').disabled = i === 0; b('next').disabled = i === list.length - 1;
    b('cap').value = x.caption || '';
    b('orig').href = fileUrl(x.file);
    $('.ph-meta', lb).textContent = [photoWhere(x), x.name, x.by && 'added by ' + x.by, x.created && fmtStamp(x.created)].filter(Boolean).join(' · ');
  };
  const go = (d) => { if (list[i + d]) { i += d; show(); } };
  const key = (e) => {
    if (e.target.matches?.('input')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
  };
  document.addEventListener('keydown', key, true);
  lb.onclick = (e) => { if (e.target === lb) close(); };
  b('prev').onclick = () => go(-1);
  b('next').onclick = () => go(1);
  b('x').onclick = close;
  b('cap').onchange = () => { ws.updatePhoto(list[i].id, { caption: b('cap').value.trim() }); onChange(); };
  if (b('del')) b('del').onclick = () => {
    ws.deletePhoto(list[i].id);
    list.splice(i, 1);
    const gone = ws.trash[0]?.rec?.id;
    toast('Photo moved to the trash', { label: 'Undo', go: () => { if (ws.restore('t-' + gone)) { toast('Put back'); onChange(); } } });
    onChange();
    if (!list.length) return close();
    i = Math.min(i, list.length - 1);
    show();
  };
  document.body.append(lb);
  show();
}
/** does entry e match every word of the search q (title, shop, notes, parts, scanned text…)? */
function historyHit(e, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [e.title, e.who, e.notes, e.cost, e.mileage, BY[e.by], KIND[e.kind], ...(e.parts || []).map(pname), ...(e.docs || []).map(d => d.name + ' ' + (d.text || ''))].join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}
/** escaped text with the search words highlighted */
function markText(text, q) {
  const words = String(q || '').split(/\s+/).filter(w => w.length > 1).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const t = esc(text);
  return words.length ? t.replace(new RegExp(`(${words.map(w => esc(w)).join('|')})`, 'gi'), '<mark>$1</mark>') : t;
}
/** a few words of scanned text around the first search hit (for search results) */
function docSnippet(e, q) {
  const ql = String(q || '').toLowerCase();
  for (const d of e.docs || []) {
    const i = (d.text || '').toLowerCase().indexOf(ql);
    if (i >= 0) return '…' + d.text.slice(Math.max(0, i - 30), i + ql.length + 40).replace(/\s+/g, ' ') + '…';
  }
  return '';
}
const docLinks = (docs) => `<div class="h-docs">${docs.map(d => `<a class="h-doc${d.kind === 'photo' ? ' photo' : ''}" href="${fileUrl(d.view || d.id)}" target="_blank" rel="noopener" title="Open ${esc(d.name)}${d.view ? ' (as JPEG; the original HEIC is kept too)' : ''}">${d.thumb ? `<img src="${fileUrl(d.thumb)}" alt="" loading="lazy">` : `<span class="h-doc-ic">${d.type === 'application/pdf' ? 'PDF' : 'IMG'}</span>`}<span class="h-doc-n">${esc(d.name)}</span></a>`).join('')}</div>`;

function historyForm(e, { onSave, onCancel }) {
  const isNew = !e.id;
  const f = h(`<form class="hform" autocomplete="off">
    ${e.scanned && isNew ? `<div class="h-scan-note">Filled in from the scan. Check the fields before saving: the reading isn't perfect. The full text stays with the entry (under Reports &amp; photos) and is searchable.${(e.scanNotes || []).length ? '<br>' + e.scanNotes.map(esc).join('<br>') : ''}</div>` : ''}
    <div class="hgrid">
      <label>What was done<input class="field" name="title" required value="${esc(e.title || '')}" placeholder="e.g. Replaced front brake pads and rotors"></label>
      <label>Date<input class="field" name="date" type="date" value="${esc(e.date || localDay())}"></label>
      <label>Time<input class="field" name="time" type="time" value="${esc(e.time || '')}"></label>
      <label>Mileage<input class="field" name="mileage" inputmode="numeric" value="${esc(e.mileage || '')}" placeholder="${esc(car.mileage || 'odometer')}"></label>
      <label>Done by<select class="field" name="by">${Object.entries(BY).map(([k, v]) => `<option value="${k}" ${(e.by || 'me') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Shop / person<input class="field" name="who" value="${esc(e.who || '')}" placeholder="e.g. Midas on 5th, Grandpa Joe"></label>
      <label>Type<select class="field" name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${(e.kind || 'repair') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Status<select class="field" name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${(e.status || 'done') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Finished<input class="field" name="end" type="date" value="${esc(e.end || '')}" title="For projects that took several days"></label>
      <label>Cost<input class="field" name="cost" value="${esc(e.cost || '')}" placeholder="$"></label>
      ${carPeople().length ? `<label>Paid by${buyerSel(e.id || 'buyer' in e ? e.buyer || '' : e.by === 'previous-owner' ? '' : me.user, 'class="field" name="buyer"')}</label>` : ''}
    </div>
    <div class="hfull hlab">Parts<span class="chips" id="hparts"></span></div>
    ${ws.schedule.length ? `<div class="hfull hlab" title="Ticked items count as done on this date / mileage (Garage › Maintenance schedule)">Counts as<span class="chips" id="hsched">${ws.schedule.map(x => `<label class="chip-x mt-chip"><input type="checkbox" value="${esc(x.id)}" ${(e.sched || []).includes(x.id) ? 'checked' : ''}> ${esc(x.title)}</label>`).join('')}</span></div>` : ''}
    <label class="hfull">Notes<textarea class="field" name="notes" data-size="h-notes" rows="3" placeholder="Parts used, torque specs, what you found, receipt / invoice #…">${esc(e.notes || '')}</textarea></label>
    <div class="hfull h-files">Reports &amp; photos<div id="hdocs"></div>
      <div class="row"><label class="btn sm" title="An invoice, receipt or inspection sheet (photo or PDF): its text is read, fills in the empty fields and is kept with the job so you can search it">${I.doc} Scan a report<input type="file" accept="image/*,.heic,.heif,application/pdf" multiple hidden id="hfile"></label><label class="btn sm" title="Pictures of the job or the parts: attached as they are, nothing is read">${I.camera} Add photos<input type="file" accept="image/*,.heic,.heif" multiple hidden id="hphoto"></label><span class="small" id="hfile-s"><b>Scan a report</b> reads an invoice or receipt into the job; <b>Add photos</b> just attaches pictures of the work or parts.</span></div></div>
    <div class="row" style="justify-content:flex-end"><span class="small spacer">${isNew ? '' : `Logged ${esc(fmtStamp(e.created))} · edited ${esc(fmtStamp(e.updated))}`}</span>
      <button type="button" class="btn" data-a="now" title="Set date and time to right now">Now</button>
      <button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${isNew ? 'Add to history' : 'Save'}</button></div>
  </form>`);
  const parts = [...(e.parts || [])];
  const drawParts = () => {
    const c = $('#hparts', f);
    c.innerHTML = '';
    parts.forEach(pid => { const x = h(`<span class="chip-x part">${esc(pname(pid))}<button type="button">✕</button></span>`); $('button', x).onclick = () => { parts.splice(parts.indexOf(pid), 1); drawParts(); }; c.append(x); });
    c.append(partPicker({ adder: true, placeholder: '+ part', exclude: parts, onChange: (id) => { parts.push(id); drawParts(); } }));
  };
  drawParts();
  // attached reports: files already saved with the entry stay unless removed (deleted on Save); files added here are
  // deleted again on Cancel
  const docs = (e.docs || []).map(d => ({ ...d }));
  const kept = new Set(isNew ? [] : (ws.history.find(x => x.id === e.id)?.docs || []).map(d => d.id));
  const removed = [];
  const readTexts = () => $$('#hdocs textarea[data-doc]', f).forEach(ta => { const d = docs.find(x => x.id === ta.dataset.doc); if (d) d.text = ta.value; });
  const drawDocs = () => {
    readTexts();
    const box = $('#hdocs', f);
    box.innerHTML = docs.length ? docLinks(docs) : '';
    $$('.h-doc', box).forEach((a, i) => {
      const x = h(`<button type="button" class="h-doc-x" title="Remove this file">✕</button>`);
      x.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); const [d] = docs.splice(i, 1); (kept.has(d.id) ? removed : []).push(d); if (!kept.has(d.id)) dropFiles([d]); drawDocs(); };
      a.append(x);
    });
    for (const d of docs.filter(d => d.kind !== 'photo')) box.append(h(`<details class="h-scan"><summary>Text read from ${esc(d.name)}${d.pages > 1 ? ` · ${d.pages} pages` : ''} <span class="faint">(fix mistakes here)</span></summary><textarea class="field mono" data-doc="${esc(d.id)}" data-size="h-scan" rows="8">${esc(d.text || '')}</textarea></details>`));
  };
  drawDocs();
  const fileIn = $('#hfile', f), fileS = $('#hfile-s', f);
  fileIn.onchange = async () => {
    const files = [...fileIn.files];
    fileIn.value = '';
    if (!files.length) return;
    fileS.innerHTML = '<span class="spinner"></span> Starting…';
    try {
      const add = await scanFiles(files, (m) => { fileS.textContent = m; });
      docs.push(...add);
      // fill only what's still empty (or today's default date on a new entry)
      const g = parseReport(add.map(d => d.text).join('\n\n'), carParts());
      const blank = (k) => !f[k].value.trim() || (k === 'date' && isNew && f.date.value === localDay());
      for (const k of ['title', 'date', 'time', 'mileage', 'who', 'cost', 'notes']) if (g[k] && blank(k)) f[k].value = g[k];
      if (g.end && f.end && blank('end') && f.status.value === 'done') f.end.value = g.end;
      if (isNew && g.who && f.by.value === 'me') { f.by.value = g.by; f.kind.value = g.kind; }
      g.parts.forEach(pid => { if (!parts.includes(pid)) parts.push(pid); });
      drawParts();
      fileS.textContent = [`Added ${add.length} file${add.length > 1 ? 's' : ''}; empty fields were filled in from the text.`, ...add.map(d => d.note).filter(Boolean)].join(' ');
    } catch (err) { fileS.textContent = `Couldn't add it: ${err.message}`; }
    drawDocs();
  };
  const photoIn = $('#hphoto', f);
  photoIn.onchange = async () => {
    const files = [...photoIn.files];
    photoIn.value = '';
    if (!files.length) return;
    fileS.innerHTML = '<span class="spinner"></span> Starting…';
    try {
      const add = await addPhotos(files, (m) => { fileS.textContent = m; });
      docs.push(...add);
      fileS.textContent = [`Added ${add.length} photo${add.length > 1 ? 's' : ''}.`, ...add.map(d => d.note).filter(Boolean)].join(' ');
    } catch (err) { fileS.textContent = `Couldn't add it: ${err.message}`; }
    drawDocs();
  };
  $('[data-a=now]', f).onclick = () => { const d = new Date(); f.date.value = localDay(); f.time.value = d.toTimeString().slice(0, 5); };
  $('[data-a=cancel]', f).onclick = () => { dropFiles(docs.filter(d => !kept.has(d.id))); onCancel(); };
  f.onsubmit = (ev) => {
    ev.preventDefault();
    readTexts();
    const v = Object.fromEntries(['title', 'date', 'time', 'mileage', 'by', 'who', 'kind', 'status', 'end', 'cost', 'notes', 'buyer'].filter(k => f[k]).map(k => [k, f[k].value.trim()]));
    v.parts = parts;
    v.docs = docs;
    if ($('#hsched', f)) v.sched = $$('#hsched input:checked', f).map(i => i.value);
    dropFiles(removed);
    onSave(v);
  };
  return f;
}

function renderHistory(el, t) {
  const board = store.get('histView', 'timeline') === 'board';
  if (board && ['in-progress', 'planned'].includes(t.filter)) t.filter = 'all';   // the board has a column for each status
  const filter = t.filter || 'all';
  const all = ws.historySorted();
  const items = all.filter(e => (filter === 'all' || (filter === 'mine' ? e.by === 'me' : filter === 'others' ? e.by !== 'me' : e.status === filter)) && historyHit(e, t.q));
  const spent = all.filter(e => e.status !== 'planned').reduce((a, e) => a + money(e.cost), 0);   // planned jobs aren't paid for yet
  const planned = all.filter(e => e.status === 'planned').reduce((a, e) => a + money(e.cost), 0);
  const mine = all.filter(e => e.by === 'me').length;
  const miles = all.map(e => parseInt(String(e.mileage).replace(/\D/g, ''), 10)).filter(n => !isNaN(n));
  el.innerHTML = `<div class="hist">
    <h1>Service history · ${esc(car.name)}</h1>
    <div class="shop-summary">
      <div class="stat"><b>${all.length}</b><span>entries</span></div>
      <div class="stat"><b>${mine}</b><span>by me</span></div>
      <div class="stat"><b>${all.length - mine}</b><span>shops / previous owners</span></div>
      <div class="stat total"><b>${fmtMoney(spent)}</b><span>total spent</span>${spentSplit(all.filter(e => e.status !== 'planned').map(e => [e.buyer, money(e.cost)]))}</div>
      ${planned ? `<div class="stat"><b>${fmtMoney(planned)}</b><span>planned (estimate)</span></div>` : ''}
      <div class="stat"><b>${miles.length ? Math.max(...miles).toLocaleString() : '—'}</b><span>highest logged miles</span></div>
      <div class="stat"><b>${all.filter(e => e.status === 'in-progress').length}</b><span>projects in progress</span></div>
    </div>
    <div id="hnew"></div>
    <div class="filters"><div class="grp" id="hview"><button data-v="timeline" class="${board ? '' : 'on'}">Timeline</button><button data-v="board" class="${board ? 'on' : ''}">Board</button></div>
      ${[['all', 'All'], ['mine', 'My work'], ['others', 'Shops & previous owners'], ...(board ? [] : [['in-progress', 'In progress'], ['planned', 'Planned']])].map(([k, v]) => `<button class="btn sm ${filter === k ? 'primary' : ''}" data-f="${k}">${v}</button>`).join('')}
      <span class="spacer"></span><button class="btn sm" id="hmaint" title="What's due: oil changes, filters, fluids…">${I.maint} Maintenance${schedDue().length ? ` <span class="mt-count">${schedDue().length} due</span>` : ''}</button><button class="btn sm primary" id="hadd">+ Log a job</button><label class="btn sm" id="hscan" title="Photo or PDF of an invoice / receipt / inspection: it's read and filled into a new entry">${I.doc} Scan a report<input type="file" accept="image/*,.heic,.heif,application/pdf" multiple hidden></label><button class="btn sm" id="hcopy" title="Copy the whole history as text (for selling the car, insurance…)">Copy as text</button></div>
    <div class="h-search"><input class="field" id="hq" placeholder="Search jobs, shops, notes and scanned reports…" value="${esc(t.q || '')}">${t.q ? `<span class="small">${items.length} match${items.length === 1 ? '' : 'es'}</span>` : ''}</div>
    ${board ? `<div class="pj-board h-board" style="--cols:3">${['planned', 'in-progress', 'done'].map(st => `<div class="pj-col" data-col="${st}"><div class="pj-col-h">${esc(STATUS[st])}<span class="faint">${items.filter(e => e.status === st).length}</span>${colSpent(items.filter(e => e.status === st).reduce((a, e) => a + money(e.cost), 0), st === 'planned')}</div><div class="pj-cards"></div></div>`).join('')}</div>
      <p class="small" style="margin-top:10px">Drag a card to another column to change its status. Click a card for its details, updates and edit.</p>` : '<div class="timeline" id="tl"></div>'}
  </div>`;
  const newBox = $('#hnew', el);
  const showNew = (draft = {}) => {
    newBox.innerHTML = '';
    newBox.append(historyForm(draft, {
      onSave: (v) => {
        const e = ws.addHistory({ ...v, refs: draft.refs || {}, ...(draft.project ? { project: draft.project } : {}), ...(draft.recall ? { recall: draft.recall } : {}) });
        if (draft.recall && v.status === 'done') setRecall({ id: draft.recall }, 'done', { entry: e.id });
        bumpMileage(v.mileage);
        t.draft = null; t.focus = e.id;
        toast('Added to service history');
        renderHistory(el, t);
      },
      onCancel: () => { t.draft = null; newBox.innerHTML = ''; },
    }));
    newBox.querySelector('[name=title]').focus();
  };
  if (t.draft) showNew(t.draft);
  $('#hadd', el).onclick = () => showNew({ parts: state.part ? [state.part] : [] });
  $('#hmaint', el).onclick = openMaint;
  $('#hq', el).oninput = debounce((ev) => { t.q = ev.target.value; t.draft = null; renderHistory(el, t); const q = $('#hq', el); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250);
  const scanIn = $('#hscan input', el);
  scanIn.onchange = async () => {
    const files = [...scanIn.files];
    scanIn.value = '';
    if (!files.length) return;
    if (!canEdit()) return toast(`View only: you can't add to ${car.name}'s history`);
    newBox.innerHTML = '<div class="h-scanning"><span class="spinner"></span> <span id="hscan-s">Starting…</span></div>';
    try {
      const docs = await scanFiles(files, (m) => { const st = $('#hscan-s', el); if (st) st.textContent = m; });
      const g = parseReport(docs.map(d => d.text).join('\n\n'), carParts());
      t.draft = { ...g, status: 'done', docs, scanned: true, scanNotes: docs.map(d => d.note).filter(Boolean) };
      if (!$('#hnew', el)) return renderHistory(el, t);   // the page was redrawn meanwhile
      showNew(t.draft);
    } catch (err) {
      newBox.innerHTML = `<div class="h-scanning">Couldn't scan it: ${esc(err.message)}</div>`;
    }
  };
  $$('.filters [data-f]', el).forEach(b => b.onclick = () => { t.filter = b.dataset.f; t.draft = null; renderHistory(el, t); });
  $$('#hview [data-v]', el).forEach(b => b.onclick = () => { store.set('histView', b.dataset.v); t.draft = null; renderHistory(el, t); });
  $('#hcopy', el).onclick = () => {
    const txt = `${car.name} – service history\n\n` + all.map(e => `${e.date || '????-??-??'}${e.mileage ? '  ' + fmtMiles(e.mileage) : ''}  ${e.title}  [${BY[e.by]}${e.who ? ': ' + e.who : ''}]${e.cost ? '  ' + e.cost : ''}${e.status !== 'done' ? '  (' + STATUS[e.status] + ')' : ''}${e.notes ? '\n    ' + e.notes.replace(/\n/g, '\n    ') : ''}`).join('\n');
    navigator.clipboard.writeText(txt).then(() => toast('Copied'));
  };
  if (board) return historyBoard(el, t, items);
  const tl = $('#tl', el);
  if (!items.length) tl.innerHTML = `<div class="empty">${all.length ? 'Nothing in this filter.' : 'Start with what you know: shop invoices, previous-owner receipts, Carfax entries, then log your own jobs as you go.'}</div>`;
  let year = null;
  for (const e of items) {
    const y = (e.date || '').slice(0, 4) || 'Undated';
    if (y !== year) { tl.append(h(`<div class="tl-year">${esc(y)}</div>`)); year = y; }
    tl.append(historyCard(e, el, t));
  }
  if (t.focus) setTimeout(() => { const c = $(`[data-h="${CSS.escape(t.focus)}"]`, el); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } t.focus = null; }, 30);
}

/** a column's spending, for board column headers */
const colSpent = (n, est) => n ? `<span class="spacer"></span><span class="col-spent${est ? ' est' : ''}" title="${est ? 'Estimated cost' : 'Spent'}">${est ? 'est. ' : ''}${fmtMoney(n)}</span>` : '';
/** service history as a board: Planned / In progress / Done columns, drag a card to change its status, click to open it */
function historyBoard(el, t, items) {
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '');
  for (const col of $$('.h-board .pj-col', el)) {
    const st = col.dataset.col, box = $('.pj-cards', col);
    const xs = items.filter(e => e.status === st).sort(st === 'planned' ? (a, b) => -byDate(a, b) : byDate);   // planned: soonest first
    if (!xs.length) box.innerHTML = `<div class="empty" style="padding:6px 2px">${st === 'done' ? 'Nothing finished yet.' : 'Nothing here.'}</div>`;
    for (const e of xs) {
      if (t.openCard === e.id) {
        const full = historyCard(e, el, t);
        const less = h('<button class="hbtn h-less" title="Collapse">▴ Less</button>');
        less.onclick = () => { t.openCard = null; renderHistory(el, t); };
        full.prepend(less);
        box.append(full);
        continue;
      }
      const c = h(`<div class="pj-card h-card ${esc(e.by)}" draggable="true" data-h="${esc(e.id)}">
        <div class="t">${esc(e.title || '(untitled job)')}</div>
        <div class="m"><span>${esc(fmtDate(e.date))}</span>${e.mileage ? `<span>${esc(fmtMiles(e.mileage))}</span>` : ''}<span><span class="hdot ${esc(e.by)}"></span>${esc(BY[e.by] || e.by)}${e.who ? ' · ' + esc(e.who) : ''}</span>${e.cost ? `<span class="h-cost">${esc(e.cost)}${e.buyer && carPeople().length ? ` <small class="faint">${esc(youOr(e.buyer))}</small>` : ''}</span>` : ''}</div>
        <div class="m"><span class="badge">${esc(KIND[e.kind] || e.kind)}</span>${e.project && ws.project(e.project) ? `<span>${ic('projects')}${esc(ws.project(e.project).title)}</span>` : ''}${(e.log || []).length ? `<span>${e.log.length} update${e.log.length > 1 ? 's' : ''}</span>` : ''}${(e.docs || []).length ? `<span title="Attached reports / photos">${ic('clip')}${e.docs.length}</span>` : ''}</div>
        ${(e.parts || []).length ? `<div class="chips" style="margin-top:5px">${e.parts.slice(0, 3).map(pid => `<span class="chip-x part" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}${e.parts.length > 3 ? `<span class="faint small">+${e.parts.length - 3}</span>` : ''}</div>` : ''}
      </div>`);
      c.ondragstart = (ev) => { ev.dataTransfer.setData('text/x-history', e.id); ev.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
      c.ondragend = () => c.classList.remove('dragging');
      c.onclick = () => { t.openCard = e.id; renderHistory(el, t); };
      box.append(c);
    }
    col.ondragover = (ev) => { ev.preventDefault(); col.classList.add('over'); };
    col.ondragleave = (ev) => { if (!col.contains(ev.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = (ev) => {
      ev.preventDefault();
      col.classList.remove('over');
      const e = ws.history.find(x => x.id === ev.dataTransfer.getData('text/x-history'));
      if (!e || e.status === st) return;
      setHistoryStatus(e, st);
      renderHistory(el, t);
    };
  }
  if (t.focus) setTimeout(() => { const c = $(`[data-h="${CSS.escape(t.focus)}"]`, el); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } t.focus = null; }, 30);
}
function setHistoryStatus(e, st) {
  const from = e.status;
  ws.updateHistory(e.id, { status: st, ...(st === 'done' && !e.end ? { end: localDay() } : {}) });
  ws.addHistoryLog(e.id, `Status: ${STATUS[from] || from} → ${STATUS[st]}`);
}

// ================================================================ maintenance schedule (owner request 37)
// Items repeat every N miles and / or M months; the newest done history entry that counts for an item (`sched: [id]`) is its
// "last done" (else the item's `start`, for work done before anyone logged it). Due = last + interval, against car.mileage / today.
const numOf = (v) => { const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10); return isNaN(n) ? null : n; };
// typical intervals (older cars, normal driving); the page says to check the manual
const SCHED_PRESETS = [
  ['Oil & filter change', 5000, 6, 'oil-system'], ['Tire rotation', 7500, 6, 'tires'], ['Brake inspection', 12000, 12, 'front-calipers'],
  ['Engine air filter', 15000, 12, 'air-cleaner'], ['Cabin air filter', 15000, 12, 'blower-motor'], ['Wiper blades', '', 12, 'cowl-wipers'],
  ['Battery test & terminals', '', 12, 'battery'], ['Brake fluid flush', '', 24, 'master-cylinder'], ['Coolant flush', 30000, 24, 'radiator'],
  ['Transmission fluid & filter', 30000, 24, 'transmission'], ['Transmission fluid & filter', 30000, 24, 'transaxle'],
  ['Differential fluid', 30000, '', 'rear-axle'], ['Spark plugs', 30000, '', 'spark-plugs'], ['Fuel filter', 30000, 24, 'fuel-filter'],
  ['Serpentine belt', 60000, 60, 'serpentine-belt'], ['Alignment check', 12000, 12, 'alignment'], ['Power steering fluid', 30000, 24, 'power-steering-pump'],
];
const SCHED_ST = { overdue: 'Overdue', soon: 'Due soon', unknown: 'Not logged yet', ok: 'OK' };
const SCHED_RANK = { overdue: 0, soon: 1, unknown: 2, ok: 3 };
function schedStatus(x) {
  const done = ws.schedDone(x.id)[0];
  const last = done ? { date: done.date || '', mileage: numOf(done.mileage), entry: done.id }
    : x.start && (x.start.date || x.start.mileage) ? { date: x.start.date || '', mileage: numOf(x.start.mileage) } : null;
  const odo = numOf(car.mileage), miles = numOf(x.miles), months = numOf(x.months);
  let dueMiles = null, dueDate = null, leftMi = null, leftDays = null;
  if (last && miles && last.mileage != null) { dueMiles = last.mileage + miles; if (odo != null) leftMi = dueMiles - odo; }
  if (last && months && last.date) {
    const d = new Date(last.date + 'T12:00:00');
    d.setMonth(d.getMonth() + months);
    dueDate = d.toISOString().slice(0, 10);
    leftDays = Math.round((d - new Date()) / 864e5);
  }
  const soonMi = miles ? Math.max(300, Math.round(miles * 0.1)) : 0;
  const st = !last || (dueMiles == null && dueDate == null) ? 'unknown'
    : (leftMi != null && leftMi < 0) || (leftDays != null && leftDays < 0) ? 'overdue'
    : (leftMi != null && leftMi <= soonMi) || (leftDays != null && leftDays <= 30) ? 'soon' : 'ok';
  return { last, dueMiles, dueDate, leftMi, leftDays, st };
}
function dueText(s) {
  if (s.st === 'unknown') return s.last ? 'Set how often' : 'Log when it was last done';
  const out = [];
  if (s.leftMi != null) out.push(s.leftMi < 0 ? `${(-s.leftMi).toLocaleString()} mi over` : `in ${s.leftMi.toLocaleString()} mi`);
  else if (s.dueMiles != null) out.push(`at ${s.dueMiles.toLocaleString()} mi`);
  if (s.leftDays != null) out.push(s.leftDays < 0 ? `${-s.leftDays} day${s.leftDays === -1 ? '' : 's'} late` : s.leftDays < 60 ? `in ${s.leftDays} day${s.leftDays === 1 ? '' : 's'}` : `in ${Math.round(s.leftDays / 30.4)} months`);
  return out.join(' or ');
}
const everyText = (x) => [numOf(x.miles) ? `${numOf(x.miles).toLocaleString()} mi` : '', numOf(x.months) ? `${numOf(x.months)} mo` : ''].filter(Boolean).join(' / ') || '—';
/** schedule items with their status, most urgent first */
function schedList() {
  return ws.schedule.map(x => ({ x, s: schedStatus(x) }))
    .sort((a, b) => SCHED_RANK[a.s.st] - SCHED_RANK[b.s.st] || (a.s.leftMi ?? 1e9) - (b.s.leftMi ?? 1e9) || (a.s.leftDays ?? 1e9) - (b.s.leftDays ?? 1e9));
}
const schedDue = () => schedList().filter(r => r.s.st === 'overdue' || r.s.st === 'soon');
function openMaint() { openTab({ id: 'maint', type: 'maint', title: 'Maintenance' }); }
function logSched(x) {
  openHistory({ draft: { title: x.title, kind: 'maintenance', parts: x.part ? [x.part] : [], mileage: car.mileage || '', sched: [x.id] } });
}
function schedForm(x = {}) {
  const f = h(`<form class="hform" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">What<input class="field" name="title" required value="${esc(x.title || '')}" placeholder="e.g. Oil & filter change"></label>
      <label>Every … miles<input class="field" name="miles" inputmode="numeric" value="${esc(x.miles ?? '')}" placeholder="e.g. 5000"></label>
      <label>Every … months<input class="field" name="months" inputmode="numeric" value="${esc(x.months ?? '')}" placeholder="e.g. 6"></label>
      <label style="grid-column:span 2">Car part<span id="sf-part"></span></label>
      <label>Last done (before logging)<input class="field" name="sdate" type="date" value="${esc(x.start?.date || '')}"></label>
      <label>at mileage<input class="field" name="smiles" inputmode="numeric" value="${esc(x.start?.mileage || '')}"></label>
    </div>
    <label class="hfull">Notes<textarea class="field" name="notes" rows="2" placeholder="Oil type and amount, filter part number…">${esc(x.notes || '')}</textarea></label>
    <p class="small faint" style="margin:0">Logging the job in the service history (<b>Log done</b>) resets it. <b>Last done (before logging)</b> is for work done before you kept records here.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${x.id ? 'Save' : 'Add'}</button></div></form>`);
  const pp = partPicker({ value: x.part || '', placeholder: 'Car part (optional)' });
  $('#sf-part', f).append(pp);
  f.read = () => ({ title: f.title.value.trim(), miles: numOf(f.miles.value) ?? '', months: numOf(f.months.value) ?? '', part: pp.value || null, notes: f.notes.value.trim(),
    start: f.sdate.value || numOf(f.smiles.value) != null ? { date: f.sdate.value, mileage: numOf(f.smiles.value) ?? '' } : null });
  return f;
}
function editSched(x) {
  openModal(x.id ? 'Edit maintenance item' : 'Add maintenance item', '<div id="sf"></div>');
  const f = schedForm(x);
  $('#sf').append(f);
  $('[data-a=cancel]', f).onclick = closeModal;
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = f.read();
    if (!v.title) return;
    if (x.id) ws.updateSched(x.id, v); else ws.addSched(v);
    closeModal();
    refreshMaint();
  };
}
function refreshMaint() {
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur && ['maint', 'history'].includes(cur.type)) renderDoc(cur);
  if (state.left === 'history') renderLeft();
}
function renderMaint(el, t) {
  const rows = schedList(), ro = !canEdit();
  const n = (st) => rows.filter(r => r.s.st === st).length;
  const have = new Set(ws.schedule.map(x => x.title.toLowerCase()));
  const parts = new Set(carParts().map(p => p.id));
  const presets = SCHED_PRESETS.filter(([title, , , part]) => !have.has(title.toLowerCase()) && (!part || parts.has(part)))
    .filter(([title], i, a) => a.findIndex(y => y[0] === title) === i);
  el.innerHTML = `<div class="hist maint">
    <h1>Maintenance · ${esc(car.name)}</h1>
    <div class="shop-summary">
      <div class="stat ${n('overdue') ? 'mt-bad' : ''}"><b>${n('overdue')}</b><span>overdue</span></div>
      <div class="stat ${n('soon') ? 'mt-warn' : ''}"><b>${n('soon')}</b><span>due soon</span></div>
      <div class="stat"><b>${n('ok')}</b><span>OK</span></div>
      <div class="stat"><b>${n('unknown')}</b><span>not logged yet</span></div>
      <form class="stat mt-odo" id="mt-odo"><b><input class="field" name="odo" inputmode="numeric" value="${esc(numOf(car.mileage) != null ? numOf(car.mileage).toLocaleString() : '')}" placeholder="—" ${ro ? 'disabled' : ''}></b><span>odometer (mi) · Enter to save</span></form>
    </div>
    ${rows.length ? `<table class="stable mt-table"><thead><tr><th>Item</th><th>Every</th><th>Last done</th><th>Next due</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(({ x, s }) => `<tr data-id="${esc(x.id)}">
      <td class="name"><b style="font-weight:500">${esc(x.title)}</b>${x.part ? ` <a href="#" class="chip-x part" data-p="${esc(x.part)}" style="padding-right:7px">${esc(pname(x.part))}</a>` : ''}${x.notes ? `<div class="small faint">${esc(x.notes)}</div>` : ''}</td>
      <td class="small">${esc(everyText(x))}</td>
      <td class="small">${s.last ? `${s.last.date ? esc(fmtDate(s.last.date)) : ''}${s.last.mileage != null ? `<div class="faint">${esc(s.last.mileage.toLocaleString())} mi</div>` : ''}${s.last.entry ? `<a href="#" data-h="${esc(s.last.entry)}" class="small">in history ›</a>` : '<div class="faint">before logging</div>'}` : '<span class="faint">—</span>'}</td>
      <td class="small">${s.dueDate ? esc(fmtDate(s.dueDate)) : ''}${s.dueMiles != null ? `<div class="faint">${esc(s.dueMiles.toLocaleString())} mi</div>` : ''}<div>${esc(dueText(s))}</div></td>
      <td><span class="mt-st st-${esc(s.st)}">${esc(SCHED_ST[s.st])}</span></td>
      <td style="text-align:right;white-space:nowrap">${ro ? '' : `<button class="btn sm primary" data-a="log">Log done</button> <button class="btn sm" data-a="edit">Edit</button> <button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>`}</td></tr>`).join('')}</tbody></table>`
    : '<p class="faint">Nothing scheduled yet. Add the jobs you repeat, or start from the common ones below.</p>'}
    ${ro ? '' : `<div class="row" style="margin-top:10px"><button class="btn primary sm" id="mt-add">+ Add an item</button></div>
    ${presets.length ? `<div class="mt-presets"><div class="small" style="margin:12px 0 5px">Common items (typical intervals for normal driving: check your owner's manual or the service manual's maintenance schedule)</div>
      <div class="chips">${presets.map(([title, mi, mo, part], i) => `<button class="btn sm" data-pre="${i}">+ ${esc(title)} <span class="faint">${esc(everyText({ miles: mi, months: mo }))}</span></button>`).join('')}</div></div>` : ''}`}
  </div>`;
  const odo = $('#mt-odo', el);
  odo.onsubmit = (e) => {
    e.preventDefault();
    const v = numOf(odo.odo.value);
    if (v == null) return;
    car.mileage = String(v);
    carChanged();
    renderMaint(el, t);
    toast(`Odometer: ${v.toLocaleString()} mi`);
  };
  $$('tr[data-id]', el).forEach(tr => {
    const x = ws.schedItem(tr.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, tr);
    if (b('log')) b('log').onclick = () => logSched(x);
    if (b('edit')) b('edit').onclick = () => editSched(x);
    if (b('del')) b('del').onclick = () => { ws.deleteSched(x.id); renderMaint(el, t); trashed(x.id, `“${x.title}”`); };
  });
  $$('[data-h]', el).forEach(a => a.onclick = (e) => { e.preventDefault(); openHistory({ focus: a.dataset.h }); });
  $$('[data-p]', el).forEach(a => a.onclick = (e) => { e.preventDefault(); selectPart(a.dataset.p, { focus: true }); });
  if (ro) return;
  $('#mt-add', el).onclick = () => editSched({});
  $$('[data-pre]', el).forEach(b => b.onclick = () => {
    const [title, miles, months, part] = presets[+b.dataset.pre];
    ws.addSched({ title, miles, months, part: parts.has(part) ? part : null });
    renderMaint(el, t);
  });
}

// ---------------------------------------------------------------- Safety recalls (NHTSA, owner request 37)
// The server asks NHTSA for the recalls on the car's year / make / model (GET /api/cars/<id>/recalls, cached a day). What
// people decide about each one lives on the car record: car.recalls = { <campaign>: { st: 'done' | 'na', at, by, entry } }.
// State is module-level (open tabs are saved to localStorage, so it can't live on the tab).
const RECALLS = { car: null, key: '', data: null, err: '', loading: false };
const RC_ST = { open: 'Open', done: 'Fixed', na: "Doesn't apply" };
function recallKey() { return [car.year, car.make, car.model].map(v => String(v ?? '').trim().toLowerCase()).join('|'); }
async function loadRecalls(force = false) {
  const id = car.id, key = recallKey();
  if (!force && RECALLS.car === id && RECALLS.key === key && (RECALLS.data || RECALLS.loading)) return;
  Object.assign(RECALLS, { car: id, key, data: null, err: '', loading: true });
  try { RECALLS.data = await api(`/api/cars/${encodeURIComponent(id)}/recalls`); }
  catch (e) { RECALLS.err = e.message; }
  if (RECALLS.car !== id) return;
  RECALLS.loading = false;
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur?.type === 'recalls') renderDoc(cur);
}
function recallState(r) { return car.recalls?.[r.id]?.st || 'open'; }
function openRecallCount() { return RECALLS.car === car?.id && RECALLS.data ? RECALLS.data.recalls.filter(r => recallState(r) === 'open').length : null; }
function openRecalls() { openTab({ id: 'recalls', type: 'recalls', title: 'Recalls' }); }
function setRecall(r, st, extra = {}) {
  if (!canEdit()) return toast(`View only: changes to ${car.name} aren't saved`);
  car.recalls = { ...(car.recalls || {}) };
  if (st === 'open') delete car.recalls[r.id];
  else car.recalls[r.id] = { st, at: new Date().toISOString(), by: me.user, ...extra };
  carChanged();
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur?.type === 'recalls') renderDoc(cur);
}
const rcTitle = (c) => String(c || 'Recall').toLowerCase().replace(/\s*:\s*/g, ' › ').replace(/^./, m => m.toUpperCase());
function recallPart(r) { return rankParts(carParts(), { type: r.component.replace(/[:,]/g, ' '), text: r.summary }, pname, 1)[0] || null; }
function renderRecalls(el, t) {
  loadRecalls();
  const ro = !canEdit();
  const list = RECALLS.data?.recalls || [];
  const q = RECALLS.data?.query;
  const n = (st) => list.filter(r => recallState(r) === st).length;
  const vin = /^[A-HJ-NPR-Z0-9]{17}$/i.test(String(car.vin || '').trim()) ? String(car.vin).trim().toUpperCase() : '';
  el.innerHTML = `<div class="hist recalls">
    <h1>Safety recalls · ${esc(car.name)}</h1>
    <p class="small">Recalls NHTSA lists for every <b>${esc(q ? `${q.year} ${q.make} ${q.model}` : `${car.year ?? ''} ${car.make ?? ''} ${car.model ?? ''}`)}</b>. Not all of them may cover this exact car (engine, build plant, build dates), and some may already be done.
      ${vin ? `To see which are still open on this VIN, <a href="${extLink('https://www.nhtsa.gov/recalls?vin=' + vin)}" target="_blank" rel="noopener">check ${esc(vin)} on nhtsa.gov ↗</a> or ask a dealer. Recall repairs are free at a dealer.` : 'Add the VIN in Car settings to check which are still open on this car at nhtsa.gov. Recall repairs are free at a dealer.'}</p>
    ${RECALLS.loading ? '<p><span class="spinner"></span> Asking NHTSA…</p>' : RECALLS.err ? `<p class="small" style="color:var(--red)">${esc(RECALLS.err)}</p><button class="btn sm" id="rc-retry">Try again</button>` : `
    <div class="shop-summary">
      <div class="stat ${n('open') ? 'mt-warn' : ''}"><b>${n('open')}</b><span>open</span></div>
      <div class="stat"><b>${n('done')}</b><span>fixed</span></div>
      <div class="stat"><b>${n('na')}</b><span>don't apply</span></div>
      <div class="stat"><b>${list.length}</b><span>listed by NHTSA</span></div>
    </div>
    ${list.length ? list.map(r => {
      const st = recallState(r), d = car.recalls?.[r.id], part = recallPart(r);
      return `<div class="rc-card st-${esc(st)}" data-id="${esc(r.id)}">
        <div class="rc-h"><b>${esc(rcTitle(r.component))}</b><span class="mt-st st-${st === 'open' ? 'soon' : 'ok'}">${esc(RC_ST[st])}</span>
          ${r.parkIt ? '<span class="badge rc-warn">Don\'t drive</span>' : ''}${r.parkOutside ? '<span class="badge rc-warn">Park outside</span>' : ''}</div>
        <div class="small faint">Campaign ${esc(r.id)}${r.date ? ' · ' + esc(fmtDate(r.date)) : ''}${r.maker ? ' · ' + esc(r.maker) : ''}${part ? ` · <a href="#" class="chip-x part" data-p="${esc(part)}" style="padding-right:7px">${esc(pname(part))}</a>` : ''}</div>
        ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
        ${r.consequence ? `<p><b>Risk:</b> ${esc(r.consequence)}</p>` : ''}
        ${r.remedy ? `<p><b>Fix:</b> ${esc(r.remedy)}</p>` : ''}
        ${d ? `<div class="small faint">${esc(RC_ST[st])} · marked by ${esc(d.by || '')}${d.at ? ' on ' + esc(fmtDate(d.at.slice(0, 10))) : ''}${d.entry && ws.historySorted().some(e => e.id === d.entry) ? ' · <a href="#" data-a="hist">in history ›</a>' : ''}</div>` : ''}
        ${ro ? '' : `<div class="row" style="margin-top:6px">${st === 'open' ? `<button class="btn sm primary" data-a="log">Log the fix</button><button class="btn sm" data-a="done">Mark fixed</button><button class="btn sm" data-a="na">Doesn't apply</button>` : '<button class="btn sm" data-a="open">Reopen</button>'}</div>`}
      </div>`;
    }).join('') : '<p class="faint">NHTSA lists no recalls for this year, make and model.</p>'}
    <div class="row" style="margin-top:10px"><button class="btn sm" id="rc-retry">Check again</button></div>`}
  </div>`;
  const retry = $('#rc-retry', el);
  if (retry) retry.onclick = () => { loadRecalls(true); renderRecalls(el, t); };
  $$('.rc-card', el).forEach(c => {
    const r = list.find(x => x.id === c.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, c);
    $('[data-p]', c)?.addEventListener('click', (e) => { e.preventDefault(); selectPart(e.currentTarget.dataset.p, { focus: true }); });
    if (b('done')) b('done').onclick = () => setRecall(r, 'done');
    if (b('na')) b('na').onclick = () => setRecall(r, 'na');
    if (b('open')) b('open').onclick = () => setRecall(r, 'open');
    if (b('hist')) b('hist').onclick = (e) => { e.preventDefault(); openHistory({ focus: car.recalls[r.id].entry }); };
    if (b('log')) b('log').onclick = () => {
      const part = recallPart(r);
      openHistory({ draft: { title: `Recall ${r.id}: ${r.component.split(':')[0].toLowerCase()}`, kind: 'repair', parts: part ? [part] : [], mileage: car.mileage || '',
        notes: [r.summary, r.remedy && 'Fix: ' + r.remedy].filter(Boolean).join('\n\n'), recall: r.id } });
    };
  });
}

function bumpMileage(m) {
  const n = parseInt(String(m).replace(/\D/g, ''), 10), cur = parseInt(String(car.mileage || '').replace(/\D/g, ''), 10);
  if (!isNaN(n) && (isNaN(cur) || n > cur)) { car.mileage = String(n); carChanged(); }
}

function historyCard(e, el, t) {
  const card = h(`<div class="tl-card ${esc(e.by)}" data-h="${esc(e.id)}">
    <div class="tl-dot"></div>
    <div class="tl-head"><b>${esc(e.title || '(untitled job)')}</b>
      <span class="badge">${esc(KIND[e.kind] || e.kind)}</span>${e.status !== 'done' ? `<span class="badge st-${esc(e.status)}">${esc(STATUS[e.status])}</span>` : ''}${e.project && ws.project(e.project) ? `<a href="#" class="small" data-a="pj">project: ${esc(ws.project(e.project).title)}</a>` : ''}
      <span class="spacer"></span><span class="tl-cost">${esc(e.cost || '')}${e.cost && e.buyer && carPeople().length ? `<small class="paid-by">paid by ${esc(youOr(e.buyer).replace(/^You$/, 'you'))}</small>` : ''}</span></div>
    <div class="tl-meta">${esc(fmtDate(e.date))}${e.time ? ' ' + esc(e.time) : ''}${e.end ? ' → ' + esc(fmtDate(e.end)) : ''}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · <span class="hdot ${esc(e.by)}"></span>${esc(BY[e.by] || e.by)}${e.who ? ' · ' + esc(e.who) : ''}</div>
    ${(e.sched || []).some(id => ws.schedItem(id)) ? `<div class="small" style="margin-top:3px">${I.maint} counts as ${e.sched.map(id => ws.schedItem(id)?.title).filter(Boolean).map(esc).join(', ')}</div>` : ''}
    ${(e.parts || []).length ? `<div class="chips" style="margin-top:4px">${e.parts.map(pid => `<span class="chip-x part" data-p="${pid}" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}</div>` : ''}
    ${e.notes ? `<div class="tl-notes">${esc(e.notes)}</div>` : ''}
    ${(e.docs || []).length ? docLinks([...e.docs.filter(d => d.kind !== 'photo'), ...e.docs.filter(d => d.kind === 'photo')]) + e.docs.filter(d => d.text).map(d => { const hit = t.q && historyHit({ docs: [d] }, t.q); return `<details class="h-scan"${hit ? ' open' : ''}><summary>Text of ${esc(d.name)}${d.pages > 1 ? ` · ${d.pages} pages` : ''}${hit ? ' <mark>match</mark>' : ''}${d.view ? ` · <a href="${fileUrl(d.id)}" download="${esc(d.name)}">original HEIC</a>` : ''}</summary><div class="h-scan-t">${markText(d.text, hit ? t.q : '')}</div></details>`; }).join('') : ''}
    ${(e.log || []).length ? `<div class="tl-log">${e.log.map(l => `<div><span class="faint">${esc(fmtStamp(l.at))}</span> ${esc(l.text)}</div>`).join('')}</div>` : ''}
    <div class="tl-actions">
      ${e.status !== 'done' ? `<input class="field" placeholder="Add a progress update…" data-a="log"><button class="btn sm" data-a="logb">Add update</button><button class="btn sm" data-a="finish">Mark done</button>` : ''}
      ${e.refs?.checklist && ws.checklist(e.refs.checklist) ? `<button class="btn sm" data-a="ck">Checklist</button>` : ''}
      <span class="spacer"></span><button class="hbtn" data-a="edit">Edit</button><button class="hbtn" data-a="del">Delete</button></div>
  </div>`);
  $$('[data-p]', card).forEach(c => c.onclick = () => selectPart(c.dataset.p, { focus: true }));
  const logIn = $('[data-a=log]', card);
  const addLog = () => { if (logIn.value.trim()) { ws.addHistoryLog(e.id, logIn.value); t.focus = e.id; renderHistory(el, t); } };
  if (logIn) { logIn.onkeydown = (ev) => { if (ev.key === 'Enter') addLog(); }; $('[data-a=logb]', card).onclick = addLog; }
  const fin = $('[data-a=finish]', card);
  if (fin) fin.onclick = () => { ws.updateHistory(e.id, { status: 'done', end: e.end || localDay() }); ws.addHistoryLog(e.id, 'Marked done'); t.focus = e.id; renderHistory(el, t); };
  const ck = $('[data-a=ck]', card);
  if (ck) ck.onclick = () => openChecklist(e.refs.checklist);
  const pj = $('[data-a=pj]', card);
  if (pj) pj.onclick = (ev) => { ev.preventDefault(); openProject(e.project); };
  $('[data-a=del]', card).onclick = () => { ws.deleteHistory(e.id); renderHistory(el, t); trashed(e.id, `“${e.title || 'Job'}”`); };
  $('[data-a=edit]', card).onclick = () => {
    card.replaceWith(historyForm(e, {
      onSave: (v) => { ws.updateHistory(e.id, v); bumpMileage(v.mileage); t.focus = e.id; renderHistory(el, t); },
      onCancel: () => renderHistory(el, t),
    }));
  };
  return card;
}

// ================================================================ projects (planner)
// A project is something being worked towards on this car. Checklists, shopping items, notes and history
// entries join it (their `project` field); its progress and money are worked out from them.
const PSTATUS = { idea: 'Ideas', planned: 'Planned', active: 'In progress', blocked: 'Blocked / waiting', done: 'Done' };
const PRIO = { high: 'High', normal: 'Normal', low: 'Low' };
const PRIO_N = { high: 0, normal: 1, low: 2 };
const localDay = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const pjSort = (a, b) => (PRIO_N[a.priority] ?? 1) - (PRIO_N[b.priority] ?? 1) || (a.target || '9999').localeCompare(b.target || '9999') || (b.updated || '').localeCompare(a.updated || '');
const overdue = (p) => !!p.target && p.status !== 'done' && p.target < localDay();
// Boards keep a hand-made order per column: `rank` (0, 1, 2… within its column) on projects and checklists, set by dragging.
// Cards without a rank (never dragged) come after the ranked ones, in the default order.
const rk = (x) => x.rank ?? 1e9;
const PJ_SORT = {
  manual: ['My order (drag cards)', (a, b) => rk(a) - rk(b) || pjSort(a, b)],
  priority: ['Priority, then target date', pjSort],
  target: ['Target date', (a, b) => (a.target || '9999').localeCompare(b.target || '9999') || pjSort(a, b)],
  progress: ['Progress', (a, b) => ws.projectStats(b.id).pct - ws.projectStats(a.id).pct || pjSort(a, b)],
  updated: ['Recently changed', (a, b) => (b.updated || '').localeCompare(a.updated || '')],
  title: ['Name', (a, b) => String(a.title || '').localeCompare(String(b.title || ''))],
};
const pjOrder = PJ_SORT.manual[1];
// change a record's fields without a change event each (merging still needs `updated`); one ws.update…(id, {}) afterwards saves them
const touch = (o, f) => { if (o) Object.assign(o, f, { updated: new Date().toISOString() }); };
/** put `id` into a column's order just before `before` (null = at the end) and store the ranks that changed */
function rankInto(items, id, before, update) {
  const ids = items.map(x => x.id).filter(x => x !== id);
  const i = before ? ids.indexOf(before) : -1;
  ids.splice(i < 0 ? ids.length : i, 0, id);
  ids.forEach((x, n) => { const it = items.find(y => y.id === x); if (!it || it.rank !== n) update(x, { rank: n }); });
}
/** drag and drop on a board (.pj-col[data-col] with .pj-card[data-id]): shows where the card lands (above / below a card)
 *  and calls drop(id, column, beforeId | null). Dropping a card on itself does nothing. */
function boardDrag(el, type, drop) {
  let mark = null, self = false;
  const clear = () => { mark?.classList.remove('drop-above', 'drop-below'); mark = null; };
  for (const col of $$('.pj-col', el)) {
    col.ondragover = (e) => {
      if (!e.dataTransfer.types.includes(type)) return;
      e.preventDefault();
      col.classList.add('over');
      const card = e.target.closest('.pj-card');
      clear();
      self = !!card?.classList.contains('dragging');
      if (card && !self) { const r = card.getBoundingClientRect(); mark = card; card.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below'); }
    };
    col.ondragleave = (e) => { if (!col.contains(e.relatedTarget)) { col.classList.remove('over'); clear(); } };
    col.ondrop = (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const id = e.dataTransfer.getData(type);
      let before = mark ? (mark.classList.contains('drop-above') ? mark : mark.nextElementSibling) : null;
      if (before?.dataset.id === id) before = before.nextElementSibling;
      clear();
      if (id && !self) drop(id, col.dataset.col, before?.dataset.id || null);
      self = false;
    };
  }
}
const pct = (x) => Math.round(x * 100) + '%';

function openProjects() { openTab({ id: 'projects', type: 'projects', title: 'Projects' }); }
function openProject(id) { openTab({ id: 'pj:' + id, type: 'project', pid: id }); }
function newProject(fields = {}) {
  if (!canEdit()) return toast(`View only: you can't add projects to ${car.name}`);
  const p = ws.addProject({ parts: state.part ? [state.part] : [], ...fields });
  ws.addProjectLog(p.id, 'Project created');
  openProject(p.id);   // renders synchronously, so the title can take focus right away
  const ti = $('#view-doc .pj-title');
  if (ti) { ti.focus(); ti.select(); }
  return p;
}
function setProjectStatus(p, status) {
  if (!PSTATUS[status] || p.status === status) return;
  const from = p.status;
  ws.updateProject(p.id, { status, finished: status === 'done' ? localDay() : '' });
  ws.addProjectLog(p.id, `Status: ${PSTATUS[from] || from} → ${PSTATUS[status]}`);
}

function leftProjects(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter projects…" value="${esc(q)}"><button class="btn primary sm" id="pn">+ New</button></div>
      <div class="lp-row" style="margin-top:4px"><button class="btn sm" id="pb" style="flex:1">Open project board</button></div></div>
    <div class="lp-body" id="plist"></div>`;
  $('#pn', el).onclick = () => newProject();
  $('#pb', el).onclick = openProjects;
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#plist', el);
    list.innerHTML = '';
    const items = ws.projects.filter(p => !f || [p.title, p.goal, ...(p.parts || []).map(pname)].join(' ').toLowerCase().includes(f));
    if (!items.length) list.innerHTML = `<div class="empty">${ws.projects.length ? 'Nothing matches.' : 'No projects yet. A project is something you\'re working towards, like “Brake lines + tires” or “Pass inspection”. Hang its checklists, parts to buy and notes on it and watch the progress bar fill up.'}</div>`;
    for (const st of ['active', 'blocked', 'planned', 'idea', 'done']) {
      const g = items.filter(p => p.status === st).sort(pjOrder);
      if (!g.length) continue;
      list.append(h(`<div class="grp-h">${esc(PSTATUS[st])} <span class="faint">${g.length}</span></div>`));
      for (const p of (st === 'done' ? g.slice(0, 8) : g)) {
        const s = ws.projectStats(p.id);
        const row = h(`<div class="li li-col ${state.active === 'pj:' + p.id ? 'active' : ''}"><span>${p.priority === 'high' ? '<span class="pj-hi" title="High priority">!</span>' : ''}${esc(p.title || '(untitled)')}</span>
          <span class="sub">${s.total ? pct(s.pct) + ' done' : 'nothing linked yet'}${p.target && p.status !== 'done' ? ` · <span class="${overdue(p) ? 'overdue' : ''}">due ${esc(fmtDate(p.target))}</span>` : ''}${s.toBuy ? ` · ${s.toBuy} to buy` : ''}</span>
          <div class="progress" style="width:100%;margin:3px 0 0;height:3px"><div style="width:${s.pct * 100}%"></div></div></div>`);
        row.onclick = () => openProject(p.id);
        list.append(row);
      }
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

function renderProjects(el, t) {
  const showDone = t.showDone ?? true;
  const sortBy = PJ_SORT[store.get('pjSortBy', 'manual')] ? store.get('pjSortBy', 'manual') : 'manual';
  const sorted = (st) => ws.projects.filter(p => p.status === st).sort(PJ_SORT[sortBy][1]);
  const cols = ['idea', 'planned', 'active', 'blocked', ...(showDone ? ['done'] : [])];
  const open = ws.projects.filter(p => p.status !== 'done');
  const count = (...st) => ws.projects.filter(p => st.includes(p.status)).length;
  const spentOn = (ps) => ps.reduce((a, p) => a + ws.projectStats(p.id).spent, 0);
  el.innerHTML = `<div class="hist pj-wrap">
    <h1>Projects · ${esc(car.name)}</h1>
    <div class="shop-summary">
      <div class="stat"><b>${count('active')}</b><span>in progress</span></div>
      <div class="stat"><b>${count('planned', 'idea')}</b><span>planned & ideas</span></div>
      <div class="stat"><b>${count('blocked')}</b><span>blocked / waiting</span></div>
      <div class="stat"><b>${open.filter(overdue).length}</b><span>past target date</span></div>
      <div class="stat"><b>${fmtMoney(open.reduce((a, p) => a + ws.projectStats(p.id).toBuyCost, 0))}</b><span>still to buy</span></div>
      <div class="stat"><b>${count('done')}</b><span>done</span></div>
      <div class="stat total"><b>${fmtMoney(spentOn(ws.projects))}</b><span>total spent on projects</span>${spentSplit(ws.projects.flatMap(p => ws.projectStats(p.id).spentBy))}</div>
    </div>
    <form class="filters" id="pjadd" autocomplete="off"><input class="field" name="title" placeholder="New project, e.g. “Replace brake lines”, then Enter" style="max-width:340px"><button class="btn sm primary">+ Add project</button>
      <span class="spacer"></span><label class="row small">Sort <select class="field" id="pjsort" style="width:auto">${Object.entries(PJ_SORT).map(([k, [v]]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small"><input type="checkbox" id="pjdone" ${showDone ? 'checked' : ''}> Show done</label></form>
    <div class="pj-board" style="--cols:${cols.length}">${cols.map(st => `<div class="pj-col" data-col="${st}"><div class="pj-col-h">${esc(PSTATUS[st])}<span class="faint">${count(st)}</span>${colSpent(spentOn(ws.projects.filter(p => p.status === st)))}</div><div class="pj-cards"></div></div>`).join('')}</div>
    <p class="small" style="margin-top:10px">Drag a card to another column to change its status, or up and down in a column to put them in your own order (Sort: My order). Open a project to hang checklists, parts to get, notes and logged work on it.</p>
  </div>`;
  $('#pjadd', el).onsubmit = (e) => {
    e.preventDefault();
    const v = e.target.title.value.trim();
    if (!v) return;
    const p = ws.addProject({ title: v, parts: [] });
    ws.addProjectLog(p.id, 'Project created');
    renderProjects(el, t);
    $('#pjadd [name=title]', el).focus();
  };
  $('#pjdone', el).onchange = (e) => { t.showDone = e.target.checked; renderProjects(el, t); };
  $('#pjsort', el).onchange = (e) => { store.set('pjSortBy', e.target.value); renderProjects(el, t); };
  for (const col of $$('.pj-col', el)) $('.pj-cards', col).append(...sorted(col.dataset.col).map(projectCard));
  boardDrag(el, 'text/x-project', (id, st, before) => {
    const p = ws.project(id);
    if (!p || !canEdit()) return;
    // dragging while sorted some other way: keep what's on screen as your own order first, then move the card
    if (sortBy !== 'manual') {
      for (const s of Object.keys(PSTATUS)) sorted(s).forEach((x, n) => { if (x.rank !== n) touch(x, { rank: n }); });
      store.set('pjSortBy', 'manual');
      toast('Sort is now My order: the board keeps the order you drag');
    }
    const into = ws.projects.filter(x => x.status === st).sort(pjOrder);
    setProjectStatus(p, st);
    rankInto(into, id, before, (x, f) => touch(ws.project(x), f));
    ws.updateProject(id, {});   // one change event (and save) for all the ranks
    renderProjects(el, t);
  });
}
function projectCard(p) {
  const s = ws.projectStats(p.id);
  const when = p.status === 'done' && p.finished ? `<span>done ${esc(fmtDate(p.finished))}</span>` : p.target ? `<span class="${overdue(p) ? 'overdue' : ''}">due ${esc(fmtDate(p.target))}</span>` : '';
  const c = h(`<div class="pj-card prio-${esc(p.priority || 'normal')}" draggable="${canEdit()}" data-id="${esc(p.id)}">
    <div class="t">${esc(p.title || '(untitled)')}</div>
    ${p.goal ? `<div class="g">${esc(p.goal.split('\n')[0].slice(0, 140))}</div>` : ''}
    <div class="progress"><div style="width:${s.pct * 100}%"></div></div>
    <div class="m">${s.total ? `<span>${pct(s.pct)}</span>` : ''}${s.steps ? `<span>${s.stepsDone}/${s.steps} steps</span>` : ''}${s.items ? `<span>${s.have}/${s.items} parts in hand</span>` : ''}${s.toBuy ? `<span class="status-need">${fmtMoney(s.toBuyCost)} to buy</span>` : ''}${p.budget ? `<span>${fmtMoney(s.spent)} of ${esc(p.budget)}</span>` : s.spent ? `<span>${fmtMoney(s.spent)} spent</span>` : ''}${when}</div>
    ${(p.parts || []).length ? `<div class="chips" style="margin-top:5px">${p.parts.slice(0, 3).map(pid => `<span class="chip-x part" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}${p.parts.length > 3 ? `<span class="faint small">+${p.parts.length - 3}</span>` : ''}</div>` : ''}
  </div>`);
  c.ondragstart = (e) => { e.dataTransfer.setData('text/x-project', p.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
  c.ondragend = () => c.classList.remove('dragging');
  c.onclick = () => openProject(p.id);
  return c;
}

// ---------------------------------------------------------------- Printable job sheet (owner request 37)
// One sheet to take to the car: steps with tick boxes, parts with part numbers, tools, notes, a blank notes box and (optionally)
// the full manual pages. Built from a project or a single checklist; printed from a new window like manual pages are.
const JS_CSS = `body{font:13px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:820px;margin:18px auto;padding:0 14px}
h1{font-size:20px;margin:0 0 2px}h2{font-size:14px;margin:16px 0 6px;padding-bottom:3px;border-bottom:2px solid #111;text-transform:uppercase;letter-spacing:.04em}
h3{font-size:13px;margin:10px 0 4px}.sub{color:#555;margin-bottom:8px}.blanks{display:flex;gap:18px;margin:8px 0 4px}.blanks span{flex:1;border-bottom:1px solid #888;padding-top:14px;color:#555;font-size:11px}
ul.ck{list-style:none;padding:0;margin:0}ul.ck li{display:flex;gap:8px;padding:4px 0;border-bottom:1px solid #ddd;break-inside:avoid}
.bx{flex:none;width:12px;height:12px;border:1.5px solid #111;margin-top:2px;border-radius:2px;text-align:center;font-size:10px;line-height:11px}
li.done{color:#777}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eee;font-size:11px}
.mono{font-family:Consolas,monospace}.goal{border-left:3px solid #111;padding:4px 10px;margin:8px 0;white-space:pre-wrap}.lines div{border-bottom:1px solid #bbb;height:26px}
.note{border:1px solid #ccc;padding:6px 10px;margin:6px 0;break-inside:avoid}.page{break-before:page}.page img{max-width:100%}.foot{color:#888;font-size:10px;margin-top:20px}
pre{white-space:pre-wrap;font:12px Consolas,monospace}@media print{body{margin:0}a{color:#111;text-decoration:none}}`;
function jobSheetDialog(spec) {
  const hasPages = (spec.manuals || []).length > 0, hasNotes = (spec.notes || []).length > 0;
  openModal('Print a job sheet', `<div class="small" style="margin-bottom:8px">A sheet to take to the car: <b>${esc(spec.title)}</b>.</div>
    <div class="checklist-box">
      <label><input type="checkbox" id="js-done" checked> Steps already done (shown greyed out)</label>
      ${hasNotes ? '<label><input type="checkbox" id="js-notes" checked> Notes</label>' : ''}
      ${hasPages ? `<label><input type="checkbox" id="js-pages"> Full text of the ${spec.manuals.length} manual page${spec.manuals.length === 1 ? '' : 's'} (more paper)</label>` : ''}
      <label><input type="checkbox" id="js-lines" checked> Blank lines for notes at the car</label>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="js-x">Cancel</button><button class="btn primary" id="js-go">${ic('page')}Print…</button></div>`, true);
  $('#js-x').onclick = closeModal;
  $('#js-go').onclick = async () => {
    const opt = { done: $('#js-done').checked, notes: !!$('#js-notes')?.checked, pages: !!$('#js-pages')?.checked, lines: $('#js-lines').checked };
    const w = window.open('', '_blank');   // open now (inside the click) so pop-up blockers allow it
    if (!w) return toast('The browser blocked the print window. Allow pop-ups for Peeg and try again.');
    w.document.write(`<title>${esc(spec.title)}</title><p style="font-family:sans-serif">Building the job sheet…</p>`);
    closeModal();
    let pages = [];
    if (opt.pages) pages = await Promise.all(spec.manuals.map(x => manual.page(x.m, x.p).then(pg => ({ ...x, pg })).catch(() => ({ ...x, pg: null }))));
    w.document.open();
    w.document.write(jobSheetHtml(spec, opt, pages));
    w.document.close();
    setTimeout(() => w.print(), 500);
  };
}
function jobSheetHtml(spec, opt, pages) {
  const vin = String(car.vin || '').trim();
  const steps = (spec.checklists || []).map(c => {
    if (isDiag(c)) return `<h3>${esc(c.title)}</h3><pre>${esc(diagText(c))}</pre>`;
    const items = c.items.filter(i => opt.done || !i.done);
    return `<h3>${esc(c.title)} <small style="color:#666;font-weight:400">${c.items.filter(i => i.done).length}/${c.items.length} done</small></h3>
      <ul class="ck">${items.map(i => `<li class="${i.done ? 'done' : ''}"><span class="bx">${i.done ? '&#10003;' : ''}</span><span>${esc(i.text)}</span></li>`).join('') || '<li>No steps left.</li>'}</ul>`;
  }).join('');
  const shop = (spec.shopping || []).filter(x => x.kind !== 'tool');
  const tools = [...(spec.tools || []), ...(spec.shopping || []).filter(x => x.kind === 'tool').map(x => x.name + (x.status === 'need' ? ' (to buy)' : ''))];
  const st = { need: 'To buy', ordered: 'Ordered', have: 'Have it' };
  return `<!doctype html><meta charset="utf-8"><title>${esc(spec.title)} · job sheet</title><style>${JS_CSS}</style>
    <h1>${esc(spec.title)}</h1>
    <div class="sub">${esc(car.name)} · ${esc([car.year, car.make, car.model, car.trim].filter(Boolean).join(' '))}${car.engine ? ' · ' + esc(car.engine) : ''}${vin ? ` · VIN <span class="mono">${esc(vin)}</span>` : ''}</div>
    <div class="blanks"><span>Date</span><span>Mileage</span><span>Time in / out</span><span>Done by</span></div>
    ${spec.goal ? `<h2>Goal</h2><div class="goal">${esc(spec.goal)}</div>` : ''}
    ${(spec.parts || []).length ? `<div class="sub" style="margin-top:8px"><b>Parts of the car:</b> ${spec.parts.map(pid => esc(pname(pid))).join(', ')}</div>` : ''}
    ${steps ? `<h2>Steps</h2>${steps}` : ''}
    ${shop.length ? `<h2>Parts &amp; supplies</h2><table><tr><th style="width:18px"></th><th>Item</th><th>Qty</th><th>Part number</th><th>Source</th><th>Status</th></tr>
      ${shop.map(x => `<tr><td><span class="bx" style="display:inline-block">${x.status === 'have' ? '&#10003;' : ''}</span></td><td>${esc(x.name || '(unnamed)')}${x.notes ? `<div style="color:#666;font-size:11px">${esc(x.notes.slice(0, 160))}</div>` : ''}</td><td>${esc(x.qty || 1)}</td><td class="mono">${esc(x.pn || '')}</td><td>${esc(x.source || '')}</td><td>${esc(st[x.status] || x.status || '')}</td></tr>`).join('')}</table>` : ''}
    ${tools.length ? `<h2>Tools</h2><ul class="ck">${tools.map(t => `<li><span class="bx"></span><span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
    ${(spec.manuals || []).length ? `<h2>Manual pages</h2><ul>${spec.manuals.map(x => `<li>${esc(x.title || 'Manual page')} <span style="color:#666">(${esc(MANUAL_LABEL[x.m] || x.m)})</span></li>`).join('')}</ul>` : ''}
    ${opt.notes && (spec.notes || []).length ? `<h2>Notes</h2>${spec.notes.map(n => `<div class="note"><b>${esc(n.title)}</b>${cleanHtml(renderMarkdown(n.body || ''))}</div>`).join('')}` : ''}
    ${opt.lines ? `<h2>Notes at the car</h2><div class="lines">${'<div></div>'.repeat(8)}</div>` : ''}
    <div class="foot">Printed from Peeg ${esc(new Date().toLocaleString())}</div>
    ${pages.map(x => `<div class="page"><h2>${esc(x.pg?.title || x.title || 'Manual page')}</h2>${x.pg ? cleanHtml(x.pg.html) : '<p>This page could not be loaded.</p>'}</div>`).join('')}`;
}
function projectSheet(p) {
  const L = ws.linked(p.id);
  return { title: p.title, goal: p.goal || '', parts: p.parts || [], checklists: L.checklists, shopping: L.shopping, notes: L.notes, manuals: p.manuals || [],
    tools: (p.tools || []).map(r => toolbox.tool(r.id)?.name || r.name).filter(Boolean) };
}
function checklistSheet(c) {
  const pj = c.project && ws.project(c.project);
  const notes = [...new Set([...(c.part ? ws.notesForPart(c.part) : []), ...ws.notes.filter(n => pj && n.project === pj.id)])];
  return { title: c.title, parts: c.part ? [c.part] : [], checklists: [c], notes, manuals: c.src ? [{ m: c.src.m, p: c.src.p, title: c.title }] : [],
    shopping: ws.shopping.filter(x => x.status !== 'have' && ((c.part && x.part === c.part) || (pj && x.project === pj.id))) };
}

function renderProject(el, t) {
  const p = ws.project(t.pid);
  if (!p) { el.innerHTML = '<div class="doc"><h1>Project deleted</h1></div>'; return; }
  const s = ws.projectStats(p.id), L = ws.linked(p.id);
  const labelOf = { checklists: c => c.title, shopping: x => x.name || '(unnamed)', notes: n => n.title, history: e => `${e.title || '(untitled job)'} · ${fmtDate(e.date)}` };
  const linkSel = (k, what) => {
    const xs = (ws.data[k] || []).filter(x => !x.project);
    return xs.length ? `<select class="field pj-link" data-k="${k}"><option value="">Link existing ${what}…</option>${xs.map(x => `<option value="${esc(x.id)}">${esc(labelOf[k](x))}</option>`).join('')}</select>` : '';
  };
  const unl = (k, id) => `<button class="hbtn" data-unlink="${k}:${esc(id)}" title="Take it out of this project (it isn't deleted)">✕</button>`;
  const budget = money(p.budget);
  // checklists and notes can be expanded in place (remembered per item in localStorage)
  const exp = new Set(store.get('pjExp', []));
  const expBtn = (k) => `<button class="hbtn pj-exp${exp.has(k) ? ' open' : ''}" data-exp="${esc(k)}" title="${exp.has(k) ? 'Collapse' : 'Expand'}">▸</button>`;
  const expBody = (k) => exp.has(k) ? `<div class="pj-detail" data-detail="${esc(k)}"></div>` : '';
  el.innerHTML = `<div class="hist pj">
    <div class="row" style="flex-wrap:nowrap"><input class="title pj-title" value="${esc(p.title)}" placeholder="Project name">
      ${p.status === 'done' ? '<button class="btn" data-a="reopen">Reopen</button>' : '<button class="btn primary" data-a="done">Mark done</button>'}
      <button class="btn" data-a="board">Board</button><button class="btn" data-a="print" title="A printable sheet with the steps, parts, part numbers and tools">Job sheet</button><button class="btn danger" data-a="del">Delete</button></div>
    <div class="pj-fields">
      <label>Status<select class="field" data-f="status">${Object.entries(PSTATUS).map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Priority<select class="field" data-f="priority">${Object.entries(PRIO).map(([k, v]) => `<option value="${k}" ${(p.priority || 'normal') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Target date<input class="field ${overdue(p) ? 'overdue' : ''}" type="date" data-f="target" value="${esc(p.target || '')}"></label>
      <label>Budget<input class="field" data-f="budget" value="${esc(p.budget || '')}" placeholder="$"></label>
    </div>
    <label class="pj-goal">Goal: what “done” looks like<textarea class="field" data-f="goal" data-size="pj-goal" rows="3" placeholder="e.g. All four brake lines replaced with stainless, system bled, pedal firm, no pull under hard braking.">${esc(p.goal || '')}</textarea></label>
    <div class="progress" style="height:6px;margin:12px 0 4px"><div style="width:${s.pct * 100}%"></div></div>
    <div class="small">${s.total ? `<b style="color:var(--text)">${pct(s.pct)}</b> · ${s.stepsDone} of ${s.steps} steps done · ${s.have} of ${s.items} parts in hand` : 'Progress fills in as you add checklist steps and parts below.'}${s.toBuy ? ` · <span class="status-need">${s.toBuy} to buy (${fmtMoney(s.toBuyCost)})</span>` : ''} · ${fmtMoney(s.spent)} spent${p.budget ? ` of ${esc(p.budget)} budget${budget && s.spent + s.toBuyCost > budget ? ' <span class="overdue">(heading over budget)</span>' : ''}` : ''}</div>
    ${spentSplit(s.spentBy, true)}
    <div class="pj-sec"><div class="pj-sec-h">Parts of the car</div><div class="chips" id="pjparts"></div></div>
    <div class="pj-sec"><div class="pj-sec-h">${I.manual} Manual pages <span class="faint">${(p.manuals || []).length}</span><span class="spacer"></span><button class="btn sm" data-a="findman">Find in manual…</button></div>
      ${(p.manuals || []).map(x => `<div class="pj-row"><span class="grow" data-page="${esc(x.m)}:${+x.p}">${ic('page')}${esc(x.title || 'Manual page')} ${mBadge(x.m)}</span><span class="small">${esc(manual.pageTitle[x.m + ':' + x.p]?.split(' › ').slice(-2, -1)[0] || '')}</span><button class="hbtn" data-unman="${esc(x.m)}:${+x.p}" title="Take it off this project">✕</button></div>`).join('') || '<div class="empty">No manual pages yet. On any manual page, use “+ Add to project”.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.checklists} Checklists <span class="faint">${L.checklists.length}</span><span class="spacer"></span>${linkSel('checklists', 'checklist')}<button class="btn sm" data-a="newck">+ New checklist</button><button class="btn sm" data-a="newdg" title="A troubleshooting flowchart for this project">+ Troubleshoot</button></div>
      ${L.checklists.map(c => { const s = ckSum(c); return `<div class="pj-row">${expBtn('ck:' + c.id)}<span class="grow" data-open="ck:${esc(c.id)}">${ic(isDiag(c) ? 'diag' : 'checklists')}${esc(c.title)}</span><span class="small" title="${esc(s.text)}">${esc(s.short)}</span><div class="progress"><div style="width:${s.pct * 100}%"></div></div>${unl('checklists', c.id)}</div>${expBody('ck:' + c.id)}`; }).join('') || '<div class="empty">No checklists yet: the steps to get there.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.shopping} Parts &amp; tools to get <span class="faint">${L.shopping.length}</span><span class="spacer"></span>${linkSel('shopping', 'item')}<button class="btn sm" data-a="shop">Shopping list</button></div>
      ${L.shopping.map(x => `<div class="pj-row"><span class="grow" data-open="shop:">${ic('shopping')}${esc(x.name || '(unnamed)')}${(+x.qty || 1) > 1 ? ` ×${esc(x.qty)}` : ''}</span><span class="small">${esc(x.price || '')}</span><select class="field" data-shopst="${esc(x.id)}">${[['need', 'To buy'], ['ordered', 'Ordered'], ['have', 'Have it']].map(([k, v]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${carPeople().length && x.status !== 'need' ? buyerSel(x.buyer || '', `class="field" data-shopbuy="${esc(x.id)}" title="Who bought it"`) : ''}${unl('shopping', x.id)}</div>`).join('')}
      <form class="ck-add" id="pjshop" autocomplete="off"><input class="field" name="name" placeholder="Add a part or tool to get, e.g. 3/16 in. brake line, 25 ft"><select class="field" name="kind" style="width:auto"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select><input class="field" name="price" placeholder="$ price" style="width:90px"><button class="btn sm primary">Add</button></form></div>
    <div class="pj-sec"><div class="pj-sec-h">${I.toolbox} Tools <span class="faint">${(p.tools || []).length + L.shopping.filter(x => x.kind === 'tool').length}</span><span class="spacer"></span>${toolSel(p, L)}<button class="btn sm" data-a="toolbox">Toolbox</button></div>
      ${(p.tools || []).map(r => { const x = toolbox.tool(r.id); const forThis = !x?.owner && x?.from?.project === p.id && x?.from?.car === car.id; const whose = x?.owner || (r.owner && r.owner !== me.user ? r.owner : '');
        return `<div class="pj-row"><span class="grow" data-tool="${esc(r.id)}">${ic('toolbox')}${esc(x?.name || r.name)}${whose ? ` <span class="owner-tag">${x?.co ? 'co-owned with ' + esc(whose) : esc(whose) + "'s"}</span>` : ''}</span><span class="small">${!x ? (whose ? `in ${esc(whose)}'s toolbox · $0 here` : 'not in your toolbox') : forThis ? `bought for this project${x.price ? ' · ' + esc(x.price) : ''}` : x.co ? 'co-owned · $0 here' : x.owner ? 'shared with you · $0 here' : 'owned · $0 here'}</span><button class="hbtn" data-untool="${esc(r.id)}" title="Take it off this project">✕</button></div>`; }).join('')}
      ${L.shopping.filter(x => x.kind === 'tool').map(x => `<div class="pj-row"><span class="grow" data-open="shop:">${ic('shopping')}${esc(x.name || '(unnamed)')}</span><span class="small">${x.status === 'need' ? 'to buy' : `bought for this project${x.buyer && carPeople().length ? ' by ' + esc(youOr(x.buyer).replace(/^You$/, 'you')) : ''}`}${x.price ? ' · ' + esc(x.price) : ''}</span></div>`).join('')}
      ${toolHints(p, L)}
      ${(p.tools || []).length || L.shopping.some(x => x.kind === 'tool') ? '' : '<div class="empty">No tools yet. Add the ones you own from your toolbox (they cost this project nothing). Tools you need to buy go under Parts &amp; tools to get as type Tool; they count in the spending and join your toolbox once bought.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.notes} Notes <span class="faint">${L.notes.length}</span><span class="spacer"></span>${linkSel('notes', 'note')}<button class="btn sm" data-a="newnote">+ New note</button></div>
      ${L.notes.map(n => `<div class="pj-row">${expBtn('note:' + n.id)}<span class="grow" data-open="note:${esc(n.id)}">${ic('notes')}${esc(n.title)}</span><span class="small">${timeAgo(n.updated)}</span>${unl('notes', n.id)}</div>${expBody('note:' + n.id)}`).join('') || '<div class="empty">No notes yet.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.history} Work logged <span class="faint">${L.history.length}</span><span class="spacer"></span>${linkSel('history', 'entry')}<button class="btn sm" data-a="log">+ Log a job</button></div>
      ${L.history.map(e => `<div class="pj-row"><span class="grow" data-open="hist:${esc(e.id)}">${esc(e.title || '(untitled job)')}</span><span class="small">${esc(fmtDate(e.date))}${e.cost ? ' · ' + esc(e.cost) : ''}${e.status !== 'done' ? ' · ' + esc(STATUS[e.status] || e.status) : ''}</span>${unl('history', e.id)}</div>`).join('') || '<div class="empty">Nothing logged yet. Jobs logged here also go in the service history.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">Progress log</div>
      <div class="tl-actions" style="margin:0 0 6px"><input class="field" id="pjlog" placeholder="What happened? e.g. Front lines done; rears need a flaring tool"><button class="btn sm" data-a="addlog">Add update</button></div>
      <div class="tl-log" style="border:none;padding:0">${[...(p.log || [])].reverse().map(l => `<div><span class="faint">${esc(fmtStamp(l.at))}</span> ${esc(l.text)}</div>`).join('') || '<span class="faint">No updates yet.</span>'}</div></div>
  </div>`;
  const rerender = () => renderProject(el, t);
  const saveTitle = (e) => { if (e.target.value !== p.title) { ws.updateProject(p.id, { title: e.target.value }); renderTabs(); } };
  $('.pj-title', el).oninput = debounce(saveTitle, 300);
  $('.pj-title', el).onchange = saveTitle;
  $('.pj-title', el).onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  $$('[data-f]', el).forEach(inp => inp.onchange = () => {
    const k = inp.dataset.f, v = inp.value.trim();
    if (k === 'status') setProjectStatus(p, v); else ws.updateProject(p.id, { [k]: v });
    if (k !== 'goal') rerender();
  });
  const pc = $('#pjparts', el);
  (p.parts || []).forEach(pid => {
    const x = h(`<span class="chip-x part" title="Show it on the car">${esc(pname(pid))}<button type="button" title="Remove">✕</button></span>`);
    x.onclick = (e) => { if (e.target.tagName === 'BUTTON') return; showTab('garage'); selectPart(pid, { focus: true }); };
    $('button', x).onclick = () => { ws.updateProject(p.id, { parts: p.parts.filter(z => z !== pid) }); rerender(); };
    pc.append(x);
  });
  pc.append(partPicker({ adder: true, placeholder: '+ part', exclude: p.parts || [], onChange: (id) => { ws.updateProject(p.id, { parts: [...(p.parts || []), id] }); rerender(); } }));
  const act = (a, fn) => { const b = $(`[data-a=${a}]`, el); if (b) b.onclick = fn; };
  act('done', () => finishProject(p, el, t));
  act('print', () => jobSheetDialog(projectSheet(p)));
  act('reopen', () => { setProjectStatus(p, 'active'); rerender(); });
  act('board', openProjects);
  act('del', () => {
    if (!confirm(`Delete the project “${p.title}”? Its checklists, notes, shopping items and logged work are kept, just no longer grouped. You can put it back from Garage › Trash.`)) return;
    ws.deleteProject(p.id);
    closeTab(t.id);
    trashed(p.id, `Project “${p.title}”`);
  });
  act('newck', () => openChecklist(ws.addChecklist({ title: p.title + ' – steps', part: p.parts?.[0] || null, project: p.id }).id));
  act('newdg', () => newTroubleshooting({ title: p.title + ' – troubleshooting', part: p.parts?.[0] || null, project: p.id, symptom: p.goal || '' }));
  act('shop', () => openShopping());
  act('newnote', () => openNote(ws.addNote({ title: p.title + ' – notes', parts: [...(p.parts || [])], project: p.id }).id, true));
  act('log', () => openHistory({ draft: { title: p.title, parts: [...(p.parts || [])], by: 'me', kind: 'project', status: 'in-progress', project: p.id } }));
  const addLog = () => { const v = $('#pjlog', el).value.trim(); if (v) { ws.addProjectLog(p.id, v); rerender(); } };
  act('addlog', addLog);
  $('#pjlog', el).onkeydown = (e) => { if (e.key === 'Enter') addLog(); };
  $('#pjshop', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.name.value.trim()) return;
    const own = f.kind.value === 'tool' && toolbox.owned(f.name.value);
    if (own && confirm(own.co ? `You co-own “${own.name}” with ${own.owner}. Use that on this project instead of buying another?` : own.owner ? `${own.owner} shares “${own.name}” with you. Use that on this project instead of buying another?` : `You already have “${own.name}” in your toolbox. Use that on this project instead of buying another?`)) { addProjectTool(p, own); rerender(); return; }
    ws.addShop({ name: f.name.value.trim(), kind: f.kind.value, price: f.price.value.trim(), part: p.parts?.[0] || null, project: p.id });
    rerender();
    $('#pjshop [name=name]', el)?.focus();
  };
  $$('[data-shopst]', el).forEach(x => x.onchange = () => { ws.updateShop(x.dataset.shopst, { status: x.value }); rerender(); });
  $$('[data-shopbuy]', el).forEach(x => x.onchange = () => { ws.updateShop(x.dataset.shopbuy, { buyer: x.value }); rerender(); });
  $$('.pj-link', el).forEach(x => x.onchange = () => { if (x.value) { ws.setProject(x.dataset.k, x.value, p.id); rerender(); } });
  $$('[data-unlink]', el).forEach(b => b.onclick = () => { const [k, id] = b.dataset.unlink.split(':'); ws.setProject(k, id, null); rerender(); });
  $$('[data-page]', el).forEach(r => r.onclick = () => { const [m, pg] = r.dataset.page.split(':'); openPage(m, +pg, r.textContent.trim()); });
  $$('[data-unman]', el).forEach(b => b.onclick = () => { const [m, pg] = b.dataset.unman.split(':'); ws.toggleProjectManual(p.id, { m, p: +pg }); rerender(); });
  act('toolbox', () => openToolbox());
  $$('.pj-toolsel', el).forEach(x => x.onchange = () => { const tl = toolbox.tool(x.value); if (tl) { addProjectTool(p, tl); rerender(); } });
  $$('[data-addtool]', el).forEach(b => b.onclick = () => { const tl = toolbox.tool(b.dataset.addtool); if (tl) { addProjectTool(p, tl); rerender(); } });
  $$('[data-untool]', el).forEach(b => b.onclick = () => { ws.updateProject(p.id, { tools: (p.tools || []).filter(r => r.id !== b.dataset.untool) }); rerender(); });
  $$('[data-tool]', el).forEach(r => r.onclick = () => openToolbox({ focus: r.dataset.tool }));
  act('findman', () => { setLeft('search'); if (isPhone()) setPane('left'); toast('Search the manual, open a page, then “+ Add to project”'); });
  $$('[data-exp]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.exp;
    exp.has(k) ? exp.delete(k) : exp.add(k);
    store.set('pjExp', [...exp].slice(-200));
    rerender();
  });
  $$('[data-detail]', el).forEach(box => {
    const [k, id] = box.dataset.detail.split(':');
    if (k === 'ck') {
      const c = ws.checklist(id);
      if (!c) return;
      if (isDiag(c)) {
        const S = suspects(c);
        box.innerHTML = (c.symptom ? `<div class="small" style="margin-bottom:3px">${esc(c.symptom)}</div>` : '') + (S.length ? S.map(s => `<div class="dg-s st-${esc(s.st || 'open')}" data-open="ck:${esc(c.id)}"><span class="dg-dot"></span><span class="grow">${esc(s.n.text)}<small>${esc(s.st ? DSTATUS[s.st] : 'Untested')}${s.n.parent ? ' · ' + esc(pathText(c, s.n).split(' › ').pop()) : ''}</small></span></div>`).join('') : '<div class="empty">No possible causes yet. Open it to build the flowchart.</div>');
        return;
      }
      box.innerHTML = c.items.length ? c.items.map(i => `<label class="pj-step${i.done ? ' done' : ''}"><input type="checkbox" data-step="${esc(i.id)}" ${i.done ? 'checked' : ''}><span>${esc(i.text)}</span></label>`).join('') : '<div class="empty">No steps yet. Open the checklist to add some.</div>';
      $$('[data-step]', box).forEach(cb => cb.onchange = () => {
        const it = c.items.find(i => i.id === cb.dataset.step);
        if (it) { it.done = cb.checked; ws.updateChecklist(c.id, {}); rerender(); }
      });
    } else {
      const n = ws.note(id);
      if (!n) return;
      box.innerHTML = `<div class="md pj-md">${n.body.trim() ? renderMarkdown(n.body) : '<span class="faint">Empty note.</span>'}</div>`;
      bindWikiLinks(box);
      $$('input[type=checkbox]', box).forEach(x => { x.disabled = !canEdit(); });
      // ticking a "- [ ]" box in the note updates its text, like the note's own Read view
      box.addEventListener('change', e => {
        if (e.target.type !== 'checkbox') return;
        const idx = $$('input[type=checkbox]', box).indexOf(e.target);
        let i = -1;
        ws.updateNote(n.id, { body: n.body.replace(/^(\s*[-*] )\[( |x|X)\]/gm, (all, pre) => (++i === idx ? `${pre}[${e.target.checked ? 'x' : ' '}]` : all)) });
      });
    }
  });
  $$('[data-open]', el).forEach(r => r.onclick = () => {
    const [k, id] = r.dataset.open.split(':');
    if (k === 'ck') openChecklist(id); else if (k === 'note') openNote(id); else if (k === 'hist') openHistory({ focus: id }); else openShopping();
  });
}
// ---- project tools: refs to a toolbox tool ({ id, name, owner }; name + owner are kept for people the car is shared with)
function addProjectTool(p, tl) {
  if ((p.tools || []).some(r => r.id === tl.id)) return;
  ws.updateProject(p.id, { tools: [...(p.tools || []), { id: tl.id, name: tl.name, owner: tl.owner || me.user }] });
}
/** toolbox tools already on the project: added from the toolbox, or bought on its own shopping items */
const projectToolIds = (p, L) => new Set([...(p.tools || []).map(r => r.id), ...L.shopping.map(x => Toolbox.shopId(car.id, x.id))]);
function toolSel(p, L) {
  const on = projectToolIds(p, L);
  const xs = toolbox.all.filter(x => !on.has(x.id)).sort((a, b) => !!a.owner - !!b.owner || a.name.localeCompare(b.name));
  return xs.length ? `<select class="field pj-link pj-toolsel"><option value="">Add from toolbox…</option>${xs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}${x.brand ? ' (' + esc(x.brand) + ')' : ''}${x.owner ? ` · ${esc(toolWhose(x))}` : ''}</option>`).join('')}</select>` : '';
}
/** tools the project's parts call for that are already in the toolbox: one click to add */
function toolHints(p, L) {
  const have = projectToolIds(p, L), seen = new Set();
  const hits = (p.parts || []).flatMap(pid => PART_BY_ID[pid]?.tools || []).map(n => toolbox.owned(n)).filter(x => x && !have.has(x.id) && !seen.has(x.id) && seen.add(x.id));
  return hits.length ? `<div class="small" style="margin-top:4px">From your toolbox for these parts: ${hits.map(x => `<button class="btn sm" data-addtool="${esc(x.id)}">+ ${esc(x.name)}${x.owner ? ` (${esc(toolWhose(x))})` : ''}</button>`).join(' ')}</div>` : '';
}
function finishProject(p, el, t) {
  setProjectStatus(p, 'done');
  if (!confirm(`“${p.title}” is done. Add it to the service history as a finished job too?`)) return renderProject(el, t);
  const s = ws.projectStats(p.id), L = ws.linked(p.id);
  const steps = L.checklists.flatMap(c => isDiag(c) ? suspects(c).filter(s => s.st === 'found').map(s => '- Found: ' + s.n.text) : c.items.filter(i => i.done).map(i => '- ' + i.text));
  const got = L.shopping.filter(x => x.status !== 'need').map(x => `- ${x.name}${x.price ? ' (' + x.price + ')' : ''}`);
  openHistory({ draft: {
    title: p.title, parts: [...(p.parts || [])], by: 'me', kind: 'project', status: 'done', cost: s.spent ? fmtMoney(s.spent) : '', project: p.id, refs: { projectSummary: true },
    notes: [p.goal, steps.length ? 'Done:\n' + steps.join('\n') : '', got.length ? 'Parts:\n' + got.join('\n') : ''].filter(Boolean).join('\n\n'),
  } });
}

// ================================================================ shopping
function clipperCode() {
  const origin = location.origin;
  const js = `(()=>{const q=s=>document.querySelector(s),m=n=>(q('meta[property="'+n+'"]')||q('meta[name="'+n+'"]')||{}).content;let d={};try{for(const s of document.querySelectorAll('script[type="application/ld+json"]')){const j=JSON.parse(s.textContent);for(const o of [].concat(j['@graph']||j)){if(o&&/Product/i.test([].concat(o['@type']).join())){d.name=o.name;const f=[].concat(o.offers||[])[0]||{};d.price=f.price||f.lowPrice||'';const im=[].concat(o.image||[])[0];d.img=im&&(im.url||im);d.pn=o.sku||o.mpn||''}}}}catch(e){}const t=q('#productTitle');d.name=(t&&t.innerText.trim())||d.name||m('og:title')||document.title;const p=q('#corePrice_feature_div .a-offscreen,.a-price .a-offscreen,#priceblock_ourprice,[data-testid=price]');d.price=(p&&p.innerText.trim())||d.price||m('product:price:amount')||'';if(d.price&&/^[0-9.]+$/.test(d.price))d.price='$'+d.price;const li=q('#landingImage');d.img=(li&&li.src)||d.img||m('og:image')||'';d.url=location.href;window.open('${origin}/clip.html#'+encodeURIComponent(JSON.stringify(d)),'garageclip','width=460,height=660')})()`;
  return 'javascript:' + encodeURIComponent(js);
}
function clipperBlock() {
  return `<div><a class="bookmarklet" href="${clipperCode()}">＋ Send to Peeg</a></div>
    <ol class="small" style="margin:8px 0 0;padding-left:18px;line-height:1.6">
      <li>Drag the orange button to your browser's bookmarks bar (Ctrl+Shift+B shows the bar).</li>
      <li>On any Amazon, Harbor Freight, AutoZone… product page, click the bookmark.</li>
      <li>Pick the car and part in the little window; the item lands on that car's shopping list with its name, price, picture and link.</li></ol>`;
}
function openShopping(opts = {}) {
  openTab({ id: 'shopping', type: 'shopping', title: 'Shopping list' });
  if (opts.prefill) setTimeout(() => {
    const t = state.tabs.find(x => x.id === 'shopping');
    if (t) { t.draftPart = opts.prefill.part || ''; if (state.active === 'shopping') renderDoc(t); }
    const f = $('#shopadd');
    if (!f) return;
    f.name.value = opts.prefill.name || '';
    f.name.focus();
  }, 30);
}
// ---------------------------------------------------------------- part picker: type to search, grouped by layer
const partHay = (p) => (pname(p.id) + ' ' + p.terms.join(' ') + ' ' + p.kw.join(' ') + ' ' + (p.ra || '') + ' ' + (LAYER_BY_ID[p.layer]?.name || '')).toLowerCase();
/** `adder: true` = an "+ part" field for lists: it empties again after each pick and hides `exclude` (the parts already listed). */
function partPicker({ value = '', suggest = [], placeholder = 'For part… type to search', onChange, adder = false, exclude = [] } = {}) {
  const el = h(`<div class="ppick${adder ? ' adder' : ''}"><input class="ppick-in" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"><button type="button" class="ppick-x" title="No part" tabindex="-1">✕</button></div>`);
  const inp = $('input', el), dd = h('<div class="ppick-dd"></div>');
  let cur = value || '', sug = suggest, items = [], kb = 0, typed = false;
  const label = () => { inp.value = cur ? pname(cur) : ''; inp.title = inp.value; el.classList.toggle('set', !!cur); typed = false; };
  const isOpen = () => dd.isConnected;
  const onScroll = (e) => { if (!dd.contains(e.target)) place(); };
  const close = () => { dd.remove(); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  const set = (id, fire = true) => {
    if (adder) { cur = ''; label(); close(); if (fire && id) onChange?.(id); return; }
    const changed = (id || '') !== cur; cur = id || ''; label(); close(); if (fire && changed) onChange?.(cur);
  };
  const place = () => {
    const r = inp.getBoundingClientRect(), w = Math.max(r.width, 280), below = innerHeight - r.bottom - 8;
    dd.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 6)) + 'px';
    dd.style.width = w + 'px';
    const up = below < 240 && r.top > below;
    dd.style.top = up ? '' : r.bottom + 2 + 'px';
    dd.style.bottom = up ? innerHeight - r.top + 2 + 'px' : '';
    dd.style.maxHeight = Math.min(380, up ? r.top - 8 : below) + 'px';
  };
  const mark = () => {
    $$('.ppick-it', dd).forEach(r => r.classList.toggle('kb', +r.dataset.i === kb));
    $('.ppick-it.kb', dd)?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    const words = typed ? inp.value.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const hit = (p) => words.every(w => partHay(p).includes(w));
    const parts = carParts().filter(p => !exclude.includes(p.id));
    items = [];
    dd.innerHTML = '';
    const add = (id, html) => {
      const row = h(`<div class="ppick-it ${id === cur ? 'cur' : ''}" data-i="${items.length}">${html}</div>`);
      items.push(id);
      row.onmousedown = (e) => { e.preventDefault(); set(id); };
      dd.append(row);
    };
    const addPart = (p) => add(p.id, `<span class="sw" style="background:${LAYER_BY_ID[p.layer]?.color || '#888'}"></span>${esc(pname(p.id))}`);
    if (!words.length && !adder) add('', '<span class="faint">— no part —</span>');
    const sg = sug.map(id => parts.find(p => p.id === id)).filter(p => p && hit(p));
    if (sg.length) { dd.append(h('<div class="ppick-g">Suggested</div>')); sg.forEach(addPart); }
    for (const L of LAYERS) {
      const ps = parts.filter(p => p.layer === L.id && hit(p));
      if (!ps.length) continue;
      dd.append(h(`<div class="ppick-g">${esc(L.name)}</div>`));
      ps.forEach(addPart);
    }
    if (!items.length) dd.append(h('<div class="ppick-g">No part matches</div>'));
    kb = words.length ? 0 : Math.max(0, items.indexOf(cur));
    mark();
  };
  const open = () => {
    if (!isOpen()) { document.body.append(dd); window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onScroll); }
    place();
    draw();
  };
  inp.onfocus = () => { inp.select(); open(); };
  inp.onmousedown = () => { if (document.activeElement === inp && !isOpen()) open(); };
  inp.oninput = () => { typed = true; open(); };
  inp.onblur = () => setTimeout(() => { if (document.activeElement !== inp) { close(); label(); } }, 100);
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) return open();
      if (items.length) { kb = (kb + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; mark(); }
    } else if (e.key === 'Enter' && isOpen() && items.length) { e.preventDefault(); set(items[kb]); }
    else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); label(); }
  };
  $('.ppick-x', el).onclick = () => set('');
  label();
  Object.defineProperty(el, 'value', { get: () => cur, set: (id) => set(id, false) });
  el.setSuggest = (ids) => { sug = ids || []; if (isOpen()) draw(); };
  return el;
}

// which of this car's parts a store listing is for, best first (rankParts in parts.js)
const suggestParts = (q, limit = 3) => rankParts(carParts(), q, pname, limit);

// read a pasted product link on the server (RockAuto, PartsGeek, other stores' product metadata)
const lookupLink = (url) => fetch(`/api/link?car=${encodeURIComponent(car.id)}&url=${encodeURIComponent(url)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
const isLink = (v) => /^https?:\/\/\S+$/i.test(String(v).trim());
// one listing (a whole product page, or one row picked from a catalog page) → shopping fields
function linkFields(r, it) {
  const d = it || r;
  const typeName = r.type?.name || '';
  const mp = [d.mfr, d.pn].filter(Boolean).join(' ');
  return {
    name: it ? `${typeName || r.name || 'Part'} – ${mp}`.trim() : (r.name || mp),
    price: d.price || '', pn: d.pn || '', img: d.img || '', source: r.source || sourceOf(r.url) || '',
    notes: [it ? it.desc : '', d.notes].filter(Boolean).join(' · ').slice(0, 300),
    url: (it && it.info) || r.url, kind: r.kind || 'part',
    parts: suggestParts({ type: typeName, text: [r.type?.cat, d.desc, d.notes, d.name, it ? '' : r.name].join(' ') }),
  };
}
async function fillShopFromLink(s, url) {
  const r = await lookupLink(url);
  if (r.error || r.blocked || r.note) { toast(r.error ? 'Link: ' + r.error : r.note); return; }
  const f = linkFields(r, r.choices?.length === 1 ? r.choices[0] : null);
  const patch = {};
  if (!s.price && f.price) patch.price = f.price;
  for (const k of ['pn', 'img', 'notes']) if (!s[k] && f[k]) patch[k] = f[k];
  if (f.source) patch.source = f.source;
  if (!s.part && f.parts[0]) patch.part = f.parts[0];
  if (Object.keys(patch).length) { ws.updateShop(s.id, patch); toast('Filled in from the link'); }
}

/** a shopping row for a tool: "in your toolbox" once bought, or a warning that you already own one before buying */
function toolNote(s, pad) {
  if (s.kind !== 'tool') return '';
  const mine = car && toolbox.fromShop(car.id, s.id);
  if (mine) return `<div class="small tb-note" style="padding-left:${pad}px">${ic('toolbox')}In your toolbox</div>`;
  const co = car && toolbox.tool(Toolbox.shopId(car.id, s.id));   // bought by someone else, co-owned with you
  if (co?.co) return `<div class="small tb-note" style="padding-left:${pad}px">${ic('toolbox')}In your toolbox (co-owned with ${esc(co.owner)})</div>`;
  const o = s.status === 'need' && toolbox.owned(s.name);
  return !o ? '' : o.co ? `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}You co-own “${esc(o.name)}” with ${esc(o.owner)}</div>`
    : o.owner ? `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}${esc(o.owner)} shares “${esc(o.name)}” with you</div>`
    : `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}You already have “${esc(o.name)}” in your toolbox</div>`;
}
/** where a shopping item is kept: what its toolbox entry says once bought (it can be changed there), else the item's own */
const shopKept = (s) => { const x = toolbox.tool(Toolbox.shopId(car.id, s.id)); return x ? x.keptAt || '' : s.keptAt || ''; };
/** a shopping row's "owned together" line: who owns it with the buyer and where it's kept */
function ownNote(s, pad) {
  const buyer = s.buyer || car.owner, o = (s.owners || []).filter(u => u !== buyer), kept = shopKept(s);
  if (!o.length && !kept) return '';
  return `<div class="small tb-note" style="padding-left:${pad}px">${ic('people')}${o.length ? `Owned together: ${[buyer, ...o].map(youOr).map(esc).join(', ')}` : ''}${kept ? `${o.length ? ' · ' : ''}${esc(keptLabel(kept))}` : ''}${o.length && s.status === 'need' ? ' <span class="faint">(in their toolboxes once it\'s bought)</span>' : ''}</div>`;
}
/** who owns a shopping item together with its buyer, and whose garage it's kept in */
async function shareShopItem(s, done) {
  const users = (await api('/api/users').catch(() => [])).map(u => u.user);
  const buyer = s.buyer || car.owner;
  const owners = new Set((s.owners || []).filter(u => u !== buyer && users.includes(u)));
  let kept = shopKept(s);
  openModal(`Owned together · ${s.name}`, `<div class="small" style="margin-bottom:6px">Tick who owns this together with <b>${esc(buyer === me.user ? 'you' : buyer)}</b> (${s.status === 'need' ? 'who buys it' : 'who bought it'}).
    Once it's <b>Ordered</b> or <b>Have it</b> it's in each of your toolboxes${s.kind === 'tool' ? '' : ', under <b>Parts owned together</b>'}, even if the car isn't shared with them.</div>
    <div class="mlist" id="ssh"></div>
    <div class="row" style="margin-top:8px;gap:8px"><span>Kept at</span><select class="field" id="ssk" style="width:auto"></select></div>
    ${toolbox.groups.length ? `<div class="small" style="margin-top:8px">Tick a whole group: ${toolbox.groups.map(g => `<a href="#" data-g="${esc(g.id)}">${esc(g.name)}</a>`).join(' · ')}</div>` : ''}`, true);
  const save = () => { ws.updateShop(s.id, { owners: [...owners], keptAt: kept }); done(); };
  const draw = () => {
    const box = $('#ssh');
    const others = users.filter(u => u !== buyer);
    box.innerHTML = others.length ? '' : '<div class="empty">No other accounts yet. An admin can add them under your name › Manage accounts.</div>';
    for (const u of others) {
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${owners.has(u) ? 'checked' : ''}><span style="flex:1">${esc(youOr(u))}</span></label>`);
      $('input', r).onchange = (e) => { if (e.target.checked) owners.add(u); else { owners.delete(u); if (kept === u) kept = ''; } save(); draw(); };
      box.append(r);
    }
    const people = [buyer, ...owners];
    const sel = $('#ssk');
    sel.innerHTML = `<option value="">–</option>${people.map(u => `<option value="${esc(u)}">${u === me.user ? 'Your place' : esc(u) + "'s"}</option>`).join('')}<option value="floats">Floats between you</option>`;
    sel.value = people.includes(kept) || kept === 'floats' ? kept : '';
    sel.onchange = () => { kept = sel.value; save(); };
  };
  $$('[data-g]', $('#modal-body')).forEach(a => a.onclick = (e) => {
    e.preventDefault();
    for (const u of toolbox.group(a.dataset.g)?.members || []) if (u !== buyer) owners.add(u);
    save();
    draw();
  });
  draw();
}
function renderShopping(el, t) {
  const filter = t.filter || 'all';
  // project filter: t.pjs = project ids (and 'none' = not on a project) to show; empty = every item. The totals and the
  // "to buy" copy follow it, so picking one project shows what that project still needs and what it has cost.
  const pjOf = (s) => (s.project && ws.project(s.project) ? s.project : 'none');
  const pjCount = {};
  for (const x of ws.shopping) pjCount[pjOf(x)] = (pjCount[pjOf(x)] || 0) + 1;
  t.pjs = (t.pjs || []).filter(id => pjCount[id]);   // forget projects that no longer have items
  const pjOn = new Set(t.pjs);
  const base = pjOn.size ? ws.shopping.filter(x => pjOn.has(pjOf(x))) : ws.shopping;
  const items = base.filter(s => filter === 'all' || s.status === filter || s.kind === filter);
  const need = base.filter(s => s.status === 'need');
  const sum = (a) => a.reduce((x, s) => x + money(s.price) * (s.qty || 1), 0);
  const bought = base.filter(s => s.status !== 'need');
  const shared = carPeople().length > 0;
  const pjChips = ws.projects.filter(p => pjCount[p.id]).sort((a, b) => a.title.localeCompare(b.title));
  const pjNames = [...pjOn].map(id => (id === 'none' ? 'not on a project' : ws.project(id)?.title || '')).filter(Boolean);
  el.innerHTML = `<div class="shop">
    <h1>Shopping list · ${esc(car.name)}${pjNames.length ? `<span class="shop-pjh"> · ${pjNames.map(esc).join(', ')}</span>` : ''}</h1>
    <div class="shop-summary">
      <div class="stat"><b>${need.length}</b><span>to buy</span></div>
      <div class="stat"><b>${fmtMoney(sum(need))}</b><span>est. to buy</span></div>
      <div class="stat"><b>${base.filter(s => s.status === 'ordered').length}</b><span>ordered</span></div>
      <div class="stat total"><b>${fmtMoney(sum(bought))}</b><span>spent / ordered</span>${spentSplit(bought.map(s => [s.buyer, money(s.price) * (s.qty || 1)]))}</div>
    </div>
    <div class="shop-tools">
      <div><h4>Find parts & tools</h4>
        <div class="row"><input class="field" id="fq" placeholder="e.g. brake caliper, torque wrench, or paste a product link" style="flex:1"></div>
        <div class="btnrow" style="margin-top:5px"><button class="btn primary" id="f-ra">Compare prices</button><button class="btn" id="f-az">Amazon ↗</button><button class="btn" id="f-hf">Harbor Freight ↗</button><button class="btn" id="f-sm">Summit ↗</button></div>
        <div class="small" style="margin-top:5px">Compare puts RockAuto and PartsGeek listings for this car side by side. Paste a RockAuto or PartsGeek link (or most store links) to fill in the item below. Amazon, Harbor Freight and Summit open in a new tab; clip items back with the bookmark on the right.</div></div>
      <div class="desk-only"><h4>Clip from any store</h4>${clipperBlock()}</div>
      <div class="phone-only"><h4>Add from your phone's browser</h4><div class="small">Share a product page to Peeg from the Share menu. <a href="#" id="sh-phone">How to set it up</a></div></div>
    </div>
    <form class="shop-add" id="shopadd" autocomplete="off">
      <input name="name" placeholder="Item (e.g. front brake pads)" required>
      <select name="kind"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply / fluid</option></select>
      <input name="url" placeholder="Paste a link: fills in the rest">
      <input name="price" placeholder="Price">
      <input name="qty" type="number" min="1" value="1">
      <span id="sa-part"></span>
      <button class="btn primary">Add</button>
      <div class="shop-look hidden" id="sa-look"></div>
    </form>
    <div class="filters">${['all', 'need', 'ordered', 'have', 'part', 'tool', 'supply'].map(f => `<button class="btn sm ${filter === f ? 'primary' : ''}" data-f="${f}">${{ all: 'All', need: 'To buy', ordered: 'Ordered', have: 'Have', part: 'Parts', tool: 'Tools', supply: 'Supplies' }[f]}</button>`).join('')}
      <span class="spacer"></span><button class="btn sm" id="copylist">Copy “to buy” list</button></div>
    ${pjChips.length ? `<div class="filters shop-pjf"><span class="small" title="Show only the items for these projects (pick one or more)">Projects:</span>
      <button class="btn sm ${pjOn.size ? '' : 'primary'}" data-pjf="">All</button>
      ${pjChips.map(p => `<button class="btn sm ${pjOn.has(p.id) ? 'primary' : ''}" data-pjf="${esc(p.id)}" title="${esc(PSTATUS[p.status] || '')} · click to show / hide its items">${I.projects} ${esc(p.title)} <span class="faint">${pjCount[p.id]}</span></button>`).join('')}
      ${pjCount.none ? `<button class="btn sm ${pjOn.has('none') ? 'primary' : ''}" data-pjf="none">No project <span class="faint">${pjCount.none}</span></button>` : ''}
      ${pjOn.size === 1 && !pjOn.has('none') ? `<span class="small faint">Items you add now go on ${esc(ws.project(t.pjs[0]).title)}.</span>` : ''}</div>` : ''}
    <table class="stable"><thead><tr><th>Item</th><th>Type</th><th>For</th><th>Source</th><th>Price</th><th>Qty</th><th>Status${shared ? ' / bought by' : ''}</th><th></th></tr></thead><tbody id="sbody"></tbody></table>
    ${items.length ? '' : '<div class="empty">Nothing here yet.</div>'}</div>`;
  const fq = () => $('#fq', el).value.trim();
  const form = $('#shopadd', el), look = $('#sa-look', el);
  const picker = partPicker({ value: t.draftPart || '', onChange: (id) => { t.draftPart = id; } });
  $('#sa-part', el).replaceWith(picker);
  // details read from a pasted link; `auto` remembers what we filled so a user's own edits are never overwritten
  let extra = null, seq = 0;
  const auto = {};
  const put = (k, v) => { const inp = form[k]; if (v && (!inp.value || inp.value === auto[k])) { inp.value = v; auto[k] = v; } };
  const apply = (f) => {
    put('name', f.name);
    put('price', f.price);
    if (form.kind.value === (auto.kind || 'part')) { form.kind.value = f.kind; auto.kind = f.kind; }
    picker.setSuggest(f.parts);
    if (f.parts[0] && picker.value === (auto.part || '')) { picker.value = f.parts[0]; auto.part = f.parts[0]; t.draftPart = f.parts[0]; }
    extra = { pn: f.pn, img: f.img, notes: f.notes, source: f.source, url: f.url, from: form.url.value.trim() };
    form.url.value = f.url; extra.from = f.url;
    const chips = f.parts.map(id => `<button type="button" class="btn sm ${id === picker.value ? 'primary' : ''}" data-pp="${id}">${esc(pname(id))}</button>`).join('');
    $('#sa-parts', look) && ($('#sa-parts', look).innerHTML = chips ? `<span class="faint">For part:</span> ${chips}` : '');
    $$('[data-pp]', look).forEach(b => b.onclick = () => { picker.value = b.dataset.pp; t.draftPart = b.dataset.pp; apply(f); });
  };
  const lookup = async (url) => {
    const my = ++seq;
    look.classList.remove('hidden');
    look.innerHTML = '<span class="spinner"></span> <span class="small">Reading the link… (RockAuto may need ~20 s the first time to learn a car\'s part types)</span>';
    const r = await lookupLink(url);
    if (my !== seq || !look.isConnected) return;
    if (r.error || r.blocked || r.note) {
      look.innerHTML = `<span class="small">${esc(r.error ? "Couldn't read that link: " + r.error : r.note)}</span>`;
      extra = { source: sourceOf(url), url, from: url };
      return;
    }
    const n = r.choices?.length || 0;
    const one = !r.choices ? linkFields(r) : n === 1 ? linkFields(r, r.choices[0]) : null;
    look.innerHTML = `${one?.img ? `<img src="${esc(one.img)}" referrerpolicy="no-referrer" alt="">` : ''}
      <div class="shop-look-b">
        ${one ? `<div><span class="src ${esc((one.source || '').split(' ')[0])}">${esc(one.source || 'link')}</span> <b>${esc(one.name)}</b>${one.price ? ` · <b style="color:var(--orange-t)">${esc(one.price)}</b>` : ''}${one.pn ? ` · <span class="mono">#${esc(one.pn)}</span>` : ''}</div>
          ${one.notes ? `<div class="small">${esc(one.notes)}</div>` : ''}`
        : `<div><span class="src ${esc(r.source)}">${esc(r.source)}</span> <b>${esc(r.name || 'Catalog page')}</b> · ${n ? `${n} listings on this page. Pick yours:` : 'no listings found on this page'}</div>
          ${n ? `<select class="field" id="sa-choice" style="max-width:100%"><option value="">Pick a listing…</option>${r.choices.map((it, i) => `<option value="${i}">${esc([it.mfr, it.pn].filter(Boolean).join(' '))}${it.price ? ' – ' + esc(it.price) : ''}${it.desc ? ' – ' + esc(it.desc.slice(0, 70)) : ''}${it.notes ? ' (' + esc(it.notes.slice(0, 50)) + ')' : ''}</option>`).join('')}</select>` : ''}`}
        <div class="row" id="sa-parts" style="gap:4px;margin-top:3px"></div>
      </div>`;
    if (one) apply(one);
    else {
      apply(linkFields(r));
      const sel = $('#sa-choice', look);
      if (sel) sel.onchange = () => { if (sel.value === '') return; const f = linkFields(r, r.choices[+sel.value]); apply(f); };
    }
  };
  form.url.addEventListener('paste', () => setTimeout(() => isLink(form.url.value) && lookup(form.url.value.trim())));
  form.url.addEventListener('change', () => { if (isLink(form.url.value) && form.url.value.trim() !== extra?.from) lookup(form.url.value.trim()); });
  const linkFromFind = () => { form.url.value = fq(); $('#fq', el).value = ''; lookup(form.url.value); form.name.focus(); };
  $('#fq', el).addEventListener('paste', () => setTimeout(() => isLink(fq()) && linkFromFind()));
  $('#f-ra', el).onclick = () => (isLink(fq()) ? linkFromFind() : openFinder({ q: fq() }));
  $('#f-az', el).onclick = () => window.open(amazonUrl(fq() ? carQuery(fq()) : carQuery('parts')), '_blank', 'noopener');
  $('#f-hf', el).onclick = () => window.open(harborFreightUrl(fq() || 'automotive tools'), '_blank', 'noopener');
  $('#f-sm', el).onclick = () => window.open(summitUrl(carQuery(fq() || 'parts')), '_blank', 'noopener');
  $('#sh-phone', el).onclick = (e) => { e.preventDefault(); showPhoneHelp(); };
  $('#fq', el).onkeydown = (e) => { if (e.key === 'Enter') $('#f-ra', el).click(); };
  $$('.filters [data-f]', el).forEach(b => b.onclick = () => { t.filter = b.dataset.f; renderShopping(el, t); });
  // each project chip toggles (pick one or several); All clears them
  $$('[data-pjf]', el).forEach(b => b.onclick = () => {
    const id = b.dataset.pjf;
    t.pjs = !id ? [] : pjOn.has(id) ? t.pjs.filter(x => x !== id) : [...t.pjs, id];
    renderShopping(el, t);
  });
  $('#copylist', el).onclick = () => {
    const txt = need.map(s => `- ${s.name}${s.pn ? ' [' + s.pn + ']' : ''}${s.qty > 1 ? ' x' + s.qty : ''}${s.price ? ' – ' + s.price : ''}${s.url ? ' ' + s.url : ''}`).join('\n');
    navigator.clipboard.writeText(txt).then(() => toast('Copied'));
  };
  $('#shopadd', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    const url = f.url.value.trim();
    const x = extra && extra.from === url ? { pn: extra.pn || '', img: extra.img || '', notes: extra.notes || '', source: extra.source || '' } : {};
    const pj = pjOn.size === 1 && !pjOn.has('none') ? [...pjOn][0] : null;
    ws.addShop({ name: f.name.value.trim(), kind: f.kind.value, url: url ? cleanUrl(url) : '', price: f.price.value.trim(), qty: +f.qty.value || 1, part: picker.value || null, ...(pj ? { project: pj } : {}), ...x });
    t.draftPart = '';
    renderShopping(el, t);
  };
  const tb = $('#sbody', el);
  for (const s of items) {
    const tr = h(`<tr class="${esc(s.status)}">
      <td class="name"><div>${s.img ? `<img src="${esc(s.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input value="${esc(s.name)}"></div>${s.pn ? `<div class="small mono" style="padding-left:${s.img ? 42 : 6}px">#${esc(s.pn)}</div>` : ''}${s.notes ? `<div class="small" style="padding-left:${s.img ? 42 : 6}px">${esc(s.notes)}</div>` : ''}${toolNote(s, s.img ? 42 : 6)}${ownNote(s, s.img ? 42 : 6)}${s.project && ws.project(s.project) ? `<div class="small" style="padding-left:${s.img ? 42 : 6}px"><a href="#" data-openpj="${esc(s.project)}">${ic('projects')}${esc(ws.project(s.project).title)}</a></div>` : ''}</td>
      <td><select data-k="kind"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select></td>
      <td class="for"><span class="pp-slot"></span>${s.part ? `<button class="hbtn" data-part="${esc(s.part)}" title="Show on the car">${I.target}</button>` : ''}</td>
      <td>${s.url ? `<a href="${extLink(s.url)}" target="_blank" rel="noopener" class="src ${esc((s.source || '').split(' ')[0])}">${esc(s.source || sourceOf(s.url) || 'link')} ↗</a>` : `<input data-k="url" placeholder="paste link" style="width:120px">`}</td>
      <td><input data-k="price" value="${esc(s.price)}" style="width:76px"></td>
      <td><input data-k="qty" type="number" min="1" value="${s.qty || 1}" style="width:50px"></td>
      <td><select data-k="status"><option value="need">To buy</option><option value="ordered">Ordered</option><option value="have">Have it</option></select>${shared && s.status !== 'need' ? `<div class="buyer">${buyerSel(s.buyer || '', 'data-k="buyer" title="Who bought it"')}</div>` : ''}</td>
      <td style="white-space:nowrap">
        ${s.kind === 'tool' ? `<a class="btn sm" href="${harborFreightUrl(s.name)}" target="_blank" rel="noopener" title="Search Harbor Freight">HF ↗</a>` : `<button class="btn sm" data-a="ra" title="Look up on RockAuto">RA</button>`}
        <a class="btn sm" href="${amazonUrl(s.kind === 'tool' ? s.name : carQuery(s.name))}" target="_blank" rel="noopener" title="Search Amazon">AZ ↗</a>
        <button class="hbtn${(s.owners || []).length ? ' on' : ''}" data-a="own" title="Owned together with someone / whose garage it's kept in">${I.people}</button>
        ${s.url ? `<button class="hbtn" data-a="unlink" title="Change link">${I.pencil}</button>` : ''}
        <button class="hbtn" data-a="del" title="Remove">✕</button></td></tr>`);
    $('[data-k=kind]', tr).value = s.kind;
    $('[data-k=status]', tr).value = s.status;
    $('td.name input', tr).onchange = (e) => ws.updateShop(s.id, { name: e.target.value });
    $('.pp-slot', tr).replaceWith(partPicker({ value: s.part || '', placeholder: '—', onChange: (id) => { ws.updateShop(s.id, { part: id || null }); renderShopping(el, t); } }));
    $$('[data-k]', tr).forEach(inp => inp.onchange = async () => {
      const k = inp.dataset.k, v = k === 'qty' ? +inp.value : k === 'url' ? cleanUrl(inp.value) : inp.value;
      ws.updateShop(s.id, k === 'url' ? { url: v, source: sourceOf(v) } : { [k]: v });
      if (k === 'url' && isLink(v)) await fillShopFromLink(ws.shopping.find(x => x.id === s.id) || s, v);
      if (['status', 'url', 'kind', 'buyer'].includes(k)) renderShopping(el, t);
    });
    const pl = $('[data-part]', tr);
    if (pl) pl.onclick = (e) => { e.preventDefault(); selectPart(s.part, { focus: true }); };
    const ra = $('[data-a=ra]', tr);
    if (ra) ra.onclick = () => openFinder(s.pn && s.source !== 'Amazon' ? { partnum: s.pn, part: s.part, replace: s.id } : { q: s.name, part: s.part, replace: s.id });
    const ul = $('[data-a=unlink]', tr);
    if (ul) ul.onclick = async () => {
      const v = prompt('Product link', s.url);
      if (v === null) return;
      const url = v.trim() ? cleanUrl(v) : '';
      ws.updateShop(s.id, { url, source: url ? sourceOf(url) : '' });
      if (isLink(url)) await fillShopFromLink(ws.shopping.find(x => x.id === s.id) || s, url);
      renderShopping(el, t);
    };
    $('[data-a=own]', tr).onclick = () => shareShopItem(s, () => renderShopping(el, t));
    const op = $('[data-openpj]', tr);
    if (op) op.onclick = (e) => { e.preventDefault(); openProject(op.dataset.openpj); };
    $('[data-a=del]', tr).onclick = () => { ws.deleteShop(s.id); renderShopping(el, t); trashed(s.id, `“${s.name || 'Item'}”`); };
    tb.append(tr);
  }
}

// ---------------------------------------------------------------- parts finder (RockAuto live + Amazon / HF)
const STORES = {
  az: { name: 'Amazon', url: amazonUrl, carQ: true, kind: 'part', ph: 'amazon.com/dp/…' },
  hf: { name: 'Harbor Freight', url: harborFreightUrl, carQ: false, kind: 'tool', ph: 'harborfreight.com/…' },
  sm: { name: 'Summit Racing', url: summitUrl, carQ: true, kind: 'part', ph: 'summitracing.com/parts/…' },
};
function openFinder({ q = '', partnum = '', part = null, replace = null, label = '', source } = {}) {
  const partLabel = part ? pname(part) : '';
  source ||= partnum ? 'ra' : 'cmp';
  openModal(`Find parts · ${car.name}${partLabel ? ' · ' + partLabel : ''}`, `
    <div class="grp srctabs" id="srct"><button data-s="cmp">Compare prices</button><button data-s="ra">RockAuto</button><button data-s="az">Amazon</button><button data-s="hf">Harbor Freight</button><button data-s="sm">Summit Racing</button></div>
    <div id="srcbody"></div>`);
  const body = $('#srcbody');
  const tabs = $$('#srct button');
  const show = (s) => {
    tabs.forEach(b => b.classList.toggle('on', b.dataset.s === s));
    if (s === 'cmp') return comparePane(body, { q: q || label || partLabel, part, replace });
    if (s === 'ra') return raPane(body, { q, partnum, part, replace, label });
    storePane(body, s, { q: q || label || partLabel, part, replace });
  };
  tabs.forEach(b => b.onclick = () => show(b.dataset.s));
  show(source);
}

// side-by-side listings from every store the server can read (RockAuto + PartsGeek)
function comparePane(body, { q, part, replace }) {
  const cmpState = { stores: {}, filter: '', pos: 'all', sort: 'price', show: { RockAuto: true, PartsGeek: true } };
  body.innerHTML = `
    <div class="row"><input class="field" id="cq" value="${esc(q)}" placeholder="Part type, e.g. brake pads, water pump" style="flex:1"><button class="btn primary" id="cgo">Compare prices</button></div>
    <div id="cstores" class="cmp-stores"></div>
    <div id="cfilt" class="row" style="margin:6px 0"></div>
    <div id="cref"></div>
    <div id="cres"></div>
    <div class="small" style="margin-top:10px">RockAuto and PartsGeek are read live for this car (cached 6 h). Amazon, Harbor Freight and Summit Racing block automated lookups, so they aren't in this table; items you save from them (clipper or pasted link) appear under “Saved from other stores”.</div>`;
  const cq = $('#cq', body);
  const run = async () => {
    const v = cq.value.trim();
    if (!v) return;
    $('#cstores', body).innerHTML = '<span class="spinner"></span> <span class="small">Reading RockAuto and PartsGeek… (a car\'s first RockAuto lookup reads its whole catalog, ~20 s)</span>';
    $('#cres', body).innerHTML = '';
    const r = await fetch(`/api/compare?car=${car.id}&q=${encodeURIComponent(v)}`).then(x => x.json()).catch(e => ({ error: String(e) }));
    if (r.error) { $('#cstores', body).innerHTML = `<div class="empty">${esc(r.error)}</div>`; return; }
    cmpState.stores = {
      RockAuto: { ...(r.rockauto || { types: [], items: [], error: car.rockauto ? '' : 'not linked (Car settings › RockAuto catalog)' }), api: 'rockauto' },
      PartsGeek: { ...(r.partsgeek || { types: [], items: [] }), api: 'partsgeek' },
    };
    drawStores();
    draw();
  };
  const drawStores = () => {
    const box = $('#cstores', body);
    box.innerHTML = '';
    for (const [name, st] of Object.entries(cmpState.stores)) {
      const prices = st.items.map(i => money(i.price)).filter(Boolean);
      const el = h(`<div class="cmp-store"><label class="row" style="gap:4px"><input type="checkbox" ${cmpState.show[name] ? 'checked' : ''}> <span class="src ${name}">${name}</span></label>
        ${st.error ? `<span class="small">${esc(st.error)}</span>` : st.types.length ? `<select class="field" style="width:auto;max-width:220px">${st.types.map((t, i) => `<option value="${i}" ${st.chosen && t.url === st.chosen.url ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
        <span class="small">${st.items.length} listings${prices.length ? ` · from <b style="color:var(--orange-t)">${fmtMoney(Math.min(...prices))}</b>` : ''}</span>
        ${st.chosen ? `<a class="hbtn" href="${extLink(st.chosen.url)}" target="_blank" rel="noopener" title="Open on ${name}">↗</a>` : ''}` : '<span class="small">no matching part type</span>'}</div>`);
      $('input', el).onchange = (e) => { cmpState.show[name] = e.target.checked; draw(); };
      const sel = $('select', el);
      if (sel) sel.onchange = async () => {
        const t = st.types[+sel.value];
        $('#cres', body).innerHTML = '<div class="empty"><span class="spinner"></span></div>';
        const lr = await fetch(`/api/${st.api}/list?car=${car.id}&url=${encodeURIComponent(t.url)}`).then(x => x.json()).catch(e => ({ error: String(e), items: [] }));
        st.chosen = t;
        st.items = (lr.items || []).map(it => ({ ...it, src: name, url: it.url || t.url }));
        drawStores(); draw();
      };
      box.append(el);
    }
  };
  const draw = () => {
    const f = $('#cfilt', body);
    if (!f.childElementCount) {
      f.innerHTML = `<input class="field" id="cf" placeholder="Filter brand, part #, notes…" style="width:220px">
        <div class="grp" id="cpos"><button data-p="all" class="on">All</button><button data-p="front">Front</button><button data-p="rear">Rear</button></div>
        <select class="field" id="csort" style="width:auto"><option value="price">Price: low to high</option><option value="-price">Price: high to low</option><option value="brand">Brand</option></select>
        <span class="spacer"></span><span class="small" id="ccount"></span>`;
      $('#cf', f).oninput = debounce(e => { cmpState.filter = e.target.value.toLowerCase(); draw(); }, 150);
      $$('#cpos button', f).forEach(b => b.onclick = () => { cmpState.pos = b.dataset.p; $$('#cpos button', f).forEach(x => x.classList.toggle('on', x === b)); draw(); });
      $('#csort', f).onchange = (e) => { cmpState.sort = e.target.value; draw(); };
    }
    let rows = Object.entries(cmpState.stores).filter(([n]) => cmpState.show[n]).flatMap(([, st]) => st.items);
    const hay = (i) => [i.mfr, i.pn, i.desc, i.notes].join(' ').toLowerCase();
    if (cmpState.filter) rows = rows.filter(i => hay(i).includes(cmpState.filter));
    if (cmpState.pos !== 'all') rows = rows.filter(i => { const t = hay(i); const fr = /\bfront\b/.test(t), re = /\brear\b/.test(t); return cmpState.pos === 'front' ? fr || !re : re || !fr; });
    const pr = (i) => money(i.price) || Infinity;
    rows.sort(cmpState.sort === 'brand' ? (a, b) => a.mfr.localeCompare(b.mfr) || pr(a) - pr(b) : cmpState.sort === '-price' ? (a, b) => (money(b.price) || 0) - (money(a.price) || 0) : (a, b) => pr(a) - pr(b));
    $('#ccount', f).textContent = rows.length + ' listings';
    const res = $('#cres', body);
    res.innerHTML = '';
    const saved = part ? ws.shopping.filter(s => s.part === part && !['RockAuto', 'PartsGeek'].includes(s.source) && s.price) : [];
    if (saved.length) {
      res.append(h(`<div class="grp-h" style="padding-left:0">Saved from other stores</div>`));
      res.append(h(`<table class="stable cmp">${saved.map(s => `<tr><td>${s.img ? `<img src="${esc(s.img)}" referrerpolicy="no-referrer" class="cmp-img">` : ''}</td><td><span class="src ${esc((s.source || '').split(' ')[0])}">${esc(s.source || 'link')}</span></td><td colspan="3">${esc(s.name)}</td><td class="cmp-p">${esc(s.price)}</td><td>${s.url ? `<a class="hbtn" href="${extLink(s.url)}" target="_blank" rel="noopener">↗</a>` : ''}</td></tr>`).join('')}</table>`));
    }
    if (!rows.length) { res.append(h(`<div class="empty">No listings${cmpState.filter || cmpState.pos !== 'all' ? ' match the filters' : ''}.</div>`)); return; }
    const t = h(`<table class="stable cmp"><thead><tr><th></th><th>Store</th><th>Brand</th><th>Part #</th><th>Description</th><th>Price</th><th></th></tr></thead><tbody></tbody></table>`);
    const best = Math.min(...rows.map(pr));
    rows.slice(0, 200).forEach(it => {
      const tr = h(`<tr><td>${it.img ? `<img src="${esc(it.img)}" loading="lazy" referrerpolicy="no-referrer" class="cmp-img">` : ''}</td>
        <td><span class="src ${esc(it.src)}">${esc(it.src)}</span></td><td><b style="font-weight:500">${esc(it.mfr)}</b></td><td class="mono small">${esc(it.pn)}</td>
        <td class="cmp-d">${esc(it.desc)}${it.notes ? `<div class="small">${esc(it.notes)}</div>` : ''}</td>
        <td class="cmp-p ${pr(it) === best ? 'best' : ''}">${esc(it.price || '—')}${it.list && it.list !== it.price ? `<div class="small" style="text-decoration:line-through">${esc(it.list)}</div>` : ''}</td>
        <td style="white-space:nowrap">${it.info ? `<a class="hbtn" href="${extLink(it.info)}" target="_blank" rel="noopener" title="Open listing">↗</a>` : ''}<button class="btn sm primary">${replace ? 'Use' : '+ List'}</button></td></tr>`);
      $('button', tr).onclick = () => {
        const st = cmpState.stores[it.src];
        const fields = { name: `${st.chosen?.name || q} – ${it.mfr} ${it.pn}`.trim(), kind: 'part', part, pn: it.pn, price: it.price, url: it.url, source: it.src, img: it.img, notes: [it.desc, it.notes].filter(Boolean).join(' · ') };
        if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
        toast(replace ? 'Shopping item updated' : 'Added to shopping list');
        refreshShoppingTab();
      };
      $('tbody', t).append(tr);
    });
    res.append(t);
  };
  // OEM reference price from the manual
  if (part && manual.keys.length) {
    const p = PART_BY_ID[part];
    Promise.all((p.terms.length ? p.terms.slice(0, 2) : [p.kw[0] || p.name]).map(x => manual.partsInfo(x))).then(a => {
      const rows = a.flat().filter((o, i, arr) => arr.findIndex(x => x.oem === o.oem) === i).slice(0, 4);
      if (!rows.length || !$('#cref', body)) return;
      $('#cref', body).innerHTML = `<div class="cmp-ref"><b>OEM reference</b> ${rows.map(o => `<span>${esc(o.component)} ${esc(o.part)}: <span class="mono">${esc(o.oem)}</span> ${o.price ? '$' + esc(o.price) : ''}</span>`).join(' · ')} <span class="faint">(old dealer list prices)</span></div>`;
    });
  }
  $('#cgo', body).onclick = run;
  cq.onkeydown = (e) => { if (e.key === 'Enter') run(); };
  if (q) run();
}

function storePane(body, s, { q, part, replace }) {
  const S = STORES[s];
  const name = S.name;
  const url = S.url;
  body.innerHTML = `
    <div class="row"><input class="field" id="sq" value="${esc(S.carQ ? carQuery(q) : q)}" style="flex:1"><button class="btn primary" id="sgo">Search ${name} ↗</button></div>
    <div class="small" style="margin:6px 0 12px">${name} blocks automated lookups, so its search opens in a new tab. Found it? Paste the link below, or click the clipper bookmark on the product page.</div>
    <div class="pp"><div class="pp-b">
      <div class="prop"><label>Product link</label><input class="field" id="sl" placeholder="https://www.${S.ph}"></div>
      <div class="prop"><label>Name</label><input class="field" id="sn" value="${esc(q)}"></div>
      <div class="prop"><label>Price</label><input class="field" id="sp" placeholder="$"></div>
      <div class="prop"><label>Type</label><select class="field" id="sk">${['part', 'tool', 'supply'].map(k => `<option value="${k}" ${S.kind === k ? 'selected' : ''}>${{ part: 'Part', tool: 'Tool', supply: 'Supply / fluid' }[k]}</option>`).join('')}</select></div>
      <div class="row" style="margin-left:98px"><button class="btn primary" id="sadd">${replace ? 'Use for this item' : 'Add to shopping list'}</button></div>
    </div></div>
    <div class="pp" style="margin-top:8px"><div class="pp-b"><b>Clipper</b>${clipperBlock()}</div></div>`;
  $('#sgo', body).onclick = () => window.open(url($('#sq', body).value), '_blank', 'noopener');
  $('#sq', body).onkeydown = (e) => { if (e.key === 'Enter') $('#sgo', body).click(); };
  $('#sadd', body).onclick = () => {
    const link = $('#sl', body).value.trim();
    if (!link && !$('#sn', body).value.trim()) return toast('Paste a link or enter a name');
    const fields = { name: $('#sn', body).value.trim() || link, url: cleanUrl(link), price: $('#sp', body).value.trim(), kind: $('#sk', body).value, part, source: link ? sourceOf(link) : name };
    if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
    toast(replace ? 'Item updated' : 'Added to shopping list');
    closeModal();
    refreshShoppingTab();
  };
}
function refreshShoppingTab() { const t = state.tabs.find(x => x.id === 'shopping'); if (t && state.active === 'shopping') renderDoc(t); }
function raPane(body, { q, partnum, part, replace, label }) {
  if (!car.rockauto) {
    body.innerHTML = `<div class="empty">This car isn't linked to a RockAuto catalog yet. <a href="#" id="go-ra">Car settings › RockAuto catalog › Find</a></div>
      <div class="row"><input class="field" id="rapn" placeholder="…or search by part number" value="${esc(partnum)}" style="width:240px"><button class="btn" id="rapngo">Search #</button></div><div id="rares"></div>`;
    $('#go-ra', body).onclick = (e) => { e.preventDefault(); closeModal(); setProp('car', true); };
  } else {
    body.innerHTML = `
      <div class="row">
        <input class="field" id="raq" placeholder="Part type (e.g. brake pad, water pump)" value="${esc(q)}" style="flex:2">
        <button class="btn primary" id="rago">Find part types</button>
        <span class="faint">or</span>
        <input class="field" id="rapn" placeholder="Part number" value="${esc(partnum)}" style="flex:1">
        <button class="btn" id="rapngo">Search #</button>
      </div>
      <div class="ra-types" id="ratypes"></div>
      <div id="rares"></div>
      <div class="small" style="margin-top:10px">Read live from rockauto.com for this car and cached for 6 hours. Prices and stock change; buying happens on their site.</div>`;
  }
  const types = $('#ratypes', body), res = $('#rares', body);
  const show = (data, sourceUrl, typeName) => {
    if (data.error) { res.innerHTML = `<div class="empty">RockAuto lookup failed: ${esc(data.error)}</div>`; return; }
    const items = data.items || [];
    if (!items.length) { res.innerHTML = `<div class="empty">No listings. <a href="${extLink(sourceUrl)}" target="_blank" rel="noopener">Open on RockAuto ↗</a></div>`; return; }
    res.innerHTML = `<div class="row" style="margin-bottom:6px"><b>${items.length} listings</b><span class="spacer"></span><a class="btn sm" href="${extLink(sourceUrl)}" target="_blank" rel="noopener">Open on RockAuto ↗</a></div><div class="ra-grid"></div>`;
    const grid = $('.ra-grid', res);
    items.forEach(it => {
      const card = h(`<div class="ra-card">${it.img ? `<img src="${esc(it.img)}" loading="lazy" referrerpolicy="no-referrer" alt="">` : ''}
        <div><b>${esc(it.mfr)}</b> <span class="mono">${esc(it.pn)}</span></div>
        <div class="n">${esc([it.desc, it.notes].filter(Boolean).join(' · '))}</div>
        <div class="row"><span class="p">${esc(it.price || '')}</span><span class="spacer"></span>
          ${it.info ? `<a class="hbtn" href="${extLink(it.info)}" target="_blank" rel="noopener">info ↗</a>` : ''}
          <button class="btn sm primary">${replace ? 'Use this' : '+ List'}</button></div></div>`);
      $('button', card).onclick = () => {
        const fields = { name: `${typeName || label || q || 'Part'} – ${it.mfr} ${it.pn}`.trim(), kind: 'part', part, pn: it.pn, price: it.price.startsWith('$') ? it.price : '', url: sourceUrl, source: 'RockAuto', img: it.img, notes: [it.desc, it.notes].filter(Boolean).join(' · ') };
        if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
        toast(replace ? 'Shopping item updated' : 'Added to shopping list');
        refreshShoppingTab();
      };
      grid.append(card);
    });
  };
  const loadType = async (tp, btn) => {
    $$('button', types).forEach(b => b.classList.toggle('on', b === btn));
    res.innerHTML = '<div class="empty"><span class="spinner"></span> Loading listings from RockAuto…</div>';
    const r = await fetch(`/api/rockauto/list?car=${car.id}&url=${encodeURIComponent(tp.url)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
    show(r, tp.url, tp.name);
  };
  const findTypes = async () => {
    const v = $('#raq', body)?.value.trim();
    if (!v) return;
    types.innerHTML = '<span class="spinner"></span> <span class="small">Finding part types (the first lookup for a car reads its whole catalog, ~20 s)…</span>';
    res.innerHTML = '';
    const r = await fetch(`/api/rockauto/types?car=${car.id}&q=${encodeURIComponent(v)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
    if (!Array.isArray(r)) { types.innerHTML = `<div class="empty">Couldn't reach RockAuto: ${esc(r.error || '')}</div>`; return; }
    types.innerHTML = r.length ? '' : '<div class="empty">No matching part types for this car. Try a simpler word.</div>';
    r.forEach((tp, i) => {
      const b = h(`<button title="${esc(tp.cat)}">${esc(tp.name)}</button>`);
      b.onclick = () => loadType(tp, b);
      types.append(b);
      if (i === 0) loadType(tp, b);
    });
  };
  const findPn = async () => {
    const v = $('#rapn', body).value.trim();
    if (!v) return;
    if (types) types.innerHTML = '';
    res.innerHTML = '<div class="empty"><span class="spinner"></span> Searching RockAuto for part number…</div>';
    const r = await fetch('/api/rockauto/partnum?q=' + encodeURIComponent(v)).then(r => r.json()).catch(e => ({ error: String(e) }));
    show(r, r.url || 'https://www.rockauto.com', label || ('#' + v));
  };
  $('#rago', body) && ($('#rago', body).onclick = findTypes);
  $('#raq', body) && ($('#raq', body).onkeydown = (e) => { if (e.key === 'Enter') findTypes(); });
  $('#rapngo', body).onclick = findPn;
  $('#rapn', body).onkeydown = (e) => { if (e.key === 'Enter') findPn(); };
  if (partnum) findPn(); else if (q && car.rockauto) findTypes();
}

// ================================================================ modal
function openModal(title, html, narrow = false) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('.modal-card').classList.toggle('narrow', narrow);
  $('.modal-card').classList.remove('mn-side');
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; $('.modal-card').classList.remove('mn-side'); }

// ================================================================ global search
function bindGlobalSearch() {
  const inp = $('#gsearch'), dd = $('#gresults');
  let items = [], kb = 0, seq = 0;
  const pick = (i) => { const it = items[i]; if (!it) return; dd.classList.add('hidden'); inp.blur(); document.body.classList.remove('msearch'); it.go(); };
  const draw = (groups) => {
    items = [];
    dd.innerHTML = '';
    for (const [name, list] of groups) {
      if (!list.length) continue;
      dd.append(h(`<div class="dd-group">${esc(name)}</div>`));
      for (const it of list) {
        const idx = items.length;
        items.push(it);
        const el = h(`<div class="dd-item ${idx === kb ? 'kb' : ''}">${it.html}</div>`);
        el.onmousedown = (e) => { e.preventDefault(); pick(idx); };
        dd.append(el);
      }
    }
    dd.classList.toggle('hidden', !items.length);
  };
  const run = debounce(async () => {
    const q = inp.value.trim();
    const my = ++seq;
    kb = 0;
    if (q.length < 2) { dd.classList.add('hidden'); return; }
    const ql = q.toLowerCase();
    const parts = carParts().filter(p => (pname(p.id) + ' ' + p.terms.join(' ') + ' ' + p.kw.join(' ')).toLowerCase().includes(ql)).slice(0, 6)
      .map(p => ({ html: `${esc(pname(p.id))}<small>Part · ${esc(LAYER_BY_ID[p.layer].name)}</small>`, go: () => selectPart(p.id, { focus: true }) }));
    const hist = ws.history.filter(e => historyHit(e, q)).slice(0, 5)
      .map(e => { const snip = !(e.title + ' ' + e.who + ' ' + e.notes).toLowerCase().includes(ql) && docSnippet(e, ql);
        return { html: `${esc(e.title)}<small>History · ${esc(e.date)}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · ${esc(BY[e.by] || e.by)}${e.who ? ' (' + esc(e.who) + ')' : ''}${snip ? ` · ${ic('doc')}${esc(snip)}` : ''}</small>`, go: () => openHistory({ focus: e.id, q: snip ? q : '' }) }; });
    const notes = ws.notes.filter(n => (n.title + ' ' + n.body).toLowerCase().includes(ql)).slice(0, 4)
      .map(n => ({ html: `${esc(n.title)}<small>Note · ${esc(stripMd(n.body).slice(0, 80))}</small>`, go: () => openNote(n.id) }));
    const secs = manual.findNodes(q, 6).map(e => ({ html: `${esc(e.t)} ${mBadge(e.m)}<small>${esc(e.path.slice(0, -1).join(' › '))}</small>`, go: () => openNode(e.m, e.node, e.path) }));
    draw([['Parts', parts], ['Manual sections', secs], ['Notes', notes], ['Service history', hist]]);
    const fts = await manual.search(q).catch(() => []);
    if (my !== seq) return;
    const ft = fts.slice(0, 8).map(r => ({ html: `${esc(r.title)} ${mBadge(r.m)}<small>${r.snippet.replace(/<(?!\/?mark>)[^>]*>/g, '')}</small>`, go: () => openPage(r.m, r.p, r.title) }));
    draw([['Parts', parts], ['Manual sections', secs], ['Notes', notes], ['Service history', hist], ['Manual text', ft]]);
  }, 180);
  inp.oninput = run;
  inp.onfocus = run;
  inp.onblur = () => setTimeout(() => dd.classList.add('hidden'), 150);
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      kb = (kb + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length);
      $$('.dd-item', dd).forEach((x, i) => x.classList.toggle('kb', i === kb));
    } else if (e.key === 'Enter') pick(kb);
    else if (e.key === 'Escape') { dd.classList.add('hidden'); inp.blur(); }
  };
}

function bindKeys() {
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#gsearch').focus(); $('#gsearch').select(); return; }
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable) return;
    if (e.key === 'Escape') {
      if (!$('#menupop').classList.contains('hidden')) return closeMenu();
      if (!$('#modal').classList.contains('hidden')) return closeModal();
      return viewer.select(null);
    }
    const k = e.key.toLowerCase();
    if (k === 't' && !e.ctrlKey) return togglePanel('left');
    if (k === 'n' && !e.ctrlKey) return togglePanel('right');
    if (state.active !== 'garage') return;
    if (k === 'x') toggleX();
    if (k === 'e') toggleE();
    if (k === 'i' || e.key === '/' || e.code === 'NumpadDivide') toggleI();
    if (k === 'f' || e.code === 'NumpadDecimal') { if (state.part) viewer.focusPart(state.part); }
    if (e.key === 'Home') goView('iso');
    const num = e.code.replace(/^(Numpad|Digit)/, '');
    if (num === '1') { e.preventDefault(); goView(e.ctrlKey ? 'rear' : 'front'); }
    if (num === '3') { e.preventDefault(); goView(e.ctrlKey ? 'left' : 'right'); }
    if (num === '7') { e.preventDefault(); goView(e.ctrlKey ? 'under' : 'top'); }
  });
}

boot().catch(err => {
  console.error(err);
  $('#props').innerHTML = `<div class="insp-empty"><h3>Couldn't start</h3><p>${esc(err.message)}</p><p>Make sure <code>server.py</code> is running and you opened <b>http://localhost:8765</b>.</p></div>`;
});
