// orders: RockAuto orders on the shopping list (owner request 52). RockAuto has no export and no API, so an order comes in as text:
// the order confirmation email or the order page pasted in (Ctrl+A, Ctrl+C; a pasted web page keeps its table cells), or a dropped
// file: the saved email (.eml), the saved page (.html), a PDF of it or a screenshot (read like a scanned report). parseOrder() guesses
// the order number, date, lines, shipping, tax, total and tracking numbers; the person checks them in the form before saving.
// Saved orders are ws.orders. Each line can be put on the shopping list (`shop` = the shopping item's id): the shopping items carry
// the money for the spending report, so an order's own total is only shown here.
import { $, $$, I, canEdit, carPeople, esc, fmtMoney, h, money, toast, ws, youOr } from '../main.js';
import { findDates, readDocument } from '../scan.js';
import { fmtDate } from './history.js';
import { localDay, pjOrder } from './projects.js';
import { suggestParts } from './shopping.js';
import { trashed } from './trash.js';

export const ORDER_ST = { ordered: 'Ordered', shipped: 'Shipped', delivered: 'Delivered', returned: 'Returned', cancelled: 'Cancelled' };
// what a line's shopping item is while the order is in that state (returned / cancelled orders don't touch the list)
const SHOP_ST = { ordered: 'ordered', shipped: 'ordered', delivered: 'have' };
const SHOP_NAME = { need: 'To buy', ordered: 'Ordered', have: 'Have it' };
export const raSearch = (pn) => 'https://www.rockauto.com/en/partsearch/?partnum=' + encodeURIComponent(pn);

// ---------------------------------------------------------------- reading an order out of text
// RockAuto's catalog groups (they head the lines of an order under each car)
const CATS = new Set(['belt drive', 'body & lamp assembly', 'brake & wheel hub', 'cooling system', 'drivetrain', 'electrical', 'electrical-bulb & socket',
  'electrical-connector', 'electrical-switch & relay', 'engine', 'exhaust & emission', 'fuel & air', 'heat & air conditioning', 'ignition', 'interior',
  'steering', 'suspension', 'transmission-automatic', 'transmission-manual', 'wiper & washer', 'tool & hardware', 'accessories']);
// a table's header row ("Part Number  Description  Price  Qty  Total")
const HEAD = new Set(['part', 'parts', 'number', 'no', '#', 'brand', 'manufacturer', 'mfr', 'description', 'item', 'items', 'price', 'unit', 'each', 'qty',
  'quantity', 'total', 'amount', 'extended', 'ext', 'line', 'cost', 'product', 'catalog']);
const isHead = (s) => { const w = s.toLowerCase().replace(/[:.()/]/g, ' ').split(/\s+/).filter(Boolean); return w.length > 0 && w.every(x => HEAD.has(x)); };
// lines that are never part of an item: addresses, payment, links, small print
const NOISE = /(https?:\/\/|www\.|\S@\S|\b(ship(ping)? to|bill(ing)? to|sold to|address|phone|e-?mail|visa|mastercard|amex|discover|paypal|card ending|thank you|questions|unsubscribe|privacy|copyright|customer service|order status|return policy|warranty)\b)/i;
// the order's money lines; '' = recognised but not kept
const SUMS = [['subtotal', /^(sub-?\s?total|merchandise( total)?|items? total|parts total|product total)\b/i], ['shipping', /^(shipping|s\s?&\s?h\b|handling|freight|delivery)/i],
  ['tax', /^(sales\s+)?tax\b/i], ['total', /^(order total|grand total|total|amount (charged|paid)|you paid|charged)\b/i],
  ['', /^(discount|coupon|promo|savings|credit|refund|balance|payment|paid|core (deposit|charge)s? total)\b/i]];
