// spotlight: search like Apple's Spotlight (owner request 48). / or Ctrl+K (or the top bar's search box, or the phone's search button) opens
// a floating panel in the middle of the screen: a big search field, a Top hit, results grouped by kind and, when there's room, a preview of
// the highlighted one. With nothing typed it shows what you opened from here lately (Recent) and every page (Go to).
// ↑ ↓ move, ↵ opens, Esc (or a click outside) closes. Rows are { icon, title, sub, subHtml?, badge?, kind, prev() → HTML, go(), rk? }.
import { I, car, carParts, esc, garage, h, isPhone, linkedSummary, mBadge, manual, openNode, pname, selectPart, store, stripMd, toolbox, ws } from '../main.js';
import { LAYER_BY_ID, PART_BY_ID } from '../parts.js';
import { BY, costText, docSnippet, fmtDate, fmtMiles, historyHit, openHistory } from './history.js';
import { openNote } from './notes.js';
import { gloveHits, openGlovebox } from './glovebox.js';
import { openPage } from './pages.js';
import { openShopping } from './shopping.js';
import { SHOP_NAME, pnKey } from './match.js';
import { openToolbox } from './toolbox.js';
import { dueText, openMaint, schedList } from './maint.js';
import { warrantyOf } from './warranty.js';
import { carItem, checklistItem, gotoGroups, pageByLabel, projectItem } from './goto.js';

