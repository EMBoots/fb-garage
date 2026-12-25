// storerun: standing in the store with a phone (owner request 57). Everything still to buy, for every car you can edit, by store, with big
// checkboxes and a spot for the price you paid. The open car's items are saved the usual way (workspace.js, which also works offline);
// the other cars' go to POST /api/storerun/<car>/<item> (overview.py). A tick that can't be sent is kept in this browser and sent later.
import { $, $$, api, car, canEdit, esc, fmtMoney, h, me, store, toast, ws } from '../main.js';
import { moneyOf, moneyOrNull } from '../num.js';
import { localDay } from './projects.js';
import { staleAllCars } from './allcars.js';

const SR = { el: null, cars: null, err: '', done: new Map(), at: '', key: null, vis: null, lock: null, timer: 0, sending: false };
const NONE = 'No store picked';
const qKey = () => `storerun:${me.user}`;
const queue = () => store.get(qKey(), {});
const idOf = (carId, id) => `${carId}/${id}`;

/** open it; at = the store to show first */
export async function openStoreRun(at = '') {
  closeStoreRun();
  Object.assign(SR, { cars: null, err: '', done: new Map(), at });
  SR.el = h('<div class="gm sr" role="dialog" aria-label="Store run"></div>');
  document.body.append(SR.el);
  document.body.classList.add('gm-on');
  SR.key = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeStoreRun(); } };
  document.addEventListener('keydown', SR.key);
  SR.vis = () => { if (document.visibilityState === 'visible') wake(); };
  document.addEventListener('visibilitychange', SR.vis);
  SR.timer = setInterval(sendStoreRun, 15000);
  wake();
  draw();
  await sendStoreRun();   // ticks from last time first, so the list below knows about them
  try { SR.cars = (await api('/api/overview')).cars; } catch { SR.err = 'Couldn’t reach Peeg, so this only shows the open car.'; }
  draw();
}
export function closeStoreRun() {
  if (!SR.el) return;
  SR.el.remove();
  SR.el = null;
  document.body.classList.remove('gm-on');
  document.removeEventListener('keydown', SR.key);
  document.removeEventListener('visibilitychange', SR.vis);
  clearInterval(SR.timer);
  SR.lock?.release().catch(() => {});
  SR.lock = null;
  staleAllCars();
}
async function wake() {
  try {
    if (!SR.el || !('wakeLock' in navigator) || (SR.lock && !SR.lock.released)) return;
    const lock = await navigator.wakeLock.request('screen');
    if (SR.el) SR.lock = lock; else lock.release().catch(() => {});   // closed before the browser answered
  } catch { /* the screen may turn off */ }
}

/** what to show: still to buy, plus what was ticked since this opened. [{ key, car, carName, id, name, qty, …, on, paid }] */
function items() {
  const out = [], seen = new Set(), wait = queue();
  const add = (c, name, s) => {
    const key = idOf(c, s.id);
    if (seen.has(key)) return;
    seen.add(key);
    const d = SR.done.get(key);
    if (!d && wait[key]?.have) return;   // bought last time, still waiting to be sent
    out.push({ ...s, ...(d ? d.was : {}), key, car: c, carName: name, qty: parseFloat(s.qty) || 1, on: !!d, paid: d ? d.price : '' });
  };
  if (car && ws && canEdit()) for (const s of ws.shopping) if (s.status === 'need' || SR.done.has(idOf(car.id, s.id))) add(car.id, car.nickname || car.name, s);
  for (const c of SR.cars || []) if (c.role !== 'view' && c.id !== car?.id) for (const s of c.buy) add(c.id, c.nickname || c.name, s);
  return out;
}
const storeOf = (s) => String(s.store || s.source || '').trim() || NONE;

