import { Viewer, OUTER_LAYERS } from './viewer.js';
import { Manual, MANUAL_LABEL, MANUAL_SHORT, manualFits } from './manual.js';
import { Workspace, TRASH_DAYS, harborFreightUrl, amazonUrl, safeUrl } from './workspace.js';
import { PARTS, LAYERS, PART_BY_ID, LAYER_BY_ID, partName } from './parts.js';
import { TEMPLATES, templateInfo, templateOptions, tplKey, resolveAuto, CATALOG_INDEX } from './car.js';
import { BODY, BRANDS, catalogModels } from './catalog.js';
import { Toolbox } from './toolbox.js';
import { milesOf, moneyOf } from './num.js';
import { isDiag, kids, suspects, edge } from './diag.js';
import { changePassword, manageAccounts, renderAccounts, signOut } from './ui/accounts.js';
import { openNotify } from './ui/notify.js';
import { openTrackingSetup } from './ui/tracking.js';
import { actOpen, actRows, openActivity } from './ui/activity.js';
import { ckSum, newTroubleshooting, openChecklist, openCkBoard, renderChecklist, renderCkBoard } from './ui/checklists.js';
import { openFinder } from './ui/finder.js';
import { canBlackjack, openFun, renderFun, showClipperHelp, showPhoneHelp, showShortcuts } from './ui/fun.js';
import { BY, STATUS, fmtDate, fmtMiles, leftHistory, openHistory, partHistory, renderHistory } from './ui/history.js';
import { SCHED_ST, dueText, openMaint, renderMaint, schedList } from './ui/maint.js';
import { refreshGarageMode } from './ui/garagemode.js';
import { odoWarn } from './ui/odo.js';
import { openSpecs, renderSpecs, specsCard } from './ui/specs.js';
import { openFuel, renderFuel } from './ui/fuel.js';
import { renderSpending } from './ui/spending.js';
import { openAllCars, renderAllCars } from './ui/allcars.js';
import { openStoreRun, sendStoreRun } from './ui/storerun.js';
import { renderCodes } from './ui/codes.js';
import { leftQuick } from './ui/quick.js';
import { canUpload, openManuals, toggleLemon } from './ui/manuals.js';
import { openNote, renderNote } from './ui/notes.js';
import { openPage, renderPage, renderSection } from './ui/pages.js';
import { openShopping, renderShopping } from './ui/shopping.js';
import { photoStrip } from './ui/photos.js';
import { torqueOf, torquePanel } from './ui/torque.js';
import { leftProjects, localDay, openProject, openProjects, overdue, pct, pjOrder, renderProject, renderProjects, rk, stName } from './ui/projects.js';
import { checkTracking } from './ui/orders.js';
import { RECALLS, loadRecalls, openRecallCount, openRecalls, recallKey, renderRecalls } from './ui/recalls.js';
import { leftToolboxTree, openToolbox, renderToolbox } from './ui/toolbox.js';
import { dropTrashFiles, openTrash } from './ui/trash.js';
import { openGlovebox, renderGlovebox } from './ui/glovebox.js';
import { partCovers, warrantyPanel } from './ui/warranty.js';
import { openWear, renderWear, wearForPart, wearPanel } from './ui/wear.js';
import { openQuotes, renderQuotes } from './ui/quotes.js';
import { openWrapped, wrappedNudge, wrappedYear } from './ui/wrapped.js';
import { openSpotlight, toggleSpotlight } from './ui/spotlight.js';
import { startXmas, toggleXmas, xmasOn, xmasSeason } from './ui/xmas.js';


// ================================================================ helpers
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** a stored link for an href: only http(s) links, escaped; anything else becomes a dead link */
export const extLink = (u) => esc(safeUrl(u) || '#');
/** HTML from somewhere else (a manual page, rendered markdown) made safe to put in the page: DOMPurify, or when its CDN didn't
 *  load, a strict fallback that drops scripts, frames, forms and every on…= attribute / script link. */