const SL = { el: null, rows: [], sel: 0, seq: 0, back: null, timer: 0 };
const RECENT_MAX = 6;
const para = (s) => s ? `<p>${esc(s)}</p>` : '';
const dl = (rows) => `<dl>${rows.filter(r => r[1]).map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;

// ---- result rows for the things search finds --------------------------------------------------------------------------------------------
function partItem(p) {
  const layer = LAYER_BY_ID[p.layer]?.name || '';
  return { icon: 'part', title: pname(p.id), sub: `Part · ${layer}`, kind: 'Car part', go: () => selectPart(p.id, { focus: true }), rk: { k: 'part', id: p.id, car: car.id },
    prev: () => { const last = ws.historyForPart(p.id).filter(e => e.status === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
      return dl([['Group', layer], ['Linked', linkedSummary(p.id)], ['Last done', last ? `${fmtDate(last.date)} · ${last.title}` : '']]) + '<p class="faint">Opens on the car with its manual pages, labor times and parts.</p>'; } };
}
function noteItem(n) {
  return { icon: 'notes', title: n.title || '(untitled note)', sub: `Note · ${stripMd(n.body).slice(0, 80)}`, kind: 'Note', go: () => openNote(n.id), rk: { k: 'note', id: n.id, car: car.id },
    prev: () => `<div class="sl-text">${esc(stripMd(n.body).slice(0, 700))}</div>${(n.tags || []).length ? `<p class="faint">${n.tags.map(t => '#' + esc(t)).join(' ')}</p>` : ''}` };
}
function histItem(e, q = '') {
  const snip = q && !(e.title + ' ' + e.who + ' ' + e.notes).toLowerCase().includes(q.toLowerCase()) && docSnippet(e, q.toLowerCase());
  return { icon: 'history', title: e.title || '(untitled job)', sub: `History · ${fmtDate(e.date)}${e.mileage ? ' · ' + fmtMiles(e.mileage) : ''} · ${BY[e.by] || e.by}${e.who ? ' (' + e.who + ')' : ''}${snip ? ' · ' + snip : ''}`,
    kind: 'Service history', go: () => openHistory({ focus: e.id, q: snip ? q : '' }), rk: { k: 'hist', id: e.id, car: car.id },
    prev: () => dl([['Date', fmtDate(e.date)], ['Mileage', e.mileage ? fmtMiles(e.mileage) : ''], ['By', `${BY[e.by] || e.by}${e.who ? ' · ' + e.who : ''}`], ['Cost', costText(e.cost)]]) + (e.notes ? `<div class="sl-text">${esc(e.notes.slice(0, 500))}</div>` : '') };
}
function gloveItem(x) {
  return { icon: 'glovebox', title: x.title, sub: `Glovebox${x.secret || !x.value ? '' : ' · ' + String(x.value).slice(0, 40)}`, kind: 'Glovebox', go: () => openGlovebox(),
    prev: () => (x.value ? `<p class="sl-code">${x.secret ? 'Hidden: open the Glovebox to show it' : esc(x.value)}</p>` : '') + (x.notes ? `<div class="sl-text">${esc(x.notes.slice(0, 500))}</div>` : '') };
}
function shopItem(s) {
  const st = SHOP_NAME[s.status] || s.status, w = warrantyOf(s);
  return { icon: 'shopping', title: s.name || '(unnamed)', sub: `Shopping list · ${st}${s.pn ? ' · #' + s.pn : ''}${s.price ? ' · ' + s.price : ''}`, kind: 'Shopping list',
    go: () => openShopping({ view: 'list', flash: s.id }), rk: { k: 'shop', id: s.id, car: car.id },
    prev: () => dl([['Status', st], ['Part #', s.pn], ['Price', s.price ? `${s.price}${s.qty > 1 ? ' × ' + s.qty : ''}` : ''], ['From', s.store || s.source], ['Bought', s.status !== 'need' && s.bought ? fmtDate(s.bought) : ''],
      ['Car part', s.part ? pname(s.part) : ''], ['Warranty', w ? w.text : '']]) + (s.notes ? `<div class="sl-text">${esc(String(s.notes).slice(0, 400))}</div>` : '') };
}
function toolItem(t) {
  return { icon: 'toolbox', title: t.name || '(unnamed tool)', sub: `Toolbox${t.brand ? ' · ' + t.brand : ''}${t.pn ? ' · #' + t.pn : ''}${t.owner ? ' · ' + t.owner : ''}`, kind: 'Tool', go: () => openToolbox({ focus: t.id }), rk: { k: 'tool', id: t.id },
    prev: () => dl([['Brand', t.brand], ['Part #', t.pn], ['Paid', t.price], ['Whose', t.owner || 'Yours']]) + (t.notes ? `<div class="sl-text">${esc(String(t.notes).slice(0, 400))}</div>` : '') };
}
function maintItem({ x, s }) {
  return { icon: 'maint', title: x.title || '(untitled)', sub: `Maintenance · ${dueText(s)}`, kind: 'Maintenance', go: () => openMaint(x.id), rk: { k: 'maint', id: x.id, car: car.id },
    prev: () => dl([['Next', dueText(s)], ['Last done', s.last ? [s.last.date ? fmtDate(s.last.date) : '', s.last.mileage != null ? fmtMiles(s.last.mileage) : ''].filter(Boolean).join(' · ') : 'Not logged yet'], ['Car part', x.part ? pname(x.part) : '']]) + para(x.notes) };
}
function torqueItem(part, r) {
  return { icon: 'target', title: `${r.what || 'Torque'}: ${r.v || '?'}`, sub: `Torque · ${pname(part)}`, kind: 'Torque spec', go: () => selectPart(part, { focus: true }),
    prev: () => dl([['Torque', r.v], ['For', r.what], ['Car part', pname(part)], ['From', r.src?.title]]) };
}
function orderItem(o) {
  const items = o.items || [];
  return { icon: 'box', title: o.title || 'RockAuto order', sub: `Order · ${o.status}${o.date ? ' · ' + fmtDate(o.date) : ''} · ${items.length} part${items.length === 1 ? '' : 's'}`, kind: 'RockAuto order',
    go: () => openShopping({ view: 'orders', order: o.id }), rk: { k: 'order', id: o.id, car: car.id },
    prev: () => dl([['Status', o.status], ['Ordered', o.date ? fmtDate(o.date) : ''], ['Total', o.total]]) + `<ul class="sl-steps">${items.slice(0, 12).map(l => `<li>${esc([l.brand, l.name, l.pn ? '#' + l.pn : ''].filter(Boolean).join(' '))}</li>`).join('')}</ul>` };
}
/** every word typed is in the text (part numbers also without their dashes) */
const has = (q, ...texts) => {
  const hay = texts.filter(Boolean).join(' ').toLowerCase(), pn = pnKey(q);
  return q.split(/\s+/).every(w => hay.includes(w)) || (pn.length >= 4 && /\d/.test(pn) && texts.some(t => pnKey(t).includes(pn)));
};
const RANK_ST = { need: 0, ordered: 1, have: 2 };
/** [group, rows] for the lists on the car and the toolbox (request 55) */
function listGroups(ql) {
  const shop = ws.shopping.filter(s => has(ql, s.name, s.pn, s.store, s.source, s.brand)).sort((a, b) => (RANK_ST[a.status] ?? 3) - (RANK_ST[b.status] ?? 3));
  const tools = toolbox?.loaded ? toolbox.all.filter(t => has(ql, t.name, t.brand, t.pn)) : [];
  const mt = schedList().filter(({ x }) => has(ql, x.title, x.notes));
  const tq = Object.entries(car.torque || {}).flatMap(([p, rows]) => !PART_BY_ID[p] || !Array.isArray(rows) ? [] : rows.filter(r => r && (r.what || r.v) && has(ql, r.what, r.v, pname(p), 'torque')).map(r => torqueItem(p, r)));
  const ord = ws.orders.filter(o => has(ql, o.title, o.number, ...(o.tracking || []).map(t => t.number), ...(o.items || []).map(l => [l.brand, l.name, l.pn].join(' '))));
  return [['Maintenance', mt.slice(0, 4).map(maintItem)], ['Shopping list', shop.slice(0, 5).map(shopItem)], ['Toolbox', tools.slice(0, 5).map(toolItem)], ['Torque specs', tq.slice(0, 5)], ['RockAuto orders', ord.slice(0, 3).map(orderItem)]];
}
function sectionItem(e) {
  const path = e.path.slice(0, -1).join(' › ');
  return { icon: 'manual', title: e.t, badge: mBadge(e.m), sub: path, kind: 'Manual section', go: () => openNode(e.m, e.node, e.path), prev: () => para(path) + '<p class="faint">A section of the service manual.</p>' };
}
function pageHit(r) {
  const snippet = r.snippet.replace(/<(?!\/?mark>)[^>]*>/g, '');
  return { icon: 'page', title: r.title, badge: mBadge(r.m), subHtml: snippet, kind: 'Manual page', go: () => openPage(r.m, r.p, r.title), prev: () => `<div class="sl-text">…${snippet}…</div>` };
}

// ---- Recent: what was opened from here, newest first (per browser) -------------------------------------------------------------------
function remember(rk) {
  if (!rk) return;
  const key = JSON.stringify(rk);
  store.set('slRecent', [rk, ...store.get('slRecent', []).filter(x => JSON.stringify(x) !== key)].slice(0, 20));
}
function recentItems() {
  const out = [];
  for (const r of store.get('slRecent', [])) {
    if (r.car && r.car !== car?.id) continue;   // things on another car show when that car is open
    const it = r.k === 'page' ? pageByLabel(r.id)
      : r.k === 'project' ? (ws.project(r.id) && projectItem(ws.project(r.id)))
      : r.k === 'checklist' ? (ws.checklist(r.id) && checklistItem(ws.checklist(r.id)))
      : r.k === 'note' ? (ws.note(r.id) && noteItem(ws.note(r.id)))
      : r.k === 'part' ? (PART_BY_ID[r.id] && partItem(PART_BY_ID[r.id]))
      : r.k === 'shop' ? (ws.shopping.find(s => s.id === r.id) && shopItem(ws.shopping.find(s => s.id === r.id)))
      : r.k === 'tool' ? (toolbox?.loaded && toolbox.all.find(t => t.id === r.id) && toolItem(toolbox.all.find(t => t.id === r.id)))
      : r.k === 'maint' ? (ws.schedItem(r.id) && maintItem(schedList().find(({ x }) => x.id === r.id)))
      : r.k === 'order' ? (ws.order(r.id) && orderItem(ws.order(r.id)))
      : r.k === 'hist' ? (ws.history.find(e => e.id === r.id) && histItem(ws.history.find(e => e.id === r.id)))
      : r.k === 'car' ? ((garage?.cars || []).find(c => c.id === r.id && c.id !== car?.id) && carItem(garage.cars.find(c => c.id === r.id))) : null;
    if (it) out.push(it);
    if (out.length >= RECENT_MAX) break;
  }
  return out;
}

// ---- the search --------------------------------------------------------------------------------------------------------------------
async function search(raw) {
  const q = raw.trim().replace(/^\/\s*/, '');   // a "/" that slipped in from the shortcut isn't part of the search
  const my = ++SL.seq;
  const go = gotoGroups(q);
  if (!q) return draw([['Recent', recentItems()], ...go], false);
  if (q.length < 2) return draw(go, true);
  const ql = q.toLowerCase();
  const parts = carParts().filter(p => (pname(p.id) + ' ' + p.terms.join(' ') + ' ' + p.kw.join(' ')).toLowerCase().includes(ql)).slice(0, 6).map(partItem);
  const hist = ws.history.filter(e => historyHit(e, q)).slice(0, 5).map(e => histItem(e, q));
  const notes = ws.notes.filter(n => (n.title + ' ' + n.body).toLowerCase().includes(ql)).slice(0, 4).map(noteItem);
  const secs = manual.findNodes(q, 6).map(sectionItem);
  const glove = gloveHits(ql).slice(0, 4).map(gloveItem);
  const [goPages, ...goMore] = go;
  const groups = [goPages, ['Parts', parts], ...goMore, ...listGroups(ql), ['Manual sections', secs], ['Notes', notes], ['Glovebox', glove], ['Service history', hist]];
  draw(groups, true);
  const fts = await manual.search(q).catch(() => []);
  if (my !== SL.seq || !open()) return;
  draw([...groups, ['Manual text', fts.slice(0, 8).map(pageHit)]], true, true);
}

/** the best match goes on top as the Top hit: a name that starts with what you typed wins, then the first group's first row */
function topHit(groups) {
  const all = groups.flatMap(([, list]) => list);
  return all.find(x => x.fit === 0) || all.find(x => x.title.toLowerCase().startsWith(SL.q)) || all[0];
}

function draw(groups, withTop, keep = false) {
  const list = SL.el.querySelector('.sl-list');
  const prevSel = SL.rows[SL.sel];
  groups = groups.filter(([, l]) => l.length);
  const top = withTop ? topHit(groups) : null;
  if (top) groups = [['Top hit', [top]], ...groups.map(([n, l]) => [n, l.filter(x => x !== top)]).filter(([, l]) => l.length)];
  SL.rows = [];
  list.innerHTML = '';
  for (const [name, items] of groups) {
    list.append(h(`<div class="sl-g">${esc(name)}</div>`));
    for (const it of items) {
      const i = SL.rows.length;
      SL.rows.push(it);
      const row = h(`<div class="sl-row${name === 'Top hit' ? ' sl-top' : ''}" data-i="${i}" role="option"><span class="sl-ic">${I[it.icon] || I.page}</span>
        <span class="sl-tx"><span class="sl-t">${esc(it.title)}${it.badge ? ' ' + it.badge : ''}</span>${it.subHtml != null ? `<span class="sl-s">${it.subHtml}</span>` : it.sub ? `<span class="sl-s">${esc(it.sub)}</span>` : ''}</span>
        <span class="sl-k">${esc(it.kind || '')}</span></div>`);
      row.onmousemove = () => { if (SL.sel !== i) select(i, false); };
      row.onclick = () => pick(i);
      list.append(row);
    }
  }
  if (!SL.rows.length) list.innerHTML = `<div class="sl-none">No results for “${esc(SL.q)}”</div>`;
  // keep the highlighted row when the manual text arrives below it
  const again = keep && prevSel ? SL.rows.indexOf(prevSel) : -1;
  select(again >= 0 ? again : 0, false);
  SL.el.classList.toggle('empty', !SL.rows.length);
}

function select(i, scroll = true) {
  SL.sel = Math.max(0, Math.min(i, SL.rows.length - 1));
  SL.el.querySelectorAll('.sl-row').forEach(r => r.classList.toggle('on', +r.dataset.i === SL.sel));
  if (scroll) SL.el.querySelector('.sl-row.on')?.scrollIntoView({ block: 'nearest' });
  const it = SL.rows[SL.sel], pv = SL.el.querySelector('.sl-prev');
  if (!it) { pv.innerHTML = ''; return; }
  let body = '';
  try { body = it.prev ? it.prev() : ''; } catch { body = ''; }
  pv.innerHTML = `<div class="sl-ph">${I[it.icon] || I.page}<span>${esc(it.title)}</span><span class="badge">${esc(it.kind || '')}</span></div>
    <div class="sl-pb">${body}<div class="sl-hint"><kbd>↵</kbd> to open</div></div>`;
}

function pick(i) {
  const it = SL.rows[i];
  if (!it) return;
  remember(it.rk);
  closeSpotlight();
  it.go();
}

// ---- open / close ------------------------------------------------------------------------------------------------------------------
function build() {
  if (SL.el) return;
  SL.el = h(`<div class="sl hidden"><div class="sl-box" role="dialog" aria-label="Search Peeg">
    <div class="sl-in"><label class="sl-field">${I.search}<input type="search" placeholder="Search pages, parts, lists, tools, notes, the manual…" autocomplete="off" spellcheck="false" aria-label="Search"></label><kbd title="Close">esc</kbd><button class="btn sl-x" type="button">Cancel</button></div>
    <div class="sl-body"><div class="sl-list" role="listbox"></div><div class="sl-prev"></div></div>
    <div class="sl-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div></div></div>`);
  document.body.append(SL.el);
  const inp = SL.el.querySelector('input');
  inp.oninput = () => { SL.q = inp.value.trim().replace(/^\/\s*/, '').toLowerCase(); clearTimeout(SL.timer); SL.timer = setTimeout(() => search(inp.value), 90); };
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); select(SL.rows.length ? (SL.sel + 1) % SL.rows.length : 0); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); select(SL.rows.length ? (SL.sel - 1 + SL.rows.length) % SL.rows.length : 0); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(SL.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (inp.value) { inp.value = ''; inp.oninput(); } else closeSpotlight(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); closeSpotlight(); }
  };
  SL.el.addEventListener('mousedown', (e) => { if (e.target === SL.el) { e.preventDefault(); closeSpotlight(); } });
  SL.el.querySelector('.sl-in kbd').onclick = closeSpotlight;
  SL.el.querySelector('.sl-x').onclick = closeSpotlight;
}
const open = () => SL.el && !SL.el.classList.contains('hidden');
export const spotlightOpen = open;

export function openSpotlight(q = '') {
  build();
  if (!open()) SL.back = document.activeElement;
  SL.el.classList.remove('hidden');
  SL.el.classList.toggle('phone', isPhone());
  const inp = SL.el.querySelector('input');
  inp.placeholder = isPhone() ? 'Search Peeg' : 'Search pages, parts, lists, tools, notes, the manual…';
  inp.value = q;
  SL.q = q.toLowerCase();
  search(q);
  inp.focus();
  inp.select();
}
export function closeSpotlight() {
  if (!open()) return;
  SL.el.classList.add('hidden');
  SL.seq++;
  const b = SL.back;
  SL.back = null;
  if (b && b !== document.body && document.contains(b) && b.id !== 'gsearch') b.focus?.();
  else document.activeElement?.blur?.();
}
export function toggleSpotlight() { if (open()) closeSpotlight(); else openSpotlight(); }