/** bought (have) or not after all; price = each, as typed */
function mark(it, have, price) {
  const was = SR.done.get(it.key)?.was || { price: it.price || '', buyer: it.buyer || '', store: it.store || '', source: it.source || '' };
  if (have) SR.done.set(it.key, { was, price }); else SR.done.delete(it.key);
  if (it.car === car?.id) {
    ws.updateShop(it.id, have ? { status: 'have', price } : { status: 'need', price: was.price, buyer: was.buyer });
    return;
  }
  const q = queue();
  q[it.key] = have ? { have: true, price, date: localDay() } : { have: false, price: was.price, buyer: was.buyer };
  store.set(qKey(), q);
  sendStoreRun();
}
/** send the ticks that are waiting (also when Peeg starts: main.js) */
export async function sendStoreRun() {
  if (SR.sending || !me) return;
  SR.sending = true;
  try {
    for (const [key, body] of Object.entries(queue())) {
      let r;
      try { r = await fetch(`/api/storerun/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { break; }   // no signal
      if (r.status >= 500 || r.status === 401 || r.status === 429) break;
      const q = queue();
      if (JSON.stringify(q[key]) === JSON.stringify(body)) { delete q[key]; store.set(qKey(), q); }   // unless it changed while it was sent
      if (!r.ok) toast(r.status === 404 ? 'Something you ticked was deleted from its list in the meantime' : 'Couldn’t save something you ticked: ' + ((await r.json().catch(() => ({}))).error || r.status));
    }
  } finally { SR.sending = false; }
  drawWait();
}
function drawWait() {
  const el = SR.el && $('.sr-wait', SR.el), n = Object.keys(queue()).length;
  if (el) el.textContent = n ? `${n} waiting for a signal` : '';
}
function drawSum() {
  const el = SR.el && $('.sr-sum', SR.el);
  if (!el) return;
  const got = items().filter(i => i.on), sum = got.reduce((a, i) => a + moneyOf(i.paid) * i.qty, 0);
  el.innerHTML = `<b>${got.length}</b> in the cart${sum ? ` · <b>${fmtMoney(sum)}</b>` : ''}`;
}

function rowHtml(i) {
  const many = new Set(items().map(x => x.car)).size > 1;
  const sub = [many ? i.carName : '', i.pn ? `#${i.pn}` : '', i.notes].filter(Boolean).join(' · ');
  return `<div class="sr-row${i.on ? ' on' : ''}" data-key="${esc(i.key)}">
    <button class="sr-tick" role="checkbox" aria-checked="${i.on}" aria-label="${esc(i.name || 'Item')}"><span class="sr-box">${i.on ? '✓' : ''}</span>
      <span class="sr-name"><b>${esc(i.name || '(unnamed)')}${i.qty !== 1 ? ` <span class="sr-qty">× ${esc(String(i.qty))}</span>` : ''}</b>${sub ? `<span class="sr-sub">${esc(sub)}</span>` : ''}</span></button>
    ${i.on ? `<label class="sr-paid"><span>Paid${i.qty !== 1 ? ' each' : ''}</span><input class="field" inputmode="decimal" value="${esc(i.paid)}" placeholder="$"></label>` : i.price ? `<span class="sr-est">${esc(i.price)}</span>` : ''}</div>`;
}
function draw() {
  if (!SR.el) return;
  const all = items(), by = new Map();
  for (const i of all) { const s = storeOf(i); if (!by.has(s)) by.set(s, []); by.get(s).push(i); }
  const names = [...by.keys()].sort((a, b) => (a === NONE) - (b === NONE) || by.get(b).length - by.get(a).length || a.localeCompare(b));
  if (SR.at && !by.has(SR.at)) SR.at = '';
  // at one store: its items first, then the ones that could come from anywhere
  const show = SR.at ? [SR.at, ...(SR.at !== NONE && by.has(NONE) ? [NONE] : [])] : names;
  const top = $('.sr-list', SR.el)?.scrollTop || 0;
  SR.el.innerHTML = `<div class="gm-top"><div class="gm-title">Store run</div><button class="gm-x" data-a="x" title="Close (Esc)">✕</button></div>
    ${names.length > 1 ? `<div class="sr-chips"><button class="${SR.at ? '' : 'on'}" data-at="">All ${all.length}</button>${names.map(n => `<button class="${SR.at === n ? 'on' : ''}" data-at="${esc(n)}">${esc(n)} ${by.get(n).length}</button>`).join('')}</div>` : ''}
    ${SR.err ? `<div class="small faint sr-err">${esc(SR.err)}</div>` : ''}
    <div class="sr-list">${show.map(n => `<h2>${esc(n)}</h2>${by.get(n).map(rowHtml).join('')}`).join('') || `<div class="sr-none">${SR.cars || SR.err ? 'Nothing to buy. Things marked To buy on a shopping list show up here.' : 'Loading…'}</div>`}</div>
    <div class="sr-foot"><div><div class="sr-sum"></div><div class="small faint sr-wait"></div></div><button class="gm-btn primary" data-a="x">Done</button></div>`;
  $('.sr-list', SR.el).scrollTop = top;
  drawSum(); drawWait();
  $$('[data-a=x]', SR.el).forEach(b => (b.onclick = closeStoreRun));
  $$('[data-at]', SR.el).forEach(b => (b.onclick = () => { SR.at = b.dataset.at; $('.sr-list', SR.el).scrollTop = 0; draw(); }));
  $$('.sr-row', SR.el).forEach(el => {
    const it = all.find(i => i.key === el.dataset.key);
    $('.sr-tick', el).onclick = () => { mark(it, !it.on, it.on ? '' : it.price || ''); draw(); };
    const p = $('.sr-paid input', el);
    if (!p) return;
    p.onfocus = () => p.select();
    p.onkeydown = (e) => { if (e.key === 'Enter') p.blur(); };
    p.onchange = () => {
      const n = moneyOrNull(p.value), price = n == null ? '' : fmtMoney(n);
      it.paid = p.value = price;
      mark(it, true, price);
      drawSum();
    };
  });
}