export function cleanHtml(html) {
  if (window.DOMPurify) return window.DOMPurify.sanitize(html);
  const t = document.createElement('template');
  t.innerHTML = html;
  t.content.querySelectorAll('script,iframe,frame,frameset,object,embed,form,base,meta,link,style,svg,math,template').forEach(n => n.remove());
  for (const el of t.content.querySelectorAll('*')) for (const a of [...el.attributes]) {
    if (/^on/i.test(a.name) || (/^(href|src|action|formaction|xlink:href|srcdoc)$/i.test(a.name) && !/^\s*(https?:|\/|#|\.|[\w-]+(\/|\.|$))/i.test(a.value))) el.removeAttribute(a.name);
  }
  return t.innerHTML;
}
export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export const store = {
  get(k, d) { try { const v = localStorage.getItem('garage:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('garage:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
/** a short message at the bottom; action = { label, go } adds a button (e.g. Undo) and keeps it up longer */
export function toast(msg, action = null) {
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
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const money = moneyOf;
export const fmtMoney = (n) => '$' + n.toFixed(2);
export const timeAgo = (iso) => {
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
export const api = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body && JSON.stringify(opts.body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

export const I = {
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
  truck: '<svg viewBox="0 0 24 24"><path d="M2.5 6.5h11v10h-11zM13.5 9.5h4l3 3.5v3.5h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/></svg>',
  receipt: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="1"/><path d="M15.5 8.5V4.5h-11v11h4"/></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>',
  recall: '<svg viewBox="0 0 24 24"><path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.01"/></svg>',
  maint: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/></svg>',
  cards: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="11" height="16" rx="1.5"/><path d="M9 6.6 4.7 7.7a1.5 1.5 0 0 0-1.1 1.8l2.8 10.9a1.5 1.5 0 0 0 1.8 1.1L14.5 20"/><path d="m14.5 8 2 3-2 3-2-3z"/></svg>',
  ruler: '<svg viewBox="0 0 24 24"><path d="m3 16.5 13.5-13.5 4.5 4.5L7.5 21z"/><path d="m6.5 13 2 2M9.5 10l3 3M12.5 7l2 2"/></svg>',
  gauge: '<svg viewBox="0 0 24 24"><path d="M3.5 17a8.5 8.5 0 1 1 17 0"/><path d="m12 17 4.5-5.5"/><circle cx="12" cy="17" r="1.3"/><path d="M6.5 12.5l1.2.8M12 8.5v1.4M17.5 12.5l-1.2.8"/></svg>',
  fuel: '<svg viewBox="0 0 24 24"><path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3.5 21h13M7.5 7h5v4h-5z"/><path d="M15 10h1.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6"/></svg>',
  coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 2.9 5.8 1.5 5.8 4.3 0 1.3-1.3 2.1-3 2.1-1.3 0-2.5-.6-3-1.6M12 6.3v1.5M12 16.3v1.5"/></svg>',
  quick: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="9" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.2"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.2"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.2"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="M4 9h3l1.5-2h5L15 9h2l2-2h1.5v8H19l-2-2h-1.5v3.5h-9L4 14z"/><path d="M9 12.5h4"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
  inspect: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
  wh: '<svg viewBox="0 0 24 24"><path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-8h10v8M7 17h10"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 3l3 3-3 3"/><path d="M4 12V10a4 4 0 0 1 4-4h12"/><path d="M7 21l-3-3 3-3"/><path d="M20 12v2a4 4 0 0 1-4 4H4"/></svg>',
  snow: '<svg viewBox="0 0 24 24"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/></svg>',
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>',
  glovebox: '<svg viewBox="0 0 24 24"><path d="M3 8.5h18l-1.5 10h-15z"/><path d="M3.8 12.5h16.4M10 15.5h4"/><path d="M6 8.5 7.5 5h9L18 8.5"/></svg>',
  bs: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z"/><path d="M9 7.5h6M9 11h4"/><circle cx="13.5" cy="15.5" r="2.3"/><path d="m15.2 17.2 1.8 1.8"/></svg>',
  wrapped: '<svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="10" rx="1"/><path d="M3 10h18M12 10v10M12 10c-1.5-4-6.5-4.5-6.5-2 0 1.5 3 2 6.5 2 3.5 0 6.5-.5 6.5-2 0-2.5-5-2-6.5 2"/></svg>',
  bold: '<svg viewBox="0 0 24 24"><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/></svg>',
  italic: '<svg viewBox="0 0 24 24"><path d="M10 5h8M6 19h8M14 5l-4 14"/></svg>',
  strike: '<svg viewBox="0 0 24 24"><path d="M4 12h16M16.5 7.5C16 6 14.3 5 12 5 9.4 5 8 6.3 8 8c0 1.5 1 2.4 2.7 3M8 16.5C8.5 18 10.1 19 12.3 19c2.6 0 4.2-1.3 4.2-3 0-.8-.3-1.5-.9-2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/></svg>',
  ul: '<svg viewBox="0 0 24 24"><path d="M9.5 6H20M9.5 12H20M9.5 18H20"/><circle cx="4.8" cy="6" r=".9"/><circle cx="4.8" cy="12" r=".9"/><circle cx="4.8" cy="18" r=".9"/></svg>',
  ol: '<svg viewBox="0 0 24 24"><path d="M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v5M3.5 14.5c.3-1 2.6-1.2 2.6.4 0 1.2-2.6 2.4-2.6 3.6h2.8"/></svg>',
  todo: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="6.5" height="6.5" rx="1.2"/><path d="m4.6 16.4 1.8 1.8 3.2-3.4M13.5 7.3H20M13.5 16.5H20"/></svg>',
  quote: '<svg viewBox="0 0 24 24"><path d="M5 5v14M9.5 7H20M9.5 12H20M9.5 17h7"/></svg>',
  callout: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 11v5M8 7.8v.4M12 9h5.5M12 13h5.5M12 17h3"/></svg>',
  codeblk: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9.5-2.5 2.5L9 14.5M15 9.5l2.5 2.5-2.5 2.5M13 8.5l-2 7"/></svg>',
  hr: '<svg viewBox="0 0 24 24"><path d="M3 12h18M7 6.5h10M7 17.5h10" /></svg>',
  table: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 10h18M3 14.5h18M9.5 10v9M15 10v9"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8.5 8"/></svg>',
  embed: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9.5h5M7 13h7M7 16h4"/><rect x="15.5" y="8.5" width="2.5" height="2.5" rx=".5"/></svg>',
  wiki: '<svg viewBox="0 0 24 24"><path d="M8 4H5v16h3M16 4h3v16h-3M10 12h4"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8.5 5.5v13l10-6.5z"/></svg>',
  md: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 15V9l2.5 3L11 9v6M16 9v6M13.8 12.8 16 15l2.2-2.2"/></svg>',
  h1: '<svg viewBox="0 0 24 24"><path d="M4 6v12M11 6v12M4 12h7M16 9.5 18.5 8v10"/></svg>',
  h2: '<svg viewBox="0 0 24 24"><path d="M4 6v12M11 6v12M4 12h7M15 10a2.1 2.1 0 0 1 4.2.4c0 2-4.2 4-4.2 7.6h4.6"/></svg>',
  h3: '<svg viewBox="0 0 24 24"><path d="M4 6v12M11 6v12M4 12h7M15 8h4.3l-2.6 3.6a2.7 2.7 0 1 1-2 4.6"/></svg>',
};
// a line icon inline with text (lists, rows, buttons); k = a key of I
export const ic = (k) => `<span class="li-ic">${I[k] || ''}</span>`;

// ================================================================ state
export const manual = new Manual();
export let viewer, garage, car, ws, me;
/** for modules that replace the garage list (imported bindings are read-only) */
export function setGarage(g) { garage = g; }
export const toolbox = new Toolbox();   // the signed-in person's tools, shared by all their cars
const LEFT_TABS = [
  ['outliner', 'Outliner'], ['manual', 'Manual browser'], ['quick', 'Quick items'], ['search', 'Full-text search'],
  ['projects', 'Projects'], ['notes', 'Notes'], ['checklists', 'Checklists'], ['history', 'Service history'], ['shopping', 'Shopping list'], ['toolbox', 'Toolbox'],
];
const PROP_TABS = [['part', 'Part'], ['car', 'Car'], ['paint', 'Paint'], ['inspect', 'Details']];
/** what the Details tab of the Properties panel shows: a tool / spare part from the Toolbox, a person from Accounts (owner request 40).
 *  `key` names it ('tb:…', 'acc:…'); `draw(sc)` fills the panel. */
export const inspector = { key: null, draw: null };
export function inspect(key, draw, reveal = true) {
  inspector.key = key;
  inspector.draw = draw;
  setProp('inspect', reveal);
}
function propsInspect(sc) {
  if (!inspector.draw) {
    sc.innerHTML = `<div class="insp-empty"><h3>Nothing selected</h3><p>Click a tool or a spare part in the Toolbox, or a person under Accounts, and its details show here.</p></div>`;
    return;
  }
  inspector.draw(sc);
}
export const state = {
  left: store.get('left', 'outliner'),
  prop: 'part',
  tabs: [],
  active: 'garage',
  part: null,
  recentPages: store.get('recentPages', []),
  ov: store.get('overlays', { stickies: true, pins: false, grid: true }),
  olOpen: new Set(store.get('olOpen', ['body', 'engine'])),
};
export const pname = (id) => partName(PART_BY_ID[id], car);
// parts the open car's 3D model has (layout-specific parts like transaxle vs. driveshaft), plus mesh-less `virtual` parts
export const carParts = () => PARTS.filter(p => p.virtual || viewer?.meshesByPart?.[p.id]);
const mClass = (m) => 'm' + Math.max(0, (car?.manuals || []).indexOf(m)) % 3;
export const mBadge = (m) => `<span class="badge ${mClass(m)}">${esc(MANUAL_SHORT[m] || m)}</span>`;

// ================================================================ boot
// the clipper button is for dragging to the bookmarks bar; clicked here it just says so (no inline onclick: the page's CSP forbids them)
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('a.bookmarklet')) return;
  e.preventDefault();
  alert('Drag this button to your bookmarks bar, then click it on a product page.');
});
// Text boxes (request 56): each one is as tall as its text (from its rows="…" up to about half the window) and follows it while you
// type. Drag its corner and it keeps that height instead, also after the page is redrawn or reopened. Remembered per box *of that
// record* (localStorage garage:taH: tab + box + record), so stretching one project's Goal doesn't stretch every project's.
/** after putting text in a box from code (typing does it by itself) */
export let fitText = () => {};
function bindTextSizes() {
  const mine = store.get('taH', {}), set = new WeakMap();   // set = the height we gave a box: any other height is one the person dragged
  const key = (ta) => {
    const where = ta.closest('#modal') ? 'modal:' + $('#modal-title').textContent : state.active;
    return [where, ta.closest('[data-id]')?.dataset.id || '', ta.dataset.size || ta.id || ta.name || ta.dataset.f || ta.dataset.k || ta.dataset.i || ''].join('|');
  };
  const put = (ta, px) => { ta.style.height = px + 'px'; set.set(ta, Math.round(ta.getBoundingClientRect().height)); };
  const fit = (ta) => {
    if (!ta.isConnected || !ta.offsetWidth) return;   // in a closed section: fitted when it opens (the observer below)
    const own = mine[key(ta)];
    if (own) { put(ta, own); return; }
    const sc = ta.closest('#view-doc, #modal-body, #props, #left'), top = sc?.scrollTop;
    ta.style.height = '';                              // its rows="…" height
    const least = ta.offsetHeight, edge = ta.offsetHeight - ta.clientHeight;
    put(ta, Math.max(least, Math.min(ta.scrollHeight + edge, Math.max(least, Math.round(innerHeight * 0.5)))));
    if (sc) sc.scrollTop = top;
  };
  const wide = new WeakMap();
  const ro = new ResizeObserver((es) => {
    for (const { target: ta } of es) {
      if (!ta.isConnected) { ro.unobserve(ta); continue; }
      const r = ta.getBoundingClientRect(), px = Math.round(r.height), w = Math.round(r.width);
      if (!w) { wide.delete(ta); continue; }
      if (wide.get(ta) !== w) { wide.set(ta, w); fit(ta); continue; }   // shown, or the column got wider / narrower
      if (Math.abs(px - (set.get(ta) ?? px)) < 2) continue;
      const k = key(ta);
      delete mine[k]; mine[k] = px;                    // newest last; keep the last 150
      for (const old of Object.keys(mine).slice(0, -150)) delete mine[old];
      set.set(ta, px);
      store.set('taH', mine);
    }
  });
  fitText = fit;
  const found = (ta) => { if (!ta.matches('.nb-src')) { fit(ta); ro.observe(ta); } };   // the note's Markdown box fits itself
  document.addEventListener('input', (e) => { if (e.target.matches?.('textarea:not(.nb-src)')) fit(e.target); }, true);
  new MutationObserver((ms) => {
    for (const x of ms) for (const n of x.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('textarea')) found(n); else n.querySelectorAll('textarea').forEach(found);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

// Half-typed forms (request 56): pages are redrawn when you switch tabs or a change syncs in, which used to empty them. A page with
// something typed in a form that isn't saved yet: short add rows get their text back after the redraw; a bigger form's page is set
// aside as it is and put back when you return, and isn't redrawn under you.
const typed = new WeakSet();
const ADD_ROWS = '#shopadd, #pjadd, #ckadd, #pjshop, .fu-form, .ck-add';
const OWN_FORM = 'form, #ord-txt, #qc-text';   // boxes outside a form save themselves on change
function bindDrafts() {
  const el = $('#view-doc');
  el.addEventListener('input', (e) => { if (e.target.matches('input, textarea') && e.target.closest(OWN_FORM)) typed.add(e.target); }, true);
  // being saved: its page may redraw. Refused (a question answered No)? Then it's still a draft
  el.addEventListener('submit', (e) => {
    const was = $$('input, textarea', e.target).filter(x => typed.has(x));
    was.forEach(x => typed.delete(x));
    setTimeout(() => was.forEach(x => x.isConnected && typed.add(x)));
  }, true);
}
const fieldAt = (x) => { const f = x.closest(ADD_ROWS); return f && x.name ? [f.id ? '#' + f.id : '.' + f.classList[f.classList.length - 1], x.name] : null; };
/** what's typed and not saved on the page: null, { rows: [[form, name, value]] } or { page: true } (leave it alone) */
function draftsOn(el) {
  const xs = $$('input, textarea', el).filter(x => typed.has(x) && !['checkbox', 'radio', 'file'].includes(x.type) && x.value.trim() && x.value !== x.defaultValue);
  if (!xs.length) return null;
  const at = xs.map(fieldAt);
  return at.every(Boolean) ? { rows: xs.map((x, i) => [...at[i], x.value]) } : { page: true };
}
function putBack(el, rows) {
  for (const [form, name, value] of rows || []) {
    const f = $(form, el), x = f?.elements?.[name];
    if (!x) continue;
    x.value = value; typed.add(x);
    const d = f.closest('details'); if (d) d.open = true;
  }
}
const aside = new Map();   // tab id → { rows | page (a fragment), top, was }
const tabKey = (t) => { const { node, ...x } = t; return JSON.stringify(x); };
function setAside() {
  const t = state.tabs.find(x => x.id === shown), el = $('#view-doc');
  if (!t || t.type === 'garage') return;
  const d = draftsOn(el), rec = { top: el.scrollTop, was: tabKey(t), rows: d?.rows };
  if (d?.page) { rec.page = document.createDocumentFragment(); rec.page.append(...el.childNodes); }
  aside.set(t.id, rec);
}
let shown = null;   // the tab whose page is in #view-doc

async function boot() {
  bindTextSizes();
  bindDrafts();
  $('#props').innerHTML = `<div class="insp-empty"><span class="spinner"></span> Loading manuals…</div>`;
  [me, garage] = await Promise.all([api('/api/me'), api('/api/garage'), manual.load(), toolbox.load()]);
  toolbox.addEventListener('change', () => refreshToolboxViews());
  toolbox.addEventListener('remote', () => refreshToolboxViews());
  toolbox.addEventListener('error', (e) => toast('Couldn’t save the toolbox: ' + e.detail));
  window.addEventListener('focus', () => toolbox.refresh());
  $('#username').textContent = me.user + (me.admin ? ' · admin' : '');

  viewer = new Viewer($('#viewport'), {
    onSelect: (id) => selectPart(id, { fromViewer: true }),
    onHover: onViewportHover,
    onFrame: onFrame,
    onView: () => updateVpInfo(),
  });
  startXmas(viewer);

  bindChrome();
  bindViewportUI();
  bindGlobalSearch();
  bindKeys();
  renderVtabs();
  $('#userchip').onclick = (e) => { e.stopPropagation(); openMenu('account', $('#userchip')); };
  // links back into Peeg: ?car=<id>&open=maint (a Discord reminder's Open in Peeg), ?discord=… (back from Link Discord)
  const qs = new URLSearchParams(location.search);
  if (qs.has('car') || qs.has('open') || qs.has('discord')) history.replaceState(null, '', location.pathname);
  const dc = qs.get('discord');
  if (dc) toast(dc === 'linked' ? `Linked to Discord as ${qs.get('name') || 'you'}` : dc === 'cancelled' ? 'Linking Discord was cancelled' : `Couldn't link Discord: ${qs.get('msg') || 'something went wrong'}`);
  if (!garage.cars.length) return firstCar();
  const want = qs.get('car');
  await switchCar(garage.cars.some(c => c.id === want) ? want : (garage.active || garage.cars[0].id), { initial: true });
  if (qs.get('open') === 'maint') openMaint();
  else if (qs.get('open') === 'glovebox') openGlovebox();
  if (dc) openNotify();
  sendStoreRun();   // things ticked on a store run with no signal
  window.addEventListener('online', sendStoreRun);
  setTimeout(wrappedNudge, 1500);   // Peeg Wrapped is out (December / January from 2027): say so once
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
const saveGarage = debounce(() => api('/api/garage', { method: 'PUT', body: { active: garage.active, order: garage.cars.map(c => c.id) } }).catch(e => toast('Couldn’t save your car list: ' + e.message)), 500);
// the car itself (details, paint, manuals…) – shared by everyone who has access to it
const CAR_LOCAL = ['role', 'owner', 'shares', 'id'];
const saveCar = debounce((c) => {
  const body = Object.fromEntries(Object.entries(c).filter(([k]) => !CAR_LOCAL.includes(k)));
  const key = 'peeg:pending:car:' + c.id;
  api('/api/cars/' + c.id, { method: 'PUT', body }).then(() => { try { localStorage.removeItem(key); } catch { /* ignore */ } }).catch(e => {
    if (!(e instanceof TypeError) && navigator.onLine !== false) return toast('Couldn’t save the car: ' + e.message);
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
export const canEdit = () => car && car.role !== 'view';
const isOwner = () => car && car.role === 'owner';
const ownerLabel = (c) => c.role === 'owner' ? '' : ` · shared by ${c.owner}${c.role === 'view' ? ' (view only)' : ''}`;
/** accounts that share the open car (owner first); empty while only its owner has it */
export const carPeople = () => car && (car.shares || []).length ? [car.owner, ...car.shares.map(x => x.user)] : [];
export const youOr = (u) => u === me?.user ? 'You' : u;
/** "who spent what" under a total, on shared cars. pairs = [[buyer, amount]]; '' = nobody named */
export function spentSplit(pairs, inline = false) {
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
export const buyerSel = (val, attrs = '') => `<select ${attrs}><option value="">Not marked</option>${[...new Set([...carPeople(), ...(val ? [val] : [])])].map(u => `<option value="${esc(u)}" ${u === val ? 'selected' : ''}>${esc(u === me.user ? u + ' (you)' : u)}</option>`).join('')}</select>`;

/** brand-new account with no cars yet */
function firstCar() {
  $('#carname').textContent = 'No cars yet';
  $('#props').innerHTML = `<div class="insp-empty"><h3>Welcome, ${esc(me.user)}</h3><p>Add your first car to get started, or ask someone to share theirs with you.</p><button class="btn primary" id="fc-add">+ Add a car</button></div>`;
  $('#fc-add').onclick = openAddCar;
  $('#leftpanel').innerHTML = '';
  openAddCar();
}

export async function switchCar(id, { initial = false } = {}) {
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
  ws.addEventListener('remote', async () => { importTools(); await syncMileage(); refreshAfterChange(true); });
  ws.addEventListener('change', () => { importTools(); refreshAfterChange(false); });
  await ws.load();
  dropTrashFiles(ws.purgeTrash());   // entries older than TRASH_DAYS leave the trash (and their files go)
  importTools();
  ws.startSync();
  checkTracking();   // packages the carrier says came get marked delivered (ui/orders.js, Ship24 through track.py)
  viewer.loadCar(car);
  viewer.preset('all');
  $$('#presets button').forEach(b => b.classList.toggle('on', b.dataset.preset === 'all'));
  ['xray', 'explode', 'isolate'].forEach(k => $('#btn-' + k).classList.remove('on'));
  viewer.setFloor(state.ov.grid);
  setTimeout(() => viewer.view('iso'), initial ? 80 : 0);
  state.part = null;
  // tabs are remembered per car
  aside.clear(); shown = null; closed.length = 0;
  state.tabs = [{ id: 'garage', type: 'garage', title: '3D Garage' }];
  const saved = store.get('tabs:' + car.id, null);
  state.active = 'garage';
  if (saved?.tabs) {
    for (const t of saved.tabs) if (t.type !== 'garage' && validTab(t)) state.tabs.push(t.type === 'shopping' ? { ...t, q: '', show: '' } : t);   // a find left in the list would hide things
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

/** a fill-up, Undo or Mark done from Discord changes the odometer on the server: take it, or this tab's next car save would put the old one back */
async function syncMileage() {
  const c = car, n = milesOf;
  try {
    const s = await api('/api/cars/' + c.id);
    if (c === car && n(s.mileage) != null && n(s.mileage) !== n(car.mileage)) car.mileage = String(n(s.mileage));
  } catch { /* offline: the next poll tries again */ }
}
/** re-draw what depends on the workspace; remote = someone else's save arrived (or a merge) */
function refreshAfterChange(remote, quiet = false) {
  if (['notes', 'checklists', 'shopping', 'outliner', 'history', 'projects', 'quick', 'toolbox'].includes(state.left)) renderLeft();
  const ae = document.activeElement;
  const editing = (ae?.closest?.('#view-doc') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) || ae?.isContentEditable;
  const cur = state.tabs.find(x => x.id === state.active);
  if (cur && shown === cur.id && !['garage', 'page', 'section'].includes(cur.type) && (remote || ['history', 'projects', 'ckboard', 'maint', 'recalls', 'fuel', 'toolbox', 'glovebox', 'quotes', 'wear'].includes(cur.type)) && !editing) redrawDoc(cur);
  if (state.part && state.prop === 'part') {
    renderLinks();
    const hb = $('#i-hist');
    if (hb) { partHistory(hb, state.part); const bd = hb.closest('details')?.querySelector('[data-badge]'); if (bd) bd.textContent = ws.historyForPart(state.part).length; }
    if ($('#i-wear')) wearPanel($('#i-wear'), state.part);
    if ($('#i-warranty')) warrantyPanel($('#i-warranty'), state.part);
  }
  renderStickies();
  renderPins();
  renderTabs();
  updateStatus();
  if (remote) refreshGarageMode();
  if (remote && !editing && !quiet) toast('Updated with changes saved elsewhere');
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
  if (cur && ['toolbox', 'project', 'shopping'].includes(cur.type) && !editing) redrawDoc(cur);
  // a tool / part in the Details tab: redraw it unless you're typing in it (the Toolbox page redraws it itself)
  else if (state.prop === 'inspect' && inspector.key?.startsWith('tb:') && !document.activeElement?.closest?.('#props')) renderProps();
}
function validTab(t) {
  if (t.type === 'note') return !!ws.note(t.nid);
  if (t.type === 'checklist') return !!ws.checklist(t.cid);
  if (t.type === 'page') return manual.keys.includes(t.m);
  if (t.type === 'project') return !!ws.project(t.pid);
  return ['shopping', 'history', 'projects', 'toolbox', 'ckboard', 'fun', 'accounts', 'maint', 'recalls', 'specs', 'fuel', 'spend', 'codes', 'glovebox', 'quotes', 'wear', 'cars'].includes(t.type);
}
export function carChanged({ model = false } = {}) {
  if (!canEdit()) { toast(`View only: changes to ${car.name} aren't saved`); return; }
  saveCar(car);
  $('#carname').textContent = car.name + (car.nickname ? ` “${car.nickname}”` : '');
  $('#carswatch').style.background = car.paint.body;
  if (model) { viewer.loadCar(car); viewer.preset('all'); }
  if (state.left === 'quick') renderLeft();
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
export function manualCrit({ year, make, model, template, trim, body, shape }) {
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

export function openAddCar() {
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
    } catch (e) { toast('Couldn’t add the car: ' + e.message); }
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
export const isPhone = () => PHONE.matches;
export function setPane(pane) {
  document.body.dataset.pane = pane;
  $$('#mnav [data-pane]').forEach(b => b.classList.toggle('on', b.dataset.pane === pane));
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
    openSpotlight();
  };
  // installable app (Add to Home screen), which also puts “Peeg” in the phone's Share menu
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (navigator.onLine !== false) flushCarPending();
}
export function togglePanel(side) {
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
      ...(garage.cars.length > 1 ? [{ label: 'All cars at once', go: openAllCars }] : []),
      ...(garage.cars.length ? [{ label: 'Store run', go: () => openStoreRun() }] : []),
      { label: 'Add car…', go: openAddCar },
      { label: 'Import a car from a Peeg zip…', go: () => import('./ui/handover.js').then(m => m.importCar()) },
      { label: 'Car settings', go: () => setProp('car', true) },
      { label: 'Paint & colors', go: () => setProp('paint', true) },
      { label: 'Manuals…', go: openManuals },
      { label: 'Projects board', go: openProjects },
      { label: 'Quick items', go: () => { setLeft('quick'); if (document.body.classList.contains('left-off')) togglePanel('left'); if (isPhone()) setPane('left'); } },
      { label: 'Toolbox', go: () => openToolbox() },
      ...(car ? [{ label: 'Glovebox', go: () => openGlovebox() }, { label: 'Quote checker', go: () => openQuotes() }] : []),
      ...(car ? [{ label: 'Activity…', go: openActivity }, { label: `Trash${ws?.trash.length ? ` <span class="faint">(${ws.trash.length})</span>` : ''}…`, go: openTrash }] : []),
      { sep: 1 },
      ...(car && canEdit() ? [{ label: 'Hand over this car…', go: () => import('./ui/handover.js').then(m => m.openHandover()) }] : []),
      ...(car ? [{ label: isOwner() ? 'Remove this car…' : 'Leave this shared car…', go: removeCar }] : []),
    ],
    account: () => [
      { h: `Signed in as ${me.user}${me.admin ? ' (admin)' : ''}` },
      { label: 'Change password…', go: changePassword },
      { label: 'Notifications…', go: openNotify },
      { label: 'Package tracking…', go: () => openTrackingSetup(() => import('./ui/orders.js').then(m => m.checkTracking(true))) },
      { label: 'Calendar feed…', go: () => import('./ui/calendar.js').then(m => m.openCalendar()) },
      ...(wrappedYear() ? [{ label: `Peeg Wrapped ${wrappedYear()}`, go: () => openWrapped(wrappedYear()) }]
        : me.admin ? [{ label: `Preview Peeg Wrapped ${new Date().getFullYear()}`, go: () => openWrapped(new Date().getFullYear(), true) }] : []),
      ...(me.admin ? [{ label: 'Accounts', go: () => manageAccounts() }] : []),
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
      ...(state.tabs.length > 2 ? [{ label: 'Close other tabs', go: () => closeTabs(x => x.id !== state.active) }] : []),
      ...reopenItem(),
      ...(state.tabs.length > 2 || reopenable().length ? [{ sep: 1 }] : []),
      { label: 'Light theme', check: theme() === 'light', go: () => setTheme(theme() === 'light' ? 'dark' : 'light') },
      ...(xmasSeason() ? [{ label: 'Christmas theme', check: xmasOn(), go: toggleXmas }] : []),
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
      ...(canBlackjack() ? [{ sep: 1 }, { label: `Fun stuff`, go: openFun }] : []),
    ],
  }[name]();
  drawMenu(items, name);
  const r = anchor.getBoundingClientRect();
  pop.style.top = (r.bottom + 2) + 'px';
  pop.style.left = '0px';
  pop.classList.remove('hidden');
  const w = pop.offsetWidth;   // open to the left when it would run off the right edge
  pop.style.left = Math.max(4, r.left + w > innerWidth - 4 ? Math.min(r.right, innerWidth - 4) - w : r.left) + 'px';
  anchor.classList?.add('open');
}
function drawMenu(items, name) {
  const pop = $('#menupop');
  pop.innerHTML = '';
  pop.dataset.menu = name;
  for (const it of items) {
    if (it.sep) { pop.append(h('<div class="mp-sep"></div>')); continue; }
    if (it.h) { pop.append(h(`<div class="mp-h">${esc(it.h)}</div>`)); continue; }
    const el = h(`<div class="mp-item ${it.check === undefined ? '' : it.check ? 'on' : 'off'}">${it.label}${it.sc ? `<span class="sc">${esc(it.sc)}</span>` : ''}</div>`);
    el.onclick = () => { closeMenu(); it.go(); };
    pop.append(el);
  }
}
/** a menu at the pointer (right-click) */
function menuAt(e, items, name) {
  e.preventDefault();
  closeMenu();
  drawMenu(items, name);
  const pop = $('#menupop');
  pop.classList.remove('hidden');
  pop.style.left = Math.max(4, Math.min(e.clientX, innerWidth - pop.offsetWidth - 4)) + 'px';
  pop.style.top = Math.max(4, Math.min(e.clientY + 2, innerHeight - pop.offsetHeight - 4)) + 'px';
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
export function setLeft(mode) {
  state.left = mode;
  store.set('left', mode);
  $$('#lefttabs button').forEach(b => b.classList.toggle('on', b.dataset.l === mode));
  const t = LEFT_TABS.find(x => x[0] === mode);
  $('#left-title').textContent = t[1];
  $('#left-icon').innerHTML = I[mode];
  renderLeft();
}
export function renderLeft() {
  const el = $('#leftpanel');
  const keepQ = el.querySelector('input.lp-q')?.value ?? '';
  ({ outliner: leftOutliner, manual: leftManual, quick: leftQuick, search: leftSearch, projects: leftProjects, notes: leftNotes, checklists: leftChecklists, history: leftHistory, shopping: leftShopping, toolbox: leftToolbox })[state.left](el, keepQ);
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

export function treeNode(m, node, path) {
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
export function openNode(m, node, path) {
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
    const out = $('#sres', el);
    if (!out) return;   // you went to another panel meanwhile
    const v = $('.lp-q', el).value.trim();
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

/** the left Shopping panel, grouped by project (owner request 51): click a project to fold it (remembered per browser, `shopClosed`) */
function leftShopping(el) {
  const need = ws.shopping.filter(s => s.status === 'need');
  const cost = (xs) => xs.reduce((a, s) => a + money(s.price) * (s.qty || 1), 0);
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><span class="small spacer">${need.length} to buy · est. ${fmtMoney(cost(need))}</span><button class="btn primary sm" id="os">Open list</button></div></div>
    <div class="lp-body" id="slist"></div>`;
  $('#os', el).onclick = () => openShopping({ view: 'list' });
  const list = $('#slist', el);
  // RockAuto orders (request 52): one row on top, to the orders view
  const way = ws.orders.filter(o => o.status === 'ordered' || o.status === 'shipped').length;
  const ord = h(`<div class="ol-row shp-grp shp-ord" title="RockAuto orders"><span class="tw"></span><span class="ic">${I.box}</span><span class="ol-name">RockAuto orders</span>
    <span class="badges small faint">${ws.orders.length ? `${ws.orders.length} order${ws.orders.length === 1 ? '' : 's'}${way ? ` · ${way} on the way` : ''}` : 'add one'}</span></div>`);
  ord.onclick = () => openShopping({ view: 'orders' });
  list.append(ord);
  if (!ws.shopping.length) { list.insertAdjacentHTML('beforeend', '<div class="empty">Nothing on the list. Add parts from a part\'s properties, the parts finder, or the clipper.</div>'); return; }
  const closed = new Set(store.get('shopClosed', []));
  const ORDER = { need: 0, ordered: 1, have: 2 }, ST = { need: 'to buy', ordered: 'ordered', have: 'have it' };
  const loose = (s) => !s.project || !ws.project(s.project);
  const groups = [...ws.projects.filter(p => ws.shopping.some(s => s.project === p.id)).sort(pjOrder).map(p => [p.id, p.title || '(untitled project)', I.projects]),
    ...(ws.shopping.some(loose) ? [['none', 'No project', I.shopping]] : [])];
  for (const [id, name, icon] of groups) {
    const items = ws.shopping.filter(s => id === 'none' ? loose(s) : s.project === id).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    const toBuy = items.filter(s => s.status === 'need'), open = !closed.has(id);
    const hd = h(`<div class="ol-row shp-grp" title="${open ? 'Fold' : 'Unfold'}"><span class="tw">${open ? '▼' : '▶'}</span><span class="ic">${icon}</span><span class="ol-name">${esc(name)}</span>
      <span class="badges small faint">${toBuy.length ? `${toBuy.length} to buy · ${fmtMoney(cost(toBuy))}` : `${items.length} bought`}</span></div>`);
    hd.onclick = () => { if (open) closed.add(id); else closed.delete(id); store.set('shopClosed', [...closed]); leftShopping(el); };
    list.append(hd);
    if (!open) continue;
    for (const s of items) {
      const row = h(`<div class="li li-col shp-item"><span><span class="shp-dot status-${esc(s.status)}" title="${esc(ST[s.status] || s.status)}"></span>${esc(s.name || '(unnamed)')}</span>
        <span class="sub">${esc(ST[s.status] || s.status)} · ${esc(s.kind)}${s.qty > 1 ? ' × ' + esc(s.qty) : ''}${s.price ? ' · ' + esc(s.price) : ''}${s.source ? ' · ' + esc(s.source) : ''}</span></div>`);
      row.onclick = () => openShopping({ view: 'list' });
      list.append(row);
    }
  }
}

/** the left Toolbox panel: a tree of your locations and their bins (ui/toolbox.js) */
function leftToolbox(el, keepQ = '') { leftToolboxTree(el, keepQ); }

// ================================================================ viewport UI
function bindViewportUI() {
  // the viewport's button bar scrolls sideways when the area is too narrow for it (mouse wheel too), with a fade at the cut-off side
  const hdr = $('.vp-header');
  const edges = () => { const more = hdr.scrollWidth - hdr.clientWidth; hdr.classList.toggle('more-r', more > 1 && hdr.scrollLeft < more - 1); hdr.classList.toggle('more-l', more > 1 && hdr.scrollLeft > 1); };
  hdr.onwheel = (e) => { if (hdr.scrollWidth <= hdr.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); hdr.scrollLeft += e.deltaY; };
  hdr.onscroll = edges;
  new ResizeObserver(edges).observe(hdr);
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
export function updateStatus() {
  if (!car) return;
  if (!viewer.hovered) $('#sb-mid').innerHTML = state.part ? `<b>${esc(pname(state.part))}</b> selected · ${linkedSummary(state.part)}` : '';
  const pages = manual.keys.map(k => MANUAL_SHORT[k] || k).join(', ') || 'no manuals';
  $('#sb-right').textContent = `${car.name}  |  Parts ${carParts().length}  |  Notes ${ws?.notes.length ?? 0}  |  History ${ws?.history.length ?? 0}  |  Manuals: ${pages}  |  ${garage.cars.length} car${garage.cars.length > 1 ? 's' : ''} in garage`;
}
export function linkedSummary(pid) {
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
export function stripMd(s) { return (s || '').replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^<(https?:\/\/[^>\s]+)>$/gm, '$1').replace(/\[([^\]]+)\]\((?:https?:|\/)[^)]*\)/g, '$1').replace(/^>\s*\[!\w+\]\s*$/gm, '').replace(/~~/g, '').replace(/\\([\\`*_~<\[\]#>+.-])/g, '$1').replace(/\[\[(?:part|page):[^|\]]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || (/^part:/.test(a) ? pname(a.slice(5)) : /^page:/.test(a) ? 'manual page' : a)).replace(/[#*_`>]/g, '').replace(/^\s*[-+]\s+\[( |x)\]\s*/gm, '• ').replace(/\n{2,}/g, '\n').trim(); }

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
export function selectPart(id, { focus = false, fromViewer = false } = {}) {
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

export function setProp(tab, reveal = false) {
  state.prop = tab;
  $$('#proptabs button').forEach(b => b.classList.toggle('on', b.dataset.p === tab));
  if (reveal && document.body.classList.contains('right-off')) togglePanel('right');
  if (reveal && isPhone()) setPane('right');
  renderProps();
}
export function renderProps() {
  const el = $('#props');
  el.innerHTML = '';
  const sc = h(`<div class="props-scroll"></div>`);
  el.append(sc);
  ({ part: propsPart, car: propsCar, paint: propsPaint, inspect: propsInspect })[state.prop](sc);
}
/** collapsible Blender-style sub-panel; remembers open/closed */
export function panel(parent, key, title, badge = '') {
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
  const tqBox = panel(sc, 'torque', 'Torque specs', torqueOf(id).length);
  torquePanel(tqBox, id, tqBox.closest('details').querySelector('[data-badge]'));
  if (wearForPart(id).length) { const b = panel(sc, 'wear', 'Wear', ''); b.id = 'i-wear'; wearPanel(b, id); }
  const wty = partCovers(id).length;
  if (wty) { const b = panel(sc, 'warranty', 'Warranty', wty); b.id = 'i-warranty'; warrantyPanel(b, id); }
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
    laborBox.closest('details').querySelector('[data-badge]')?.remove();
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
export function chip(m, node, path) {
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

export function carQuery(q) { return `${car.year} ${car.make} ${car.model} ${q}`.trim(); }
function renderShop(p, box) {
  box.innerHTML = `
    <div class="row" style="margin-bottom:6px;flex-wrap:wrap;gap:4px">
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
  pjs.forEach(p => { const r = h(`<div class="mi">${ic('projects')}${esc(p.title)}<small>Project · ${esc(stName(p.status))} · ${pct(ws.projectStats(p.id).pct)} done</small></div>`); r.onclick = () => openProject(p.id); list.append(r); });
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
  // the odometer is saved when you leave the box, and a reading that can't be right asks first (like the Maintenance page)
  const mi = $('[data-k="mileage"]', v);
  mi.onchange = () => {
    const n = milesOf(mi.value), warn = n != null && n !== milesOf(car.mileage) && odoWarn(n, localDay());
    if (warn && !confirm(warn)) { mi.value = car.mileage ?? ''; return; }
    car.mileage = n == null ? '' : String(n);
    mi.value = car.mileage;
    carChanged();
  };
  $$('input:not([data-k="mileage"])', v).forEach(inp => inp.oninput = debounce(() => {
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
  pgp.innerHTML = `<div class="prop"><label>Catalog link</label><input class="field" id="pg-url" value="${esc(car.partsgeek || '')}" placeholder="${esc(pgAuto)}"></div>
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

  const spc = panel(sc, 'specs', 'Quick specs');
  spc.innerHTML = `${specsCard(8)}<div class="row" style="margin-top:6px"><button class="btn sm" id="sp-open">${ic('gauge')}All specs</button><button class="btn sm" id="fu-open">${ic('fuel')}Fuel log</button><button class="btn sm" id="we-open">${ic('ruler')}Wear log</button></div>`;
  $('#sp-open', spc).onclick = openSpecs;
  $('#fu-open', spc).onclick = openFuel;
  $('#we-open', spc).onclick = () => openWear();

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
        : `<div class="small">${users.length > 1 ? 'Everyone with an account already has this car.' : 'No other accounts yet. An admin can add them under your name › Accounts.'}</div>`}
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
export function openTab(t) {
  if (!state.tabs.some(x => x.id === t.id)) {
    const idx = state.tabs.findIndex(x => x.id === state.active);
    state.tabs.splice(idx + 1, 0, t);
  }
  showTab(t.id, false);
}
export function closeTab(id) {
  const i = state.tabs.findIndex(t => t.id === id);
  if (i <= 0) return;
  remember([[i, state.tabs[i]]]);
  state.tabs.splice(i, 1);
  aside.delete(id);
  if (shown === id) shown = null;
  if (state.active === id) showTab(state.tabs[Math.max(0, i - 1)].id);
  else renderTabs();
}
// closed tabs of this car, for Reopen (right-click a tab, or View): each entry = the tabs closed in one go as [place, tab]
const closed = [];
function remember(list) { closed.push(list); if (closed.length > 20) closed.shift(); }
/** close every tab `pred` picks (the 3D view stays) */
function closeTabs(pred) {
  const gone = state.tabs.map((t, i) => [i, t]).filter(([i, t]) => i > 0 && pred(t, i));
  if (!gone.length) return;
  remember(gone);
  const ids = new Set(gone.map(([, t]) => t.id));
  state.tabs = state.tabs.filter(t => !ids.has(t.id));
  ids.forEach(id => aside.delete(id));
  if (ids.has(shown)) shown = null;
  if (ids.has(state.active)) showTab(state.tabs[state.tabs.length - 1].id); else renderTabs();
  toast(`Closed ${gone.length} tab${gone.length === 1 ? '' : 's'}`, { label: 'Reopen', go: reopenTab });
}
const reopenable = () => closed.map(list => list.filter(([, t]) => validTab(t) || t.type === 'section').filter(([, t]) => !state.tabs.some(x => x.id === t.id))).filter(l => l.length);
function reopenTab() {
  const list = reopenable().pop();
  if (!list) return;
  while (closed.length && !closed.pop().some(([, t]) => list.some(([, x]) => x === t))) { /* tabs that can't come back any more */ }
  for (const [i, t] of list) state.tabs.splice(Math.min(i, state.tabs.length), 0, t);
  showTab(list[list.length - 1][1].id);
}
function reopenItem() {
  const l = reopenable().pop();
  return l ? [{ label: l.length > 1 ? `Reopen ${l.length} closed tabs` : `Reopen “${esc(tabInfo(l[0][1])[1])}”`, go: reopenTab }] : [];
}
function tabMenu(e, t) {
  const i = t ? state.tabs.indexOf(t) : -1, n = state.tabs.length;
  const items = [
    ...(i > 0 ? [{ label: 'Close', go: () => closeTab(t.id) }] : []),
    ...(t && n > (i > 0 ? 2 : 1) ? [{ label: i > 0 ? 'Close others' : 'Close all the others', go: () => { closeTabs(x => x !== t); showTab(t.id); } }] : []),
    ...(i > 0 && i < n - 1 ? [{ label: 'Close the ones to the right', go: () => closeTabs((x, j) => j > i) }] : []),
  ];
  const re = reopenItem();
  if (items.length && re.length) items.push({ sep: 1 });
  items.push(...re);
  if (items.length) menuAt(e, items, 'tab'); else e.preventDefault();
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
  if (t.type === 'accounts') return [I.people, 'Accounts'];
  if (t.type === 'maint') return [I.maint, 'Maintenance'];
  if (t.type === 'recalls') return [I.recall, 'Recalls'];
  if (t.type === 'specs') return [I.gauge, 'Quick specs'];
  if (t.type === 'fuel') return [I.fuel, 'Fuel & mileage'];
  if (t.type === 'spend') return [I.coin, 'Spending'];
  if (t.type === 'codes') return [I.code, 'Trouble codes'];
  if (t.type === 'glovebox') return [I.glovebox, 'Glovebox'];
  if (t.type === 'wear') return [I.ruler, 'Wear log'];
  if (t.type === 'cars') return [I.car, 'All cars'];
  if (t.type === 'quotes') return [I.bs, 'Quote checker'];
  if (t.type === 'project') return [I.projects, ws.project(t.pid)?.title || 'Project'];
  if (t.type === 'garage') return [I.garage, '3D Viewport'];
  if (t.type === 'section') return [I.folder, t.title];
  return [I.page, t.title];
}
export function renderTabs() {
  const bar = $('#tabs');
  bar.innerHTML = '';
  for (const t of state.tabs) {
    const [icon, title] = tabInfo(t);
    const el = h(`<div class="tab ${t.id === state.active ? 'active' : ''}" title="${esc(title)}">${icon}<span>${esc(title)}</span>${t.type !== 'garage' ? '<button class="x">✕</button>' : ''}</div>`);
    el.onclick = () => showTab(t.id);
    // middle click closes; stop the middle-button press first, or Chrome starts autoscroll on the scrollable bar and the click never comes
    el.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
    el.onauxclick = (e) => { if (e.button !== 1) return; e.preventDefault(); if (t.type !== 'garage') closeTab(t.id); };
    el.oncontextmenu = (e) => { e.stopPropagation(); tabMenu(e, t); };
    const x = $('.x', el);
    if (x) x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    bar.append(el);
  }
  bar.oncontextmenu = (e) => tabMenu(e, null);
  // too many tabs to fit: the bar scrolls sideways (mouse wheel too) and keeps the open tab in view
  bar.onwheel = (e) => {
    if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    bar.scrollLeft += e.deltaY;
  };
  $('.tab.active', bar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  persistTabs();
}
/** `back` = coming back through the tab bar: the page is as you left it (scroll, half-typed forms). Opened from somewhere else, it's
 *  put back only when nothing new was asked of it (a focus, a draft…) */
export function showTab(id, back = true) {
  const t = state.tabs.find(x => x.id === id) || state.tabs[0];
  if (back && shown === t.id && state.active === t.id && t.type !== 'garage' && draftsOn($('#view-doc'))) return;   // a click on the open tab: nothing to do
  if (shown !== t.id) setAside();
  state.active = t.id;
  $('#view-garage').classList.toggle('active', t.type === 'garage');
  $('#view-doc').classList.toggle('active', t.type !== 'garage');
  if (t.type === 'garage') setTimeout(() => viewer.resize(), 0);
  else {
    const rec = aside.get(t.id), same = rec && rec.was === tabKey(t), el = $('#view-doc');
    aside.delete(t.id);
    if (rec?.page && same && (back || t.type !== 'quotes')) { el.replaceChildren(rec.page); shown = t.id; }
    else { renderDoc(t); if (same) putBack(el, rec.rows); }
    if (same && back) el.scrollTop = rec.top;
  }
  if (isPhone()) setPane('center');
  renderTabs();
  if (['notes', 'checklists', 'projects'].includes(state.left)) renderLeft();
}
/** the open page again after a change: the scroll stays, and what's typed in a form isn't lost */
export function redrawDoc(t) {
  const el = $('#view-doc'), d = draftsOn(el), top = el.scrollTop;
  if (d?.page) return;
  renderDoc(t);
  putBack(el, d?.rows);
  el.scrollTop = top;
}
export function renderDoc(t) {
  const el = $('#view-doc');
  shown = t.id;
  el.scrollTop = 0;
  ({ page: renderPage, section: renderSection, note: renderNote, checklist: renderChecklist, shopping: renderShopping, toolbox: renderToolbox, history: renderHistory, projects: renderProjects, project: renderProject, ckboard: renderCkBoard, fun: renderFun, accounts: renderAccounts, maint: renderMaint, recalls: renderRecalls,
    specs: renderSpecs, fuel: renderFuel, spend: renderSpending, codes: renderCodes, glovebox: renderGlovebox, quotes: renderQuotes, wear: renderWear, cars: renderAllCars })[t.type](el, t);
}

// ================================================================ modal
export function openModal(title, html, narrow = false) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('.modal-card').classList.toggle('narrow', narrow);
  $('.modal-card').classList.remove('mn-side', 'nh-wide');
  $('#modal').classList.remove('hidden');
}
export function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; $('.modal-card').classList.remove('mn-side', 'nh-wide'); }

// ================================================================ global search
/** the top bar's search box only opens Spotlight (ui/spotlight.js), where the searching happens */
function bindGlobalSearch() {
  const inp = $('#gsearch');
  inp.readOnly = true;
  inp.addEventListener('mousedown', (e) => { e.preventDefault(); openSpotlight(); });
  inp.addEventListener('focus', () => { inp.blur(); openSpotlight(); });
}

function bindKeys() {
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); toggleSpotlight(); return; }
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable) return;
    // / = search / go to a page (the numpad's / stays Isolate, like Blender's local view)
    if (e.key === '/' && e.code !== 'NumpadDivide' && !e.ctrlKey && !e.metaKey && !e.altKey && $('#modal').classList.contains('hidden')) { e.preventDefault(); openSpotlight(); return; }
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
    if (k === 'i' || e.code === 'NumpadDivide') toggleI();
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