const AMT = /(-?)\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?|(?<=^|\t| {2})(-?\d{1,5}\.\d{2})(?=$|\t| {2})/g;
/** money amounts in a line: "$24.79", "$1,204.00", or a bare "24.79" standing in its own table cell */
function amounts(s) {
  return [...s.matchAll(AMT)].map(m => ({
    v: m[4] != null ? parseFloat(m[4]) : (m[1] ? -1 : 1) * parseFloat(m[2].replace(/,/g, '') + '.' + (m[3] || '00')),
    i: m.index, end: m.index + m[0].length }));
}
const cash = (v) => (v == null || isNaN(v) ? '' : fmtMoney(v));
const PN = /^(?=[A-Z0-9.\-/]*\d)[A-Z0-9][A-Z0-9.\-/]{1,24}$/i;
const caps = (w) => /^[A-Z][A-Z&'.-]*$/.test(w) && w.length >= 2;
/** "MOOG K6145 Suspension Ball Joint; Lower" → brand MOOG, part # K6145, the rest is the name (RockAuto writes brands in capitals) */
export function splitDesc(d) {
  let brand = '', pn = '';
  const alt = d.match(/\{#[^}]*\}/);   // RockAuto's "{#12345, 67890}" = other numbers for the same part
  d = d.replace(/\{#[^}]*\}/g, ' ');
  const lab = d.match(/(?:part\s*(?:number|no\.?|#)|p\/n|\bsku)\s*[:#]?\s*([A-Z0-9][A-Z0-9.\-/]{2,24})/i);
  if (lab) { pn = lab[1]; d = d.replace(lab[0], '\t'); }
  let rest;
  const cells = d.split(/\t| {3,}/).map(x => x.trim()).filter(Boolean);
  if (cells.length > 1) {
    rest = [];
    for (const c of cells) {
      if (!brand && !rest.length && !/\d/.test(c) && c.length <= 30 && c.split(' ').every(caps)) brand = c;
      else if (!pn && PN.test(c)) pn = c;
      else rest.push(c);
    }
    rest = rest.join(' · ');
  } else {
    const w = (cells[0] || '').split(/\s+/).filter(Boolean);
    let j = 0;
    while (j < w.length && j < 3 && caps(w[j])) j++;
    if (j > 0 && !pn && j < w.length && PN.test(w[j])) { brand = w.slice(0, j).join(' '); pn = w[j]; rest = w.slice(j + 1); }
    else if (j > 0 && lab && j < w.length) { brand = w.slice(0, j).join(' '); rest = w.slice(j); }
    else if (!pn && w.length > 1 && PN.test(w[0]) && /[A-Z]/i.test(w[0]) && /\d/.test(w[0])) { pn = w[0]; rest = w.slice(1); }
    else rest = w;
    rest = rest.join(' ');
  }
  const name = rest.replace(/\s+/g, ' ').replace(/^[\s;,|:·-]+|[\s;,|:·-]+$/g, '');
  return { brand, pn, name, alt: alt ? alt[0].slice(2, -1).trim() : '' };
}
function trackingIn(lines, number) {
  const out = [], seen = new Set();
  const add = (carrier, n) => { n = n.replace(/\s/g, '').toUpperCase(); if (n === number || seen.has(n)) return; seen.add(n); out.push({ carrier, number: n }); };
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/\b1Z[0-9A-Z]{16}\b/gi)) add('UPS', m[0]);
    if (!/track/i.test(line)) return;
    const near = line + ' ' + (lines[i + 1] || '');
    const who = /fedex/i.test(near) ? 'FedEx' : /usps|postal/i.test(near) ? 'USPS' : /\bdhl\b/i.test(near) ? 'DHL' : /\bups\b/i.test(near) ? 'UPS' : '';
    for (const m of near.matchAll(/\b(\d{12}|\d{15}|\d{20,22}|[A-Z]{2}\d{9}US)\b/g)) add(who || (m[1].length >= 20 || /US$/.test(m[1]) ? 'USPS' : 'FedEx'), m[1]);
  });
  return out;
}
export const trackUrl = (t) => {
  const n = encodeURIComponent(t.number || '');
  return { UPS: `https://www.ups.com/track?tracknum=${n}`, FedEx: `https://www.fedex.com/fedextrack/?trknbr=${n}`,
    USPS: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`, DHL: `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}` }[t.carrier] || '';
};

/**
 * Guess a RockAuto order from the text of its confirmation email / order page.
 * → { number, date, items: [{ brand, pn, name, qty, price, car, cat, core?, alt? }], subtotal, shipping, tax, total, tracking: [{ carrier, number }], unread: [lines with
 *   money that weren't understood] }
 * Works on one line per item ("MOOG K6145 Ball Joint  $18.79  2  $37.58", or tab-separated cells) and on one value per line (a copied
 * table: brand, part #, name, then price, quantity and line total each on their own line).
 */
export function parseOrder(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const o = { number: '', date: '', items: [], subtotal: '', shipping: '', tax: '', total: '', tracking: [], unread: [] };
  const num = raw.match(/order\s*(?:number|no\.?|num|#|id|confirmation)?\s*(?:is\s*)?[:#]?\s*#?\s*(\d{6,12})\b/i);
  if (num) o.number = num[1];
  const ds = findDates(raw);
  if (ds.length) o.date = (ds.find(d => /(order(ed)?|placed|date)\W*[a-z ]{0,12}[:#]?\s*$/i.test(raw.slice(Math.max(0, d.idx - 30), d.idx))) || ds[0]).iso;
  const lines = raw.split('\n').map(l => l.replace(/\s+$/, '').replace(/^\s+/, '')).filter(Boolean);
  o.tracking = trackingIn(lines, o.number);
  let buf = [], car = '', cat = '', last = null, label = null;
  const isDate = (s) => findDates(s).length > 0 && !s.replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?/gi, '').replace(/[\d\s/.,:-]/g, '');
  for (const s of lines) {
    const am = amounts(s);
    const was = label;
    label = null;
    if (!am.length) {
      // a money label on its own line ("Shipping", "Total:"): its amount is on the next line
      const lab = s.length < 40 && SUMS.find(([, re]) => re.test(s) && !/\d/.test(s));
      if (lab) { label = lab; buf = []; if (last) last.open = false; continue; }
      if (isDate(s) || /^(order|date|placed|invoice)\b/i.test(s)) { buf = []; if (last) last.open = false; continue; }
      if (/^(19|20)\d\d\s+[A-Z0-9]/.test(s) && s === s.toUpperCase() && s.length < 80) { car = s.replace(/\s+/g, ' '); cat = ''; buf = []; last = null; continue; }
      if (CATS.has(s.toLowerCase().replace(/\s+/g, ' '))) { cat = s.replace(/\s+/g, ' '); buf = []; last = null; continue; }
      const q = s.match(/^(?:(?:qty|quantity)\s*[:x]?\s*)?(\d{1,3})$/i);
      if (last?.open && q) { last.qty = +q[1]; last.qtySet = true; continue; }
      if (isHead(s) || NOISE.test(s) || s.length > 160) { buf = []; if (last) last.open = false; continue; }
      if (last?.open && !q) last.open = false;
      buf.push(s);
      if (buf.length > 4) buf.shift();
      continue;
    }
    const sum = SUMS.find(([, re]) => re.test(s.replace(/^[^a-z]*/i, ''))) || (was && !s.slice(0, amounts(s)[0].i).trim() ? was : null);
    if (sum) { if (sum[0]) o[sum[0]] = cash(am.at(-1).v); buf = []; last = null; continue; }
    if (last && /^\W*(refundable\s+)?core\b|\bcore (charge|deposit)\b/i.test(s)) { last.core = cash(am.at(-1).v); buf = []; continue; }   // a core charge: kept on the part above
    let before = s.slice(0, am[0].i).trim();
    if (isHead(before.replace(/[:$]/g, ' '))) before = '';
    if (!before && last?.open && !buf.length) {   // the line total of the item above (one value per line)
      const v = am[0].v, p = money(last.price), r = p > 0 ? v / p : 0;
      if (!last.qtySet && Math.round(r) >= 1 && Math.abs(r - Math.round(r)) < 0.01) last.qty = Math.round(r);
      last.open = false;
      continue;
    }
    let qty = 0;
    if (!before) {   // the description is in the lines above
      if (buf.length && /^\d{1,3}$/.test(buf.at(-1))) qty = +buf.pop();
      before = buf.join('\t');
    }
    buf = [];
    if (!before || !/[a-z]{2}/i.test(before)) { o.unread.push(s); last = null; continue; }
    const tail = s.slice(am[0].end).replace(AMT, ' ');
    const qm = before.match(/\b(?:qty|quantity)\s*[:x]?\s*(\d{1,3})\b/i);
    const qt = !qm && tail.match(/(?:^|\s)(\d{1,3})(?=\s|$)/);
    const qb = !qm && !qt && before.match(/(?:\t| {2,})(\d{1,3})$/);
    if (qm || qt || qb) qty = +(qm || qt || qb)[1];
    if (qm) before = before.replace(qm[0], ' ');
    if (qb) before = before.slice(0, qb.index);
    const unit = am[0].v, tot = am.length > 1 ? am.at(-1).v : null;
    if (!qty && tot && unit > 0) { const r = tot / unit; if (Math.round(r) >= 1 && Math.round(r) < 100 && Math.abs(r - Math.round(r)) < 0.01) qty = Math.round(r); }
    const d = splitDesc(before);
    if (!d.name && !d.pn) { o.unread.push(s); last = null; continue; }
    last = { brand: d.brand, pn: d.pn, name: d.name, qty: qty || 1, price: cash(unit), car, cat, ...(d.alt ? { alt: d.alt } : {}), open: am.length === 1, qtySet: !!qty };
    o.items.push(last);
  }
  o.items = o.items.map(({ open, qtySet, ...x }) => x);
  return o;
}

// ---------------------------------------------------------------- files: saved email, saved page, PDF, screenshot
/** the readable text of an HTML page or email: table cells separated by tabs, rows / blocks by new lines */
export function htmlText(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script, style, head, noscript, template').forEach(n => n.remove());
  let out = '';
  const BLOCK = /^(P|DIV|TR|LI|H[1-6]|TABLE|TBODY|THEAD|SECTION|ARTICLE|HEADER|FOOTER|UL|OL|DL|DT|DD|HR|BLOCKQUOTE|PRE|ADDRESS|CENTER)$/;
  const walk = (n) => {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    if (n.tagName === 'BR') { out += '\n'; return; }
    if (BLOCK.test(n.tagName)) out += '\n';
    for (const c of n.childNodes) walk(c);
    if (n.tagName === 'TD' || n.tagName === 'TH') out += '\t';
    else if (BLOCK.test(n.tagName)) out += '\n';
  };
  if (doc.body) walk(doc.body);
  return out.split('\n').map(l => l.replace(/ *\t */g, '\t').replace(/\t+/g, '\t').replace(/^[\t ]+|[\t ]+$/g, '')).filter(Boolean).join('\n');
}
const decodeBody = (body, enc, charset) => {
  let bytes;
  if (enc === 'base64') { try { bytes = Uint8Array.from(atob(body.replace(/\s+/g, '')), c => c.charCodeAt(0)); } catch { return body; } }
  else if (enc === 'quoted-printable') {
    const s = body.replace(/=\r?\n/g, '');
    const a = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { a.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; } else a.push(s.charCodeAt(i) & 255);
    }
    bytes = Uint8Array.from(a);
  } else return body;
  try { return new TextDecoder(charset || 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
};
/** a saved email (.eml): the text of its HTML part and of its plain-text part (whichever reads better wins) */
export function emlTexts(src) {
  src = String(src || '');
  const parts = [];
  const bounds = [...src.matchAll(/boundary="?([^";\r\n]+)"?/gi)].map(m => m[1]);
  let chunks = [src];
  for (const b of bounds) chunks = chunks.flatMap(c => c.split('--' + b));
  for (const c of chunks) {
    const i = c.search(/\r?\n\r?\n/);
    if (i < 0) continue;
    const head = c.slice(0, i), body = c.slice(i).replace(/^\s+/, '');
    const type = (head.match(/content-type:\s*([^;\s]+)/i) || [])[1]?.toLowerCase();
    if (type !== 'text/plain' && type !== 'text/html') continue;
    const enc = (head.match(/content-transfer-encoding:\s*(\S+)/i) || [])[1]?.toLowerCase();
    const cs = (head.match(/charset="?([^";\s]+)/i) || [])[1];
    const t = decodeBody(body, enc, cs);
    parts.push(type === 'text/html' ? htmlText(t) : t);
  }
  return parts.length ? parts : [src];
}
/** the text(s) in a dropped file; several = different readings of the same thing (parseBest picks one) */
export async function fileTexts(f, report = () => {}) {
  const name = (f.name || '').toLowerCase(), type = f.type || '';
  if (/\.(eml|mht|mhtml)$/.test(name) || type === 'message/rfc822') return emlTexts(await f.text());
  if (/\.html?$/.test(name) || type === 'text/html') return [htmlText(await f.text())];
  if (/\.(txt|text)$/.test(name) || type.startsWith('text/')) return [await f.text()];
  const r = await readDocument(f, report);   // PDF (its text, or OCR), photo or screenshot (OCR)
  return [r.pages.join('\n')];
}
/** the reading with the most lines found (ties: the one with a total) */
export function parseBest(texts) {
  let best = null;
  for (const t of texts.filter(Boolean)) {
    const o = parseOrder(t);
    const score = o.items.length * 10 + (o.total ? 2 : 0) + (o.number ? 1 : 0);
    if (!best || score > best.score) best = { o, text: t, score };
  }
  return best || { o: parseOrder(''), text: '', score: 0 };
}

// ---------------------------------------------------------------- orders ↔ the shopping list
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const lineShop = (l) => (l?.shop ? ws.shopping.find(s => s.id === l.shop) || null : null);
export const orderTotal = (o) => money(o.total) || (o.items || []).reduce((a, l) => a + money(l.price) * (+l.qty || 1), 0) + money(o.shipping) + money(o.tax);
/** a shopping item with the line's part number that no order line claims yet */
function matchShop(l) {
  const pn = norm(l.pn);
  if (pn.length < 3) return null;
  const taken = new Set(ws.orders.flatMap(o => (o.items || []).map(x => x.shop)).filter(Boolean));
  return ws.shopping.find(s => norm(s.pn) === pn && !taken.has(s.id)) || null;
}
/** put a line on the shopping list (or mark the matching item there ordered / in hand); returns the item's id */
function putOnList(o, l, project) {
  const want = SHOP_ST[o.status || 'ordered'];
  if (!want) return null;
  const bought = o.date || localDay();
  const m = matchShop(l);
  if (m) {
    ws.updateShop(m.id, { status: m.status === 'have' ? 'have' : want, ...(m.price ? {} : { price: l.price || '' }), ...(m.status === 'need' ? { bought } : {}),
      ...(m.source ? {} : { source: 'RockAuto' }) });
    return m.id;
  }
  const name = [l.brand, l.name].filter(Boolean).join(' ') || l.pn || 'RockAuto part';
  const part = l.name ? suggestParts({ type: l.name, text: [l.cat, l.name].join(' ') }, 1)[0] || null : null;
  const s = ws.addShop({ name, kind: /tool/i.test(l.cat || '') ? 'tool' : 'part', pn: l.pn || '', price: l.price || '', qty: +l.qty || 1, status: want, bought,
    url: l.pn ? raSearch(l.pn) : '', source: 'RockAuto', notes: `RockAuto order #${o.number || '?'}`, part, ...(project ? { project } : {}) });
  return s.id;
}
/** the order's state changed: its items on the list follow (ordered → in hand when delivered; never back to "to buy") */
function followStatus(o) {
  const want = SHOP_ST[o.status];
  if (!want) return 0;
  let n = 0;
  for (const l of o.items || []) {
    const s = lineShop(l);
    if (!s || s.status === want || s.status === 'have') continue;
    ws.updateShop(s.id, { status: want, ...(s.status === 'need' ? { bought: o.date || localDay() } : {}) });
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- the page (the shopping list's RockAuto orders view)
const openSet = () => new Set(JSON.parse(localStorage.getItem('garage:ordOpen') || '[]'));
const setOpen = (id, on) => { const s = openSet(); if (on) s.add(id); else s.delete(id); localStorage.setItem('garage:ordOpen', JSON.stringify([...s].slice(-50))); };
const hay = (o) => [o.number, o.notes, ...(o.items || []).flatMap(l => [l.brand, l.pn, l.name, l.alt])].join(' ').toLowerCase();
const sortedOrders = () => [...ws.orders].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
export const onTheWay = (o) => o.status === 'ordered' || o.status === 'shipped';

/** draws the orders view into el; head = the page title + view switch from renderShopping; redraw() draws the whole tab again */
export function renderOrders(el, t, head, redraw) {
  const ro = !canEdit();
  const all = sortedOrders();
  const f = t.ordF || 'all', q = (t.ordQ || '').toLowerCase().trim();
  const list = all.filter(o => (f === 'all' || (f === 'way' ? onTheWay(o) : o.status === f)) && (!q || hay(o).includes(q)));
  const paid = all.filter(o => !['cancelled', 'returned'].includes(o.status)).reduce((a, o) => a + orderTotal(o), 0);
  const loose = all.filter(o => SHOP_ST[o.status]).reduce((a, o) => a + (o.items || []).filter(l => !lineShop(l)).length, 0);
  el.innerHTML = `<div class="shop ord">${head}
    <div class="shop-summary">
      <div class="stat"><b>${all.length}</b><span>${all.length === 1 ? 'order' : 'orders'}</span></div>
      <div class="stat"><b>${all.filter(onTheWay).length}</b><span>on the way</span></div>
      <div class="stat"><b>${loose}</b><span>${loose === 1 ? 'part' : 'parts'} not on the list</span></div>
      <div class="stat total"><b>${fmtMoney(paid)}</b><span>spent at RockAuto</span></div>
    </div>
    <div class="filters">${ro ? '' : `<button class="btn sm primary" id="ord-add">${I.plus}Add an order</button>`}
      ${[['all', 'All'], ['way', 'On the way'], ['delivered', 'Delivered'], ['returned', 'Returned']].map(([k, n]) => `<button class="btn sm ${f === k ? 'primary' : ''}" data-of="${k}">${n}</button>`).join('')}
      <span class="spacer"></span><input class="field ord-q" id="ord-q" placeholder="Find a part # or name" value="${esc(t.ordQ || '')}">
      <a class="btn sm" href="https://www.rockauto.com/orderstatus/" target="_blank" rel="noopener" title="RockAuto's Order Status & Returns page">RockAuto order status ↗</a></div>
    <div id="ord-new"></div>
    <div id="ord-list"></div>
    ${all.length ? (list.length ? '' : '<div class="empty">No orders match.</div>') : `<div class="empty">No RockAuto orders yet.${ro ? '' : ' Use <b>Add an order</b> and paste the order confirmation email (or the order page from RockAuto › Order Status &amp; Returns), or drop the saved email, page or a PDF of it. Its parts can go straight onto the list as ordered.'}</div>`}
  </div>`;
  const add = $('#ord-add', el);
  if (add) add.onclick = () => { t.ordNew = true; drawNew(); };
  $$('[data-of]', el).forEach(b => b.onclick = () => { t.ordF = b.dataset.of; redraw(); });
  const qi = $('#ord-q', el);
  qi.oninput = () => { t.ordQ = qi.value; drawList(); };
  const drawNew = () => {
    const box = $('#ord-new', el);
    box.innerHTML = '';
    if (!t.ordNew || ro) return;
    box.append(importPanel(t, redraw));
  };
  const drawList = () => {
    const box = $('#ord-list', el);
    const qq = (t.ordQ || '').toLowerCase().trim();
    box.innerHTML = '';
    for (const o of all.filter(o => (f === 'all' || (f === 'way' ? onTheWay(o) : o.status === f)) && (!qq || hay(o).includes(qq)))) box.append(orderCard(o, t, redraw, qq));
  };
  drawNew();
  drawList();
}

/** Add an order: paste or drop, then the form to check what was read */
function importPanel(t, redraw) {
  const p = h(`<div class="ord-card ord-imp">
    <div class="ord-h">${I.box}<b>Add a RockAuto order</b><span class="spacer"></span><button class="hbtn" data-a="x" title="Close">✕</button></div>
    <div class="ord-b">
      <div class="small">Open the order confirmation email from RockAuto (or the order on rockauto.com › Order Status &amp; Returns), press <b>Ctrl+A</b> then <b>Ctrl+C</b>, and paste it here.
        Or drop the saved email (.eml: in Gmail, ⋮ › Download message), the saved page (.html), a PDF of it, or a screenshot.</div>
      <div class="ord-drop"><textarea class="field" id="ord-txt" rows="7" placeholder="Paste the order here…"></textarea>
        <div class="ord-drophint">${I.doc}Drop the file here</div></div>
      <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn primary sm" data-a="read">Read it</button>
        <label class="btn sm">${I.doc}Choose a file…<input type="file" id="ord-file" accept=".eml,.mht,.mhtml,.html,.htm,.txt,.pdf,image/*,message/rfc822" multiple hidden></label>
        <button class="btn sm" data-a="blank">Type it in instead</button><span class="small" id="ord-st"></span></div>
      <div id="ord-form"></div>
    </div></div>`);
  const ta = $('#ord-txt', p), st = (m) => { $('#ord-st', p).textContent = m; };
  let alt = [];   // other readings of what's in the box (the plain text of a pasted web page, an email's other part)
  $('[data-a=x]', p).onclick = () => { t.ordNew = false; redraw(); };
  ta.addEventListener('paste', (e) => {
    const html = e.clipboardData?.getData('text/html'), plain = e.clipboardData?.getData('text/plain') || '';
    if (!html) { alt = []; return; }
    e.preventDefault();   // a copied web page or email keeps its table cells this way
    ta.value = htmlText(html);
    alt = [plain];
    read();
  });
  ta.addEventListener('input', () => { alt = []; });
  const read = (texts) => {
    const best = parseBest(texts || [ta.value, ...alt]);
    if (texts) ta.value = best.text;
    if (!best.text.trim()) return st('Paste the order first.');
    const o = best.o;
    st(o.items.length ? `Read ${o.items.length} part${o.items.length === 1 ? '' : 's'}${o.number ? ` on order #${o.number}` : ''}. Check them below, then Save.`
      : 'Couldn\'t find any parts in that. Fill them in below, or paste the order again another way (the email instead of the page, or the other way round).');
    form(o, best.text);
  };
  const form = (o, text) => {
    const ex = o.number && ws.orders.find(x => x.number === o.number);
    const box = $('#ord-form', p);
    box.innerHTML = '';
    box.append(orderForm(ex ? { ...ex, ...withLinks(ex, o), text: text.slice(0, 20000) } : { ...o, status: 'ordered', text: text.slice(0, 20000) }, {
      isNew: !ex, read: true, note: ex ? `Order #${o.number} is already here: saving updates it.` : '', unread: o.unread,
      done: (saved) => { t.ordNew = false; if (saved) setOpen(saved.id, true); redraw(); }, cancel: () => { box.innerHTML = ''; } }));
  };
  $('[data-a=read]', p).onclick = () => read();
  $('[data-a=blank]', p).onclick = () => { st(''); form({ number: '', date: localDay(), items: [{ brand: '', pn: '', name: '', qty: 1, price: '' }], tracking: [] }, ''); };
  const files = async (fs) => {
    const texts = [];
    for (const f of fs) {
      st(`Reading ${f.name}…`);
      try { texts.push((await fileTexts(f, st)).join('\n\f\n')); }   // several readings of one file are tried one by one below
      catch (e) { return st(`Couldn't read ${f.name}: ${e.message || e}`); }
    }
    // one file: try each of its readings; several files: one order made of all of them
    const one = fs.length === 1 ? texts[0].split('\n\f\n') : [texts.join('\n')];
    read(one);
  };
  $('#ord-file', p).onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) files(fs); };
  const drop = $('.ord-drop', p);
  drop.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); drop.classList.remove('over'); files([...e.dataTransfer.files]); };
  setTimeout(() => ta.focus());
  return p;
}
/** read again over an order that's already here: lines with the same part # keep their link to the list */
function withLinks(ex, o) {
  const used = new Set();
  const items = o.items.map(l => {
    const old = (ex.items || []).find(x => !used.has(x) && x.shop && norm(x.pn) && norm(x.pn) === norm(l.pn));
    if (old) used.add(old);
    return { ...l, ...(old ? { id: old.id, shop: old.shop } : {}) };
  });
  return { ...o, items, status: ex.status, notes: ex.notes, tracking: o.tracking.length ? o.tracking : ex.tracking };
}

/** the form for a new / read / edited order. opt: { isNew, read (it came from pasted text / a file), note, unread, done(saved | null), cancel() } */
function orderForm(o, opt) {
  const lines = (o.items || []).map(l => ({ ...l }));
  const pjs = ws.projects.filter(p => p.status !== 'done').sort(pjOrder);
  const f = h(`<form class="ord-form" autocomplete="off">
    ${opt.note ? `<div class="small warn" style="margin-bottom:6px">${esc(opt.note)}</div>` : ''}
    <div class="ord-fields">
      <label>Order #<input class="field" name="number" value="${esc(o.number || '')}" placeholder="123456789"></label>
      <label>Date<input class="field" type="date" name="date" value="${esc(o.date || '')}"></label>
      <label>Status<select class="field" name="status">${Object.entries(ORDER_ST).map(([k, v]) => `<option value="${k}" ${(o.status || 'ordered') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Shipping<input class="field" name="shipping" value="${esc(o.shipping || '')}" placeholder="$"></label>
      <label>Tax<input class="field" name="tax" value="${esc(o.tax || '')}" placeholder="$"></label>
      <label>Total<input class="field" name="total" value="${esc(o.total || '')}" placeholder="$"></label>
    </div>
    <div class="tbl-wrap"><table class="stable ord-table ord-edit"><thead><tr><th>Brand</th><th>Part #</th><th>Description</th><th>Qty</th><th>Price each</th><th></th></tr></thead><tbody></tbody></table></div>
    <div class="row" style="gap:6px;margin:4px 0 8px"><button type="button" class="btn sm" data-a="line">${I.plus}Add a line</button><span class="small faint" id="of-sum"></span></div>
    ${opt.unread?.length ? `<details class="small ord-unread"><summary>${opt.unread.length} line${opt.unread.length === 1 ? '' : 's'} with a price weren't understood</summary>${opt.unread.slice(0, 20).map(x => `<div class="mono">${esc(x)}</div>`).join('')}</details>` : ''}
    <div class="ord-fields two">
      <label>Tracking numbers <span class="faint">(one per line, carrier first)</span><textarea class="field" name="tracking" rows="2" placeholder="UPS 1Z999AA10123456784">${esc((o.tracking || []).map(x => `${x.carrier} ${x.number}`.trim()).join('\n'))}</textarea></label>
      <label>Notes<textarea class="field" name="notes" rows="2" placeholder="e.g. Returned the wrong pads, refund pending">${esc(o.notes || '')}</textarea></label>
    </div>
    <div class="row ord-tolist" style="gap:8px;flex-wrap:wrap;margin-top:6px">
      <label class="row small" style="gap:5px"><input type="checkbox" name="tolist" ${opt.isNew || opt.read ? 'checked' : ''}> Put the parts on the shopping list</label>
      <select class="field" name="project" style="width:auto"><option value="">No project</option>${pjs.map(p => `<option value="${esc(p.id)}">${esc(p.title || '(untitled)')}</option>`).join('')}</select>
      <span class="small faint">Parts already on the list (same part #) are marked ordered instead of added again.</span></div>
    <div class="row" style="gap:6px;margin-top:10px"><button class="btn primary sm">Save order</button><button type="button" class="btn sm" data-a="cancel">Cancel</button></div>
  </form>`);
  const tb = $('tbody', f);
  const sum = () => {
    const n = lines.reduce((a, l) => a + money(l.price) * (+l.qty || 1), 0);
    const tot = money(f.total.value), extra = money(f.shipping.value) + money(f.tax.value);
    $('#of-sum', f).textContent = `${lines.length} line${lines.length === 1 ? '' : 's'} · parts ${fmtMoney(n)}${tot ? ` · with shipping and tax ${fmtMoney(n + extra)} (order total ${fmtMoney(tot)}${Math.abs(n + extra - tot) > 0.02 ? ': check the lines' : ''})` : ''}`;
  };
  const draw = () => {
    tb.innerHTML = '';
    lines.forEach((l, i) => {
      const tr = h(`<tr>
        <td data-l="Brand"><input data-k="brand" value="${esc(l.brand || '')}" style="width:100px"></td>
        <td data-l="Part #"><input data-k="pn" class="mono" value="${esc(l.pn || '')}" style="width:110px"></td>
        <td class="name" data-l="Description"><input data-k="name" value="${esc(l.name || '')}">${l.car || l.cat ? `<div class="small faint">${esc([l.car, l.cat].filter(Boolean).join(' · '))}</div>` : ''}${lineShop(l) ? `<div class="small">${I.shopping} on the list: ${esc(lineShop(l).name)}</div>` : ''}</td>
        <td data-l="Qty"><input data-k="qty" type="number" min="1" value="${esc(l.qty || 1)}" style="width:50px"></td>
        <td data-l="Price each"><input data-k="price" value="${esc(l.price || '')}" style="width:76px"></td>
        <td><button type="button" class="hbtn" data-x title="Take this line out">✕</button></td></tr>`);
      $$('[data-k]', tr).forEach(inp => inp.oninput = () => { l[inp.dataset.k] = inp.dataset.k === 'qty' ? +inp.value || 1 : inp.value; sum(); });
      $('[data-x]', tr).onclick = () => { lines.splice(i, 1); draw(); };
      tb.append(tr);
    });
    sum();
  };
  $('[data-a=line]', f).onclick = () => { lines.push({ brand: '', pn: '', name: '', qty: 1, price: '' }); draw(); $$('[data-k=brand]', tb).at(-1)?.focus(); };
  $('[data-a=cancel]', f).onclick = () => (opt.cancel ? opt.cancel() : opt.done(null));
  ['shipping', 'tax', 'total'].forEach(k => f[k].oninput = sum);
  f.onsubmit = (e) => {
    e.preventDefault();
    const tracking = f.tracking.value.split('\n').map(x => x.trim()).filter(Boolean).map(x => {
      const m = x.match(/^(ups|usps|fedex|dhl)\b[\s:#-]*(.+)$/i);
      const n = (m ? m[2] : x).replace(/\s/g, '');
      return { carrier: m ? { ups: 'UPS', usps: 'USPS', fedex: 'FedEx', dhl: 'DHL' }[m[1].toLowerCase()] : /^1Z/i.test(n) ? 'UPS' : n.length >= 20 ? 'USPS' : /^\d{12}(\d{3})?$/.test(n) ? 'FedEx' : '', number: n };
    });
    const fix = (v) => { const s = String(v || '').trim(); return s && !s.startsWith('$') && /^\d/.test(s) ? '$' + s : s; };
    const vals = { number: f.number.value.trim().replace(/^#/, ''), date: f.date.value, status: f.status.value, shipping: fix(f.shipping.value), tax: fix(f.tax.value),
      total: fix(f.total.value), subtotal: o.subtotal || '', tracking, notes: f.notes.value.trim(), store: 'RockAuto',
      items: lines.filter(l => (l.name || l.pn || l.brand || '').trim()).map(l => ({ id: l.id || Math.random().toString(36).slice(2, 10), brand: (l.brand || '').trim(), pn: (l.pn || '').trim(),
        name: (l.name || '').trim(), qty: +l.qty || 1, price: fix(l.price), ...(l.car ? { car: l.car } : {}), ...(l.cat ? { cat: l.cat } : {}), ...(l.core ? { core: l.core } : {}),
        ...(l.alt ? { alt: l.alt } : {}), ...(l.shop ? { shop: l.shop } : {}) })) };
    vals.title = `RockAuto order #${vals.number || '?'}`;
    const ex = o.id ? ws.order(o.id) : null;
    let saved;
    if (ex) { ws.updateOrder(ex.id, { ...vals, ...(o.text ? { text: o.text } : {}) }); saved = ws.order(ex.id); }
    else saved = ws.addOrder({ ...vals, text: o.text || '' });
    let added = 0;
    if (f.tolist.checked && SHOP_ST[saved.status]) {
      for (const l of saved.items) if (!lineShop(l)) { l.shop = putOnList(saved, l, f.project.value || null); added += !!l.shop; }
      ws.updateOrder(saved.id, { items: saved.items });
    }
    if (ex) followStatus(saved);
    toast(`${ex ? 'Saved' : 'Added'} order #${saved.number || '?'}${added ? `; ${added} part${added === 1 ? '' : 's'} on the shopping list as “${SHOP_NAME[SHOP_ST[saved.status]]}”` : ''}`);
    opt.done(saved);
  };
  draw();
  return f;
}

function orderCard(o, t, redraw, q) {
  const ro = !canEdit(), editing = t.ordEdit === o.id;
  const open = editing || openSet().has(o.id) || (!!q && (o.items || []).some(l => [l.brand, l.pn, l.name].join(' ').toLowerCase().includes(q)));
  const items = o.items || [], loose = SHOP_ST[o.status] ? items.filter(l => !lineShop(l)) : [];
  const n = items.reduce((a, l) => a + (+l.qty || 1), 0);
  const c = h(`<div class="ord-card st-${esc(o.status || 'ordered')}">
    <div class="ord-h"><span class="tw">${open ? '▼' : '▶'}</span>${I.box}<b>RockAuto #${esc(o.number || '?')}</b><span class="small">${esc(o.date ? fmtDate(o.date) : '')}</span>
      ${ro ? `<span class="badge">${esc(ORDER_ST[o.status] || o.status)}</span>` : `<select class="field ord-st" data-a="st" title="Where the order is">${Object.entries(ORDER_ST).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`}
      <span class="small">${n} part${n === 1 ? '' : 's'} · ${fmtMoney(orderTotal(o))}</span>
      ${(o.tracking || []).map(x => trackUrl(x) ? `<a class="small ord-trk" href="${esc(trackUrl(x))}" target="_blank" rel="noopener" title="Track it">${esc(x.carrier)} ${esc(x.number.slice(-6))} ↗</a>` : `<span class="small mono">${esc(x.number)}</span>`).join('')}
      <span class="spacer"></span>
      ${!ro && loose.length ? `<button class="btn sm" data-a="all" title="Put the parts that aren't on the shopping list yet on it">${I.shopping}Put ${loose.length} on the list</button>` : ''}
      ${ro ? '' : `<button class="hbtn" data-a="edit" title="Edit the order">${I.pencil}</button><button class="hbtn" data-a="del" title="Delete the order (the parts on the list stay)">✕</button>`}
    </div>
    <div class="ord-b"></div></div>`);
  const body = $('.ord-b', c);
  if (!open) body.remove();
  else if (editing) body.append(orderForm(o, { isNew: false, done: () => { t.ordEdit = null; redraw(); } }));
  else {
    const shared = carPeople().length > 0;
    body.innerHTML = `<div class="tbl-wrap"><table class="stable ord-table"><thead><tr><th>Part #</th><th>Brand</th><th>Description</th><th>Qty</th><th>Price</th><th>On your list</th></tr></thead><tbody>
      ${items.map((l, i) => { const s = lineShop(l), m = !s && SHOP_ST[o.status] && matchShop(l);
        return `<tr class="${s ? esc(s.status) : ''}"><td data-l="Part #" class="mono">${l.pn ? `<a href="${esc(raSearch(l.pn))}" target="_blank" rel="noopener" title="Find it on RockAuto">${esc(l.pn)}</a>` : '<span class="faint">–</span>'}</td>
          <td data-l="Brand">${esc(l.brand || '')}</td>
          <td class="name" data-l="Description"><div>${esc(l.name || '')}</div>${l.car || l.cat ? `<div class="small faint">${esc([l.car, l.cat].filter(Boolean).join(' · '))}</div>` : ''}${l.core ? `<div class="small faint">core ${esc(l.core)}</div>` : ''}</td>
          <td data-l="Qty">${esc(l.qty || 1)}</td><td data-l="Price">${esc(l.price || '')}</td>
          <td data-l="On your list">${s ? `<a href="#" data-go="${esc(s.id)}"><span class="shp-dot status-${esc(s.status)}"></span>${esc(SHOP_NAME[s.status] || s.status)}</a>${s.project && ws.project(s.project) ? ` <span class="small faint">· ${esc(ws.project(s.project).title)}</span>` : ''}${ro ? '' : ` <button class="hbtn" data-un="${i}" title="Unlink it from the list (the item stays on the list)">✕</button>`}`
            : ro || !SHOP_ST[o.status] ? '<span class="faint">–</span>'
            : m ? `<button class="btn sm" data-link="${i}" title="It's on the list already: mark that one “${esc(SHOP_NAME[SHOP_ST[o.status]])}”">Link “${esc((m.name || '').slice(0, 28))}”</button>`
            : `<button class="btn sm" data-put="${i}">${I.plus}Put on the list</button>`}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="small ord-foot">${[['Subtotal', o.subtotal], ['Shipping', o.shipping], ['Tax', o.tax], ['Total', o.total]].filter(([, v]) => v).map(([k, v]) => `${k} <b>${esc(v)}</b>`).join(' · ') || 'No totals'}${o.by && shared ? ` · added by ${esc(youOr(o.by))}` : ''}</div>
      ${o.notes ? `<div class="small ord-notes">${esc(o.notes)}</div>` : ''}`;
  }
  $('.ord-h', c).onclick = (e) => { if (e.target.closest('button, select, a')) return; setOpen(o.id, !open); if (editing) t.ordEdit = null; redraw(); };
  const st = $('[data-a=st]', c);
  if (st) st.onchange = () => {
    ws.updateOrder(o.id, { status: st.value });
    const moved = followStatus(ws.order(o.id));
    if (moved) toast(`${moved} part${moved === 1 ? '' : 's'} on the shopping list marked “${SHOP_NAME[SHOP_ST[st.value]]}”`);
    else if (!SHOP_ST[st.value] && items.some(lineShop)) toast('The parts on the shopping list were left as they are');
    redraw();
  };
  const all = $('[data-a=all]', c);
  if (all) all.onclick = () => {
    const x = ws.order(o.id);
    let k = 0;
    for (const l of x.items || []) if (!lineShop(l)) { l.shop = putOnList(x, l, null); k += !!l.shop; }
    ws.updateOrder(x.id, { items: x.items });
    toast(`${k} part${k === 1 ? '' : 's'} on the shopping list`);
    redraw();
  };
  const ed = $('[data-a=edit]', c);
  if (ed) ed.onclick = () => { t.ordEdit = editing ? null : o.id; redraw(); };
  const del = $('[data-a=del]', c);
  if (del) del.onclick = () => { ws.deleteOrder(o.id); redraw(); trashed(o.id, `Order #${o.number || '?'}`); };
  const lineSet = (i, f) => { const x = ws.order(o.id); Object.assign(x.items[i], f); if (!f.shop) delete x.items[i].shop; ws.updateOrder(x.id, { items: x.items }); redraw(); };
  $$('[data-put]', c).forEach(b => b.onclick = () => { const x = ws.order(o.id); lineSet(+b.dataset.put, { shop: putOnList(x, x.items[+b.dataset.put], null) }); });
  $$('[data-link]', c).forEach(b => b.onclick = () => { const x = ws.order(o.id); lineSet(+b.dataset.link, { shop: putOnList(x, x.items[+b.dataset.link], null) }); });
  $$('[data-un]', c).forEach(b => b.onclick = () => lineSet(+b.dataset.un, { shop: null }));
  $$('[data-go]', c).forEach(a => a.onclick = (e) => { e.preventDefault(); t.view = 'list'; t.filter = 'all'; t.pjs = []; t.flash = a.dataset.go; redraw(); });
  return c;
}
