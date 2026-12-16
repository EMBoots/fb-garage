// orders: RockAuto orders on the shopping list (owner request 52). RockAuto has no export and no API, so an order comes in as text:
// the order confirmation email or the order page pasted in (Ctrl+A, Ctrl+C; a pasted web page keeps its table cells), or a dropped
// file: the saved email (.eml), the saved page (.html), a PDF of it or a screenshot (read like a scanned report). parseOrder() guesses
// the order number, date, lines, shipping, tax, total and tracking numbers; the person checks them in the form before saving.
// Saved orders are ws.orders. Each line can be put on the shopping list (`shop` = the shopping item's id): the shopping items carry
// the money for the spending report, so an order's own total is only shown here.
import { $, $$, I, canEdit, car, carPeople, esc, fmtMoney, h, ic, me, money, toast, ws, youOr } from '../main.js';
import { findDates, readDocument } from '../scan.js';
import { fmtDate } from './history.js';
import { localDay, pjOrder } from './projects.js';
import { suggestParts } from './shopping.js';
import { trashed } from './trash.js';
import { openTrackingSetup } from './tracking.js';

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
// a line that may carry a tracking number ("Tracking #", "Shipped via FedEx", "UPS Ground", "Package 2 of 3")
const CARRIER_LINE = /track|fedex|usps|postal|\bups\b|\bdhl\b|ontrac|carrier|shipped via|shipment|package/i;
/** tracking numbers in the text: [{ carrier, number, line (index in lines) }] */
function trackingIn(lines, number) {
  const out = [], seen = new Set();
  const add = (carrier, n, line) => { n = n.replace(/\s/g, '').toUpperCase(); if (n === number || seen.has(n)) return; seen.add(n); out.push({ carrier, number: n, line }); };
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/\b1Z[0-9A-Z]{16}\b/gi)) add('UPS', m[0], i);
    if (!CARRIER_LINE.test(line)) return;
    const near = line + ' ' + (lines[i + 1] || '');
    const who = /fedex/i.test(near) ? 'FedEx' : /usps|postal/i.test(near) ? 'USPS' : /ontrac/i.test(near) ? 'OnTrac' : /\bdhl\b/i.test(near) ? 'DHL' : /\bups\b/i.test(near) ? 'UPS' : '';
    for (const m of near.matchAll(/\b(\d{12}|\d{15}|\d{20,22}|[A-Z]{2}\d{9}US|[CD]\d{14})\b/g)) {
      const n = m[1];
      add(/^[CD]\d{14}$/.test(n) ? 'OnTrac' : who || (n.length >= 20 || /US$/.test(n) ? 'USPS' : 'FedEx'), n, m.index > line.length ? i + 1 : i);
    }
  });
  return out;
}
const tokens = (s) => new Set(s.split(/[\s,;|()[\]{}]+/).map(norm).filter(x => x.length >= 3));
/**
 * which tracking number each item ships under, from where they stand in the text: [number | ''] per item.
 * Numbers first with their parts under them (the order page), or parts first with the number under them (shipping emails). One
 * number: the parts the text names (all of them when it names none, unless `all` is false). Can't tell (every number after every
 * part) → ''.
 */
function assignPkgs(lines, items, tracks, all = true) {
  const out = items.map(() => '');
  if (!tracks.length) return out;
  const T = lines.map(tokens);
  const at = items.map(l => { const pn = norm(l.pn); return pn.length >= 3 ? T.findIndex(x => x.has(pn)) : -1; });
  const found = items.map((_, i) => i).filter(i => at[i] >= 0);
  if (tracks.length === 1) { (found.length ? found : all ? items.map((_, i) => i) : []).forEach(i => { out[i] = tracks[0].number; }); return out; }
  if (!found.length) return out;
  const tl = tracks.map(t => t.line ?? -1), first = Math.min(...found.map(i => at[i])), lastAt = Math.max(...found.map(i => at[i]));
  if (first > Math.min(...tl)) {
    for (const i of found) { let k = -1; tl.forEach((x, j) => { if (x <= at[i]) k = j; }); if (k >= 0) out[i] = tracks[k].number; }
  } else if (Math.min(...tl) <= lastAt) {
    for (const i of found) { const j = tl.findIndex(x => x >= at[i]); if (j >= 0) out[i] = tracks[j].number; }
  }
  return out;
}
const textLines = (text) => String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/, '').replace(/^\s+/, '')).filter(Boolean);
/** the tracking numbers in a pasted shipping email / order page and which of the order's items are in each */
export function packagesFrom(text, items, number = '') {
  const lines = textLines(text), tracking = trackingIn(lines, number);
  return { tracking, pkg: assignPkgs(lines, items, tracking, false) };
}
export const trackUrl = (t) => {
  const n = encodeURIComponent(t.number || '');
  return { UPS: `https://www.ups.com/track?tracknum=${n}`, FedEx: `https://www.fedex.com/fedextrack/?trknbr=${n}`,
    USPS: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`, OnTrac: `https://www.ontrac.com/tracking/?number=${n}`, DHL: `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}` }[t.carrier] || '';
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
  const lines = textLines(raw);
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
  assignPkgs(lines, o.items, o.tracking).forEach((n, i) => { if (n) o.items[i].pkg = n; });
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
/** the shopping items a line can be linked to by hand: not claimed by another order line (the line's own one stays) */
function pickable(l) {
  const taken = new Set(ws.orders.flatMap(o => (o.items || []).filter(x => x !== l && x.id !== l.id).map(x => x.shop)).filter(Boolean));
  return ws.shopping.filter(s => !taken.has(s.id) || s.id === l.shop);
}
const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'assembly', 'part', 'parts', 'new']);
const words = (x) => new Set(String(x || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)));   // pads = pad
/** how much a shopping item looks like the line: same part # wins, else shared words of the name / brand / part # */
function likeness(l, s) {
  if (norm(l.pn).length >= 3 && norm(s.pn) === norm(l.pn)) return 100;
  const a = words([l.brand, l.name, l.pn].join(' ')), b = words([s.name, s.pn, s.notes].join(' '));
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}
/** <option>s of the items a line can be linked to: best guesses first, then the list by status */
function pickOpts(l, sel = '') {
  const xs = pickable(l);
  const guess = xs.map(s => [likeness(l, s), s]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => x[1]);
  const opt = (s) => `<option value="${esc(s.id)}" ${sel === s.id ? 'selected' : ''}>${esc((s.name || '(unnamed)').slice(0, 50))}${s.pn && !norm(s.name).includes(norm(s.pn)) ? ' #' + esc(s.pn) : ''} (${esc(SHOP_NAME[s.status] || s.status)})</option>`;
  const grp = (label, list) => (list.length ? `<optgroup label="${esc(label)}">${list.map(opt).join('')}</optgroup>` : '');
  const rest = xs.filter(s => !guess.includes(s));
  return grp('Best guesses', guess) + ['need', 'ordered', 'have'].map(st => grp(SHOP_NAME[st], rest.filter(s => s.status === st))).join('');
}
/** link a line to a shopping item: that item becomes ordered / in hand like the order (never back to "to buy"); returns its id */
function linkItem(o, l, m) {
  const want = SHOP_ST[o.status || 'ordered'];
  if (want) ws.updateShop(m.id, { status: m.status === 'have' ? 'have' : want, ...(m.price ? {} : { price: l.price || '' }), ...(m.status === 'need' ? { bought: o.date || localDay() } : {}),
    ...(m.source ? {} : { source: 'RockAuto' }), ...(m.pn || !l.pn ? {} : { pn: l.pn }) });
  return m.id;
}
/** put a line on the shopping list (or mark the matching item there ordered / in hand); returns the item's id.
 *  pick: '' = match by part number, else add a new item; 'new' = always a new item; a shopping item id = that one */
function putOnList(o, l, project, pick = '') {
  const want = SHOP_ST[o.status || 'ordered'];
  const chosen = pick && pick !== 'new' ? ws.shopping.find(s => s.id === pick) : null;
  if (chosen) return linkItem(o, l, chosen);
  if (!want) return null;
  const bought = o.date || localDay();
  const m = pick === 'new' ? null : matchShop(l);
  if (m) return linkItem(o, l, m);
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

// ---------------------------------------------------------------- packages (a tracking number and the parts shipped under it)
// o.tracking = [{ carrier, number, st?: 'delivered', at?: date }]; a line's `pkg` = the number it ships under. With one tracking number
// every line is in it.
export const pkgName = (t) => `${t.carrier || 'Package'} ${t.number.length > 10 ? '…' + t.number.slice(-6) : t.number}`;
const pkgOfLine = (o, l) => { const tr = o.tracking || []; return l.pkg && tr.some(t => t.number === l.pkg) ? l.pkg : tr.length === 1 ? tr[0].number : ''; };
/** [{ t, items, done }] for each tracking number of the order */
export function packages(o) {
  return (o.tracking || []).map(t => ({ t, items: (o.items || []).filter(l => pkgOfLine(o, l) === t.number), done: o.status === 'delivered' || t.st === 'delivered' }));
}
const markAll = (tracking) => tracking.map(t => (t.st === 'delivered' ? t : { ...t, st: 'delivered', at: localDay() }));
/** a package came (or didn't after all): its parts on the list → in hand; the last one in → the order is delivered */
function setDelivered(id, number, on, day = localDay()) {
  const o = ws.order(id);
  if (!o) return 0;
  const tracking = (o.tracking || []).map(t => {
    if (t.number !== number) return t;
    const { st, at, ...rest } = t;
    return on ? { ...rest, st: 'delivered', at: day } : { ...rest, st: 'open' };   // open = "it hasn't come", even if the carrier says so
  });
  let status = o.status, moved = 0;
  if (on) {
    if (SHOP_ST[o.status]) for (const l of o.items || []) {
      const s = pkgOfLine(o, l) === number && lineShop(l);
      if (s && s.status !== 'have') { ws.updateShop(s.id, { status: 'have', ...(s.status === 'need' ? { bought: o.date || localDay() } : {}) }); moved++; }
    }
    const x = { ...o, tracking };
    if (onTheWay(o) && tracking.every(t => t.st === 'delivered') && (o.items || []).every(l => pkgOfLine(x, l))) status = 'delivered';
  } else if (o.status === 'delivered') status = 'shipped';
  ws.updateOrder(id, { tracking, status });
  if (status !== o.status) moved += followStatus(ws.order(id));
  return moved;
}
// ---------------------------------------------------------------- live status (UPS / FedEx / people's Ship24 keys, asked by the server: track.py)
const MS = { pending: 'Waiting for the carrier', info_received: 'Label made', in_transit: 'In transit', out_for_delivery: 'Out for delivery',
  failed_attempt: 'Delivery attempted', available_for_pickup: 'Ready for pickup', delivered: 'Delivered', exception: 'Problem' };
/** what the server knows: n = { number: { ms, text, where, at, eta, done, events, error, checked } } */
export const TRK = { car: null, on: false, n: {}, err: '', quotaOut: false, busy: false, hours: 2, src: {}, at: 0, tries: 0, timer: 0, going: false, redraw: null, menu: null, bound: false };
const whenText = (s) => { const d = new Date(s); return !s || isNaN(d) ? s || '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const agoText = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60e3); return isNaN(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
/** asks the server what the carriers say about this car's packages (it asks Ship24 again for stale ones); a package the carrier
 *  says came is marked delivered like the button does. Runs when a car opens, on the orders page and the Tracking menu, on focus. */
export async function checkTracking(force = false) {
  if (!car || !ws) return;
  if (!TRK.bound) { TRK.bound = true; addEventListener('focus', () => { if (TRK.on && Date.now() - TRK.at > 15 * 60e3) checkTracking(); }); }
  if (TRK.car !== car.id) { clearTimeout(TRK.timer); Object.assign(TRK, { car: car.id, n: {}, err: '', quotaOut: false, busy: false, at: 0, tries: 0, going: false }); }
  if (!ws.orders.some(o => SHOP_ST[o.status] && (o.tracking || []).length) || (TRK.going && !force)) return;
  const id = car.id;
  clearTimeout(TRK.timer);
  TRK.going = true;
  let r = null;
  try {
    const res = force ? await fetch('/api/tracking/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ car: id }) })
      : await fetch('/api/tracking?car=' + encodeURIComponent(id));
    if (res.ok) r = await res.json();
  } catch { /* offline: keep what we had */ }
  TRK.going = false;
  if (!r || !car || car.id !== id) return;
  Object.assign(TRK, { on: !!r.on, n: r.n || {}, err: r.err || '', quotaOut: !!r.quotaOut, busy: !!r.busy, hours: r.hours || 2, at: Date.now(),
    src: { ups: !!r.ups, fedex: !!r.fedex, ship24: !!r.ship24, people: r.ship24People || 0, needKey: !!r.needKey, ready: !!r.keysReady } });
  const came = applyLive();
  if (TRK.busy && TRK.tries++ < 15) TRK.timer = setTimeout(() => checkTracking(), 4000);
  else TRK.tries = 0;
  if (came.length) {
    const parts = came.reduce((a, c) => a + c.moved, 0), last = came.filter(c => c.last).map(c => '#' + (c.o.number || '?'));
    toast(`${came.length === 1 ? `${came[0].p.t.carrier || 'A'} package of order #${came[0].o.number || '?'} came` : `${came.length} packages came`}${parts ? `: ${parts} part${parts === 1 ? '' : 's'} on the shopping list marked “Have it”` : ''}${last.length ? `. Order ${last.join(', ')} is all here.` : ''}`);
  }
  if (TRK.menu) TRK.menu();
  if (TRK.redraw) TRK.redraw();
}
/** packages the carrier says came and Peeg doesn't know yet → marked delivered (not ones the person said haven't come) */
function applyLive() {
  if (!canEdit() || !TRK.on) return [];
  const came = [];
  for (const o0 of ws.orders.filter(o => SHOP_ST[o.status])) for (const p of packages(o0)) {
    const r = TRK.n[p.t.number];
    if (p.done || !r?.done || p.t.st === 'open') continue;
    const moved = setDelivered(o0.id, p.t.number, true, r.done);
    came.push({ o: o0, p, moved, last: ws.order(o0.id)?.status === 'delivered' });
  }
  return came;
}
/** the carrier's last word on a package (+ every update when `full`) */
function liveHtml(t, full = false) {
  const r = TRK.on && TRK.n[t.number];
  if (!r) return '';
  const ms = MS[r.ms] ? r.ms : 'pending';
  const bits = [r.text && !r.text.toLowerCase().startsWith(MS[ms].toLowerCase()) ? r.text : '', r.where, whenText(r.at)].filter(Boolean);
  return `<div class="trk-live ms-${ms}"><b>${esc(MS[ms])}</b>${bits.length ? ' · ' + esc(bits.join(' · ')) : ''}${r.eta && ms !== 'delivered' ? ` · expected ${esc(fmtDate(r.eta))}` : ''}${r.error ? ` <span class="faint">(${esc(r.error)})</span>` : ''}
    ${full && (r.events || []).length > 1 ? `<details class="trk-ev"><summary>All ${r.events.length} updates${SRC[r.src] ? ` from ${SRC[r.src]}` : ''}</summary><ol>${r.events.map(e => `<li><span class="mono">${esc(whenText(e.at))}</span> ${esc(e.text)}${e.where ? ` <span class="faint">· ${esc(e.where)}</span>` : ''}</li>`).join('')}</ol></details>` : ''}</div>`;
}
const SRC = { ups: 'UPS', fedex: 'FedEx', ship24: 'Ship24' };
/** where live status comes from, for the Tracking menu's footer */
const srcText = () => { const s = TRK.src || {}, a = [s.ups && 'UPS', s.fedex && 'FedEx', s.people && 'Ship24'].filter(Boolean); return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || 'the carriers'; };
const checkedText = () => { const c = Object.values(TRK.n).map(r => r.checked).filter(Boolean).sort().pop(); return c ? `checked ${agoText(c)}` : ''; };

/**
 * what was read (a whole order again, or only a shipping email / the order page for its tracking: shipOnly) laid over an order that's
 * here: lines with the same part # are updated (they keep their id, link to the list and package), new ones added, the rest kept; new
 * tracking numbers added (an Ordered order becomes Shipped); parts named in the text go in their package.
 */
function mergeRead(ex, o, text, shipOnly = false) {
  const old = ex.tracking || [];
  const items = (ex.items || []).map(l => ({ ...l, ...(!l.pkg && old.length === 1 ? { pkg: old[0].number } : {}) }));
  const same = (a, b) => (norm(a.pn).length >= 3 ? norm(a.pn) === norm(b.pn) : !norm(b.pn) && !!norm(a.name) && norm(a.name) === norm(b.name));
  const used = new Set();
  let added = 0;
  if (!shipOnly) for (const l of o.items || []) {
    const x = items.find(y => !used.has(y) && same(l, y));
    const { pkg, ...rest } = l;
    if (x) { used.add(x); for (const k of ['brand', 'name', 'price', 'car', 'cat', 'core', 'alt']) if (l[k]) x[k] = l[k]; if (l.qty) x.qty = l.qty; }
    else { items.push(rest); added++; }
  }
  const tracking = old.map(t => ({ ...t }));
  let newT = 0;
  for (const t of o.tracking || []) if (!tracking.some(x => x.number === t.number)) { tracking.push({ carrier: t.carrier, number: t.number }); newT++; }
  let placed = 0;
  const pk = assignPkgs(textLines(text), items, o.tracking || [], false);
  const fill = (o.tracking || []).length === 1 && !pk.some(Boolean);   // one number and no parts named: the parts not in a package yet
  items.forEach((l, i) => {
    const n = pk[i] || (fill && !l.pkg ? o.tracking[0].number : '');
    if (n && l.pkg !== n) { l.pkg = n; placed++; }
  });
  const order = { ...ex, items, tracking, status: ex.status === 'ordered' && newT ? 'shipped' : ex.status };
  if (!shipOnly) Object.assign(order, { date: ex.date || o.date, shipping: o.shipping || ex.shipping, tax: o.tax || ex.tax, total: o.total || ex.total, subtotal: o.subtotal || ex.subtotal });
  return { order, newT, placed, added, kept: shipOnly ? 0 : (ex.items || []).length - used.size };
}
/** the best reading of pasted shipping info for an order (the one that finds the most numbers, then the most parts in them) */
function readShipping(o, texts) {
  let best = null;
  for (const text of texts.filter(x => x && x.trim())) {
    const r = packagesFrom(text, o.items || [], o.number);
    const m = mergeRead(o, { tracking: r.tracking, items: [] }, text, true);
    if (!best || m.newT > best.newT || (m.newT === best.newT && m.placed > best.placed)) best = m;
  }
  return best;
}
/** a pasted web page / email keeps its table cells: paste handler for a textarea; returns () => the other readings of what's in it */
function htmlPaste(ta, after) {
  let alt = [];
  ta.addEventListener('paste', (e) => {
    const html = e.clipboardData?.getData('text/html'), plain = e.clipboardData?.getData('text/plain') || '';
    if (!html) { alt = []; return; }
    e.preventDefault();
    ta.value = htmlText(html);
    alt = [plain];
    after();
  });
  ta.addEventListener('input', () => { alt = []; });
  return () => alt;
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
      <button class="btn sm" id="ord-trk" title="Tracking numbers of your orders and what's in each package">${I.truck}Tracking${waiting() ? ` <span class="badge">${waiting()}</span>` : ''}</button>
      <a class="btn sm" href="https://www.rockauto.com/orderstatus/" target="_blank" rel="noopener" title="RockAuto's Order Status & Returns page">RockAuto order status ↗</a></div>
    <div id="ord-new"></div>
    <div id="ord-list"></div>
    ${all.length ? (list.length ? '' : '<div class="empty">No orders match.</div>') : `<div class="empty">No RockAuto orders yet.${ro ? '' : ' Use <b>Add an order</b> and paste the order confirmation email (or the order page from RockAuto › Order Status &amp; Returns), or drop the saved email, page or a PDF of it. Its parts can go straight onto the list as ordered.'}</div>`}
  </div>`;
  const add = $('#ord-add', el);
  if (add) add.onclick = () => { t.ordNew = true; drawNew(); };
  $$('[data-of]', el).forEach(b => b.onclick = () => { t.ordF = b.dataset.of; redraw(); });
  $('#ord-trk', el).onclick = (e) => { const x = document.querySelector('.trk-pop'); if (x) x.remove(); else trackMenu(e.currentTarget, t, redraw); };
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
    if (t.ordFocus) {   // the Tracking menu / Add an order sent us to this order
      const c = box.querySelector(`[data-oid="${CSS.escape(t.ordFocus)}"]`);
      t.ordFocus = null;
      if (c) { c.scrollIntoView({ block: 'nearest' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1600); c.querySelector('.ord-paste textarea')?.focus(); }
    }
  };
  drawNew();
  drawList();
  TRK.redraw = () => { if (el.isConnected) redraw(); else TRK.redraw = null; };
  if (TRK.car !== car.id || Date.now() - TRK.at > 10 * 60e3) checkTracking();
}

// ---------------------------------------------------------------- the Tracking menu: every package of the car's orders
const copyNum = (n) => navigator.clipboard?.writeText(n).then(() => toast(`Copied ${n}`), () => toast(n));
const daysSince = (d) => (Date.now() - new Date(d + 'T12:00:00').getTime()) / 864e5;
/** packages still on the way (orders that aren't returned / cancelled) */
const waiting = () => ws.orders.filter(o => SHOP_ST[o.status]).reduce((a, o) => a + packages(o).filter(p => !p.done).length, 0);
function trackMenu(btn, t, redraw) {
  const pop = h('<div class="trk-pop" role="dialog" aria-label="Tracking"></div>');
  document.body.append(pop);
  const r = btn.getBoundingClientRect(), w = Math.min(480, innerWidth - 16);
  Object.assign(pop.style, { width: w + 'px', left: Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px', top: Math.max(8, r.bottom + 4) + 'px', maxHeight: Math.max(200, innerHeight - Math.max(8, r.bottom + 4) - 8) + 'px' });
  const ro = !canEdit();
  const close = () => { TRK.menu = null; pop.remove(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); };
  const out = (e) => { if (!pop.contains(e.target) && !e.target.closest('#ord-trk')) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('mousedown', out, true);
  document.addEventListener('keydown', key, true);
  const goOrder = (id, paste) => { close(); t.ordF = 'all'; t.ordQ = ''; t.ordFocus = id; if (paste) t.ordPaste = id; setOpen(id, true); redraw(); };
  const row = (o, p) => {
    const url = trackUrl(p.t), names = p.items.map(l => l.name || l.pn || 'part');
    return `<div class="trk-row${p.done ? ' done' : ''}">
      <div class="trk-main">${I.truck}<div><b>${esc(p.t.carrier || 'Package')}</b> <span class="mono">${esc(p.t.number)}</span>
        <div class="small faint"><a href="#" data-goord="${esc(o.id)}">Order #${esc(o.number || '?')}</a> · ${p.items.length ? `${p.items.length} part${p.items.length === 1 ? '' : 's'}: ${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` +${names.length - 4}` : ''}` : 'no parts set'}${p.done && p.t.at ? ` · came ${esc(fmtDate(p.t.at))}` : ''}</div>${p.done ? '' : liveHtml(p.t)}</div></div>
      <div class="trk-act">${url ? `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener" title="Open it on the carrier's site">Track ↗</a>` : ''}
        <button class="hbtn" data-copy="${esc(p.t.number)}" title="Copy the tracking number">${I.copy}</button>
        ${ro ? '' : `<button class="btn sm ord-dlv${p.done ? ' on' : ''}" data-dlv="${esc(p.t.number)}" data-o="${esc(o.id)}" title="${p.done ? "Click if it hasn't come after all" : 'It came: its parts on the list become “Have it”'}">${p.done ? 'Delivered' : 'Mark delivered'}</button>`}</div></div>`;
  };
  const draw = () => {
    const live = sortedOrders().filter(o => SHOP_ST[o.status]);
    const way = [], lately = [], none = [];
    for (const o of live) {
      const pk = packages(o);
      if (!pk.length && onTheWay(o)) none.push(o);
      for (const p of pk) (p.done ? (p.t.at && daysSince(p.t.at) <= 14 ? lately : null) : way)?.push([o, p]);
    }
    pop.innerHTML = `<div class="trk-hd">${I.truck}<b>Tracking</b><span class="faint">${way.length ? `${way.length} package${way.length === 1 ? '' : 's'} on the way` : 'Nothing on the way'}</span><span class="spacer"></span>
      ${TRK.on && way.length ? `<span class="small faint">${TRK.busy ? 'Checking…' : esc(checkedText())}</span><button class="hbtn" data-a="rf" title="Ask the carriers again now" ${TRK.busy ? 'disabled' : ''}>${I.repeat}</button>` : ''}<button class="hbtn" data-a="x" title="Close">✕</button></div>
      <div class="trk-list">
        ${way.map(([o, p]) => row(o, p)).join('')}
        ${none.map(o => `<div class="trk-row none"><div class="trk-main">${I.box}<div><a href="#" data-goord="${esc(o.id)}">Order #${esc(o.number || '?')}</a> <span class="faint">· ${esc(ORDER_ST[o.status])} · no tracking number yet</span></div></div>
          ${ro ? '' : `<div class="trk-act"><button class="btn sm" data-paste="${esc(o.id)}" title="Paste the shipping email or the order page">${I.clip}Paste shipping info</button></div>`}</div>`).join('')}
        ${!way.length && !none.length ? '<div class="empty small">No packages on the way. Tracking numbers come from the order email or page you paste; RockAuto sends a shipping email with them when an order ships.</div>' : ''}
        ${lately.length ? `<div class="trk-sub">Came in the last two weeks</div>${lately.map(([o, p]) => row(o, p)).join('')}` : ''}
      </div>
      ${TRK.err ? `<div class="trk-err small">${esc(TRK.err)}</div>` : ''}
      ${TRK.src?.needKey && way.length ? `<div class="trk-key small">${TRK.src.ready ? `Packages here that only Ship24 can follow (USPS and others) need someone's Ship24 key. <button class="btn sm" data-a="key">Link yours</button> <span class="faint">free, 10 new packages a month</span>` : `USPS and other carriers need a Ship24 key, which this server can't keep right now (its data folder can't be written).`}</div>` : ''}
      <div class="trk-ft small faint">${TRK.on ? `Live status from ${esc(srcText())}: checked every ${esc(TRK.hours)} h and when you open your orders. A package marks itself delivered when the carrier says it came.`
        : `Track opens the carrier's own page; mark a package delivered when it comes.`} <a href="#" data-a="set">Package tracking settings</a></div>`;
    $('[data-a=x]', pop).onclick = close;
    const rf = $('[data-a=rf]', pop);
    if (rf) rf.onclick = () => { TRK.busy = true; draw(); checkTracking(true); };
    const setup = (e) => { e?.preventDefault(); close(); openTrackingSetup(() => checkTracking(true)); };
    $$('[data-a=key], [data-a=set]', pop).forEach(b => b.onclick = setup);
    $$('[data-goord]', pop).forEach(a => a.onclick = (e) => { e.preventDefault(); goOrder(a.dataset.goord); });
    $$('[data-paste]', pop).forEach(b => b.onclick = () => goOrder(b.dataset.paste, true));
    $$('[data-copy]', pop).forEach(b => b.onclick = () => copyNum(b.dataset.copy));
    $$('[data-dlv]', pop).forEach(b => b.onclick = () => {
      const on = !b.classList.contains('on'), moved = setDelivered(b.dataset.o, b.dataset.dlv, on);
      if (on && moved) toast(`${moved} part${moved === 1 ? '' : 's'} on the shopping list marked “Have it”`);
      draw();
      redraw();
    });
  };
  TRK.menu = () => { if (pop.isConnected) draw(); else TRK.menu = null; };
  draw();
  if (Date.now() - TRK.at > 2 * 60e3) checkTracking();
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
  $('[data-a=x]', p).onclick = () => { t.ordNew = false; redraw(); };
  const alt = htmlPaste(ta, () => read());   // other readings of what's in the box (the plain text of a pasted web page)
  const read = (texts) => {
    const best = parseBest(texts || [ta.value, ...alt()]);
    if (texts) ta.value = best.text;
    if (!best.text.trim()) return st('Paste the order first.');
    const o = best.o;
    const ex = o.number && ws.orders.find(x => x.number === o.number);
    if (!o.items.length && o.tracking.length && !ex && ws.orders.length) return attach(o, best.text);
    st(o.items.length ? `Read ${o.items.length} part${o.items.length === 1 ? '' : 's'}${o.number ? ` on order #${o.number}` : ''}. Check them below, then Save.`
      : 'Couldn\'t find any parts in that. Fill them in below, or paste the order again another way (the email instead of the page, or the other way round).');
    form(o, best.text);
  };
  // tracking numbers and no parts (a shipping email without the order number): which order they're for
  const attach = (o, text) => {
    const box = $('#ord-form', p);
    const ways = sortedOrders().filter(x => SHOP_ST[x.status]);
    st('');
    box.innerHTML = `<div class="ord-attach"><div class="small">Found ${o.tracking.length} tracking number${o.tracking.length === 1 ? '' : 's'} (${esc(o.tracking.map(pkgName).join(', '))}) but no order to go with ${o.tracking.length === 1 ? 'it' : 'them'}. Which order ${o.tracking.length === 1 ? 'is it' : 'are they'} for?</div>
      <div class="row" style="gap:6px;margin-top:6px"><select class="field" style="width:auto">${(ways.length ? ways : sortedOrders()).map(x => `<option value="${esc(x.id)}">#${esc(x.number || '?')} · ${esc(x.date ? fmtDate(x.date) : '')} · ${esc(ORDER_ST[x.status] || x.status)}</option>`).join('')}</select>
      <button class="btn sm primary" data-a="att">Add ${o.tracking.length === 1 ? 'it' : 'them'} to that order</button></div></div>`;
    $('[data-a=att]', box).onclick = () => {
      const x = ws.order($('select', box).value);
      if (!x) return;
      const m = mergeRead(x, { tracking: o.tracking, items: [] }, text, true);
      ws.updateOrder(x.id, { tracking: m.order.tracking, items: m.order.items, status: m.order.status });
      followStatus(ws.order(x.id));
      toast(shipToast(m));
      t.ordNew = false; setOpen(x.id, true); t.ordFocus = x.id; redraw();
    };
  };
  const form = (o, text) => {
    const ex = o.number && ws.orders.find(x => x.number === o.number);
    const box = $('#ord-form', p);
    box.innerHTML = '';
    const m = ex && mergeRead(ex, o, text);
    const note = !ex ? '' : !o.items.length ? `Order #${o.number} is already here: the tracking numbers are added to it. Check which part is in which package, then Save.`
      : `Order #${o.number} is already here: saving updates it.${m.kept ? ` ${m.kept} part${m.kept === 1 ? '' : 's'} from before that ${m.kept === 1 ? "isn't" : "aren't"} in what you pasted ${m.kept === 1 ? 'is' : 'are'} kept (✕ takes one out).` : ''}`;
    box.append(orderForm(ex ? { ...m.order, text: text.slice(0, 20000) } : { ...o, status: o.tracking.length ? 'shipped' : 'ordered', text: text.slice(0, 20000) }, {
      isNew: !ex, read: true, note, unread: o.unread,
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
const shipToast = (m) => `${m.newT ? `Added ${m.newT} package${m.newT === 1 ? '' : 's'}` : 'No new tracking numbers'}${m.placed ? `; ${m.placed} part${m.placed === 1 ? '' : 's'} put in ${m.newT === 1 ? 'it' : 'their package'}` : ''}`;

/** what "automatic" will do with a line in the form: keep its link, mark the item with the same part #, or add a new one */
function autoLabel(l, on = true) {
  const s = lineShop(l);
  if (s) return `On the list: ${(s.name || '(unnamed)').slice(0, 40)}`;
  if (!on) return 'Not on the list';
  const m = matchShop(l);
  return m ? `Same part #: ${(m.name || '(unnamed)').slice(0, 40)}` : 'Add it as a new item';
}
/** the form for a new / read / edited order. opt: { isNew, read (it came from pasted text / a file), note, unread, done(saved | null), cancel() } */
function orderForm(o, opt) {
  const lines = (o.items || []).map(l => ({ ...l }));
  const trkOf = (v) => v.split('\n').map(x => x.trim()).filter(Boolean).map(x => {
    const m = x.match(/^(ups|usps|fedex|dhl|ontrac)\b[\s:#-]*(.+)$/i);
    const n = (m ? m[2] : x).replace(/\s/g, '').toUpperCase();
    return { carrier: m ? { ups: 'UPS', usps: 'USPS', fedex: 'FedEx', dhl: 'DHL', ontrac: 'OnTrac' }[m[1].toLowerCase()] : /^1Z/i.test(n) ? 'UPS' : /^[CD]\d{14}$/.test(n) ? 'OnTrac' : n.length >= 20 ? 'USPS' : /^\d{12}(\d{3})?$/.test(n) ? 'FedEx' : '', number: n };
  });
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
    <div class="tbl-wrap"><table class="stable ord-table ord-edit"><thead><tr><th>Brand</th><th>Part #</th><th>Description</th><th>Qty</th><th>Price each</th><th class="of-pkgh">Package</th><th>On your list</th><th></th></tr></thead><tbody></tbody></table></div>
    <div class="row" style="gap:6px;margin:4px 0 8px"><button type="button" class="btn sm" data-a="line">${I.plus}Add a line</button><span class="small faint" id="of-sum"></span></div>
    ${opt.unread?.length ? `<details class="small ord-unread"><summary>${opt.unread.length} line${opt.unread.length === 1 ? '' : 's'} with a price weren't understood</summary>${opt.unread.slice(0, 20).map(x => `<div class="mono">${esc(x)}</div>`).join('')}</details>` : ''}
    <div class="ord-fields two">
      <label>Tracking numbers <span class="faint">(one per line, carrier first)</span><textarea class="field" name="tracking" rows="2" placeholder="UPS 1Z999AA10123456784">${esc((o.tracking || []).map(x => `${x.carrier} ${x.number}`.trim()).join('\n'))}</textarea></label>
      <label>Notes<textarea class="field" name="notes" rows="2" placeholder="e.g. Returned the wrong pads, refund pending">${esc(o.notes || '')}</textarea></label>
    </div>
    <div class="row ord-tolist" style="gap:8px;flex-wrap:wrap;margin-top:6px">
      <label class="row small" style="gap:5px"><input type="checkbox" name="tolist" ${opt.isNew || opt.read ? 'checked' : ''}> Put the parts on the shopping list</label>
      <select class="field" name="project" style="width:auto"><option value="">No project</option>${pjs.map(p => `<option value="${esc(p.id)}">${esc(p.title || '(untitled)')}</option>`).join('')}</select>
      <span class="small faint">Parts already on the list (same part #) are marked ordered instead of added again; pick another one under On your list when it matches wrong.</span></div>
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
    const trk = trkOf(f.tracking.value), many = trk.length > 1;
    $('.of-pkgh', f).classList.toggle('hidden', !many);
    lines.forEach((l, i) => {
      const tr = h(`<tr>
        <td data-l="Brand"><input data-k="brand" value="${esc(l.brand || '')}" style="width:100px"></td>
        <td data-l="Part #"><input data-k="pn" class="mono" value="${esc(l.pn || '')}" style="width:110px"></td>
        <td class="name" data-l="Description"><input data-k="name" value="${esc(l.name || '')}">${l.car || l.cat ? `<div class="small faint">${esc([l.car, l.cat].filter(Boolean).join(' · '))}</div>` : ''}</td>
        <td data-l="Qty"><input data-k="qty" type="number" min="1" value="${esc(l.qty || 1)}" style="width:50px"></td>
        <td data-l="Price each"><input data-k="price" value="${esc(l.price || '')}" style="width:76px"></td>
        ${many ? `<td data-l="Package"><select class="field ord-pkgsel" data-k="pkg" title="Which package it ships in"><option value="">–</option>${trk.map(x => `<option value="${esc(x.number)}" ${l.pkg === x.number ? 'selected' : ''}>${esc(pkgName(x))}</option>`).join('')}</select></td>` : ''}
        <td data-l="On your list" class="ord-on"><select class="field ord-pick" data-fpick title="Which item on the shopping list this is">
          <option value="">${esc(autoLabel(l, f.tolist.checked))}</option><option value="new" ${l.pick === 'new' ? 'selected' : ''}>Add it as a new item</option><option value="none" ${l.pick === 'none' ? 'selected' : ''}>Leave it off the list</option>
          ${pickOpts(l, l.pick && !['new', 'none'].includes(l.pick) ? l.pick : l.pick ? '' : l.shop || '')}</select></td>
        <td><button type="button" class="hbtn" data-x title="Take this line out">✕</button></td></tr>`);
      $$('[data-k]', tr).forEach(inp => inp.oninput = () => {
        l[inp.dataset.k] = inp.dataset.k === 'qty' ? +inp.value || 1 : inp.value;
        sum();
        if (inp.dataset.k === 'pn' || inp.dataset.k === 'name') $('[data-fpick] option[value=""]', tr).textContent = autoLabel(l, f.tolist.checked);
      });
      const pk = $('[data-fpick]', tr);
      pk.onchange = () => { l.pick = pk.value === (l.shop || '') ? undefined : pk.value; };
      $('[data-x]', tr).onclick = () => { lines.splice(i, 1); draw(); };
      tb.append(tr);
    });
    sum();
  };
  $('[data-a=line]', f).onclick = () => { lines.push({ brand: '', pn: '', name: '', qty: 1, price: '' }); draw(); $$('[data-k=brand]', tb).at(-1)?.focus(); };
  $('[data-a=cancel]', f).onclick = () => (opt.cancel ? opt.cancel() : opt.done(null));
  ['shipping', 'tax', 'total'].forEach(k => f[k].oninput = sum);
  let trkWas = JSON.stringify(trkOf(f.tracking.value));
  f.tracking.addEventListener('input', () => { const now = JSON.stringify(trkOf(f.tracking.value)); if (now !== trkWas) { trkWas = now; draw(); } });
  f.tolist.addEventListener('change', draw);   // what "automatic" says depends on it
  f.onsubmit = (e) => {
    e.preventDefault();
    let tracking = trkOf(f.tracking.value).map(t => { const x = (o.tracking || []).find(y => y.number === t.number); return x?.st ? { ...t, st: x.st, at: x.at } : t; });
    if (f.status.value === 'delivered') tracking = markAll(tracking);
    const fix = (v) => { const s = String(v || '').trim(); return s && !s.startsWith('$') && /^\d/.test(s) ? '$' + s : s; };
    const vals = { number: f.number.value.trim().replace(/^#/, ''), date: f.date.value, status: f.status.value, shipping: fix(f.shipping.value), tax: fix(f.tax.value),
      total: fix(f.total.value), subtotal: o.subtotal || '', tracking, notes: f.notes.value.trim(), store: 'RockAuto',
      items: lines.filter(l => (l.name || l.pn || l.brand || '').trim()).map(l => ({ id: l.id || Math.random().toString(36).slice(2, 10), brand: (l.brand || '').trim(), pn: (l.pn || '').trim(),
        name: (l.name || '').trim(), qty: +l.qty || 1, price: fix(l.price), ...(l.car ? { car: l.car } : {}), ...(l.cat ? { cat: l.cat } : {}), ...(l.core ? { core: l.core } : {}),
        ...(l.alt ? { alt: l.alt } : {}), ...(l.shop ? { shop: l.shop } : {}), ...(l.pick ? { pick: l.pick } : {}),
        ...(l.pkg && tracking.some(t => t.number === l.pkg) ? { pkg: l.pkg } : {}) })) };
    vals.title = `RockAuto order #${vals.number || '?'}`;
    const ex = o.id ? ws.order(o.id) : null;
    let saved;
    if (ex) { ws.updateOrder(ex.id, { ...vals, ...(o.text ? { text: o.text } : {}) }); saved = ws.order(ex.id); }
    else saved = ws.addOrder({ ...vals, text: o.text || '' });
    let added = 0;
    const project = f.project.value || null;
    // what was picked by hand first (so the part-number matching below can't take those items), then the rest
    for (const l of saved.items) {
      const pick = l.pick;
      delete l.pick;
      if (!pick) continue;
      l.done = true;
      if (pick === 'none') { delete l.shop; continue; }
      if (pick === 'new') { const id = putOnList(saved, l, project, 'new'); if (id) l.shop = id; else delete l.shop; added += !!id; continue; }
      const m = ws.shopping.find(x => x.id === pick);
      if (m && m.id !== l.shop) { l.shop = linkItem(saved, l, m); added++; }
    }
    if (f.tolist.checked && SHOP_ST[saved.status]) {
      for (const l of saved.items) if (!lineShop(l) && !l.done) { l.shop = putOnList(saved, l, project); added += !!l.shop; }
    }
    saved.items.forEach(l => { delete l.done; });
    ws.updateOrder(saved.id, { items: saved.items });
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
  const pk = packages(o), pasting = !ro && t.ordPaste === o.id;
  const c = h(`<div class="ord-card st-${esc(o.status || 'ordered')}" data-oid="${esc(o.id)}">
    <div class="ord-h"><span class="tw">${open ? '▼' : '▶'}</span>${I.box}<b>RockAuto #${esc(o.number || '?')}</b><span class="small">${esc(o.date ? fmtDate(o.date) : '')}</span>
      ${ro ? `<span class="badge">${esc(ORDER_ST[o.status] || o.status)}</span>` : `<select class="field ord-st" data-a="st" title="Where the order is">${Object.entries(ORDER_ST).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`}
      <span class="small">${n} part${n === 1 ? '' : 's'} · ${fmtMoney(orderTotal(o))}</span>
      ${pk.map(p => trackUrl(p.t) ? `<a class="small ord-trk${p.done ? ' done' : ''}" href="${esc(trackUrl(p.t))}" target="_blank" rel="noopener" title="${p.done ? 'Delivered. ' : ''}Track it on the carrier's site">${esc(pkgName(p.t))} ↗</a>` : `<span class="small mono">${esc(p.t.number)}</span>`).join('')}
      <span class="spacer"></span>
      ${!ro && loose.length ? `<button class="btn sm" data-a="all" title="Put the parts that aren't on the shopping list yet on it">${I.shopping}Put ${loose.length} on the list</button>` : ''}
      ${ro ? '' : `<button class="hbtn" data-a="edit" title="Edit the order">${I.pencil}</button><button class="hbtn" data-a="del" title="Delete the order (the parts on the list stay)">✕</button>`}
    </div>
    <div class="ord-b"></div></div>`);
  const body = $('.ord-b', c);
  if (!open) body.remove();
  else if (editing) body.append(orderForm(o, { isNew: false, done: () => { t.ordEdit = null; redraw(); } }));
  else {
    const shared = carPeople().length > 0, many = pk.length > 1;
    const nameOf = (l) => esc((l.name || l.pn || 'part').slice(0, 30));
    const loosePk = many ? items.filter(l => !pkgOfLine(o, l)) : [];
    body.innerHTML = `${pk.length || pasting || !ro ? `<div class="ord-pkgs">
      ${pk.map(p => `<div class="ord-pkg${p.done ? ' done' : ''}">
        <div class="ord-pkg-t">${I.truck}<b>${esc(p.t.carrier || 'Package')}</b>${trackUrl(p.t) ? `<a class="mono" href="${esc(trackUrl(p.t))}" target="_blank" rel="noopener" title="Track it on the carrier's site">${esc(p.t.number)} ↗</a>` : `<span class="mono">${esc(p.t.number)}</span>`}
          <button class="hbtn" data-copy="${esc(p.t.number)}" title="Copy the tracking number">${I.copy}</button></div>
        <div class="small ord-pkg-in">${p.items.length ? `${p.items.length} part${p.items.length === 1 ? '' : 's'}: ${p.items.map(nameOf).join(', ')}` : '<span class="faint">No parts set for it yet (Edit)</span>'}</div>
        ${ro ? `<span class="small">${p.done ? 'Delivered' : 'On the way'}</span>` : `<button class="btn sm ord-dlv${p.done ? ' on' : ''}" data-dlv="${esc(p.t.number)}" title="${p.done ? "Click if it hasn't come after all" : 'It came: its parts on the list become “Have it”'}">${p.done ? `Delivered${p.t.at ? ' ' + esc(fmtDate(p.t.at)) : ''}` : 'Mark delivered'}</button>`}
        ${liveHtml(p.t, true)}</div>`).join('')}
      ${loosePk.length ? `<div class="small faint ord-pkg-loose">Not in a package yet: ${loosePk.map(nameOf).join(', ')} (set it with Edit)</div>` : ''}
      ${pasting ? `<div class="ord-paste"><div class="small">Paste RockAuto's shipping email, or the order from rockauto.com › Order Status &amp; Returns (Ctrl+A, Ctrl+C): Peeg picks out the tracking numbers and which parts are in each package.</div>
          <textarea class="field" rows="4" placeholder="Paste it here…"></textarea>
          <div class="row" style="gap:6px;margin-top:4px"><button class="btn sm primary" data-a="pread">Read it</button><button class="btn sm" data-a="pcancel">Cancel</button><span class="small" data-a="pst"></span></div></div>`
        : ro ? '' : `<div class="row small" style="gap:6px">${pk.length ? '' : '<span class="faint">No tracking number yet.</span>'}<button class="btn sm" data-a="paste" title="Paste the shipping email or the order page to add tracking numbers">${I.clip}${pk.length ? 'Paste more shipping info' : 'Paste shipping info'}</button></div>`}
    </div>` : ''}<div class="tbl-wrap"><table class="stable ord-table"><thead><tr><th>Part #</th><th>Brand</th><th>Description</th><th>Qty</th><th>Price</th><th>On your list</th></tr></thead><tbody>
      ${items.map((l, i) => { const s = lineShop(l), m = !s && SHOP_ST[o.status] && matchShop(l);
        return `<tr class="${s ? esc(s.status) : ''}"><td data-l="Part #" class="mono">${l.pn ? `<a href="${esc(raSearch(l.pn))}" target="_blank" rel="noopener" title="Find it on RockAuto">${esc(l.pn)}</a>` : '<span class="faint">–</span>'}</td>
          <td data-l="Brand">${esc(l.brand || '')}</td>
          <td class="name" data-l="Description"><div>${esc(l.name || '')}</div>${l.car || l.cat ? `<div class="small faint">${esc([l.car, l.cat].filter(Boolean).join(' · '))}</div>` : ''}${l.core ? `<div class="small faint">core ${esc(l.core)}</div>` : ''}${many && pkgOfLine(o, l) ? `<div class="small faint">${ic('truck')}${esc(pkgName(o.tracking.find(x => x.number === pkgOfLine(o, l))))}</div>` : ''}</td>
          <td data-l="Qty">${esc(l.qty || 1)}</td><td data-l="Price">${esc(l.price || '')}</td>
          <td data-l="On your list" class="ord-on">${s ? `<a href="#" data-go="${esc(s.id)}" title="Show it on the list"><span class="shp-dot status-${esc(s.status)}"></span>${esc(SHOP_NAME[s.status] || s.status)} · ${esc((s.name || '(unnamed)').slice(0, 40))}</a>${s.project && ws.project(s.project) ? ` <span class="small faint">· ${esc(ws.project(s.project).title)}</span>` : ''}${ro ? '' : ` <button class="hbtn" data-un="${i}" title="Wrong one? Unlink it (the item stays on the list), then pick the right one">✕</button>`}`
            : ro ? '<span class="faint">–</span>'
            : `${!SHOP_ST[o.status] ? '' : m ? `<button class="btn sm" data-link="${i}" title="Same part number: mark that one “${esc(SHOP_NAME[SHOP_ST[o.status]])}”">Link “${esc((m.name || '').slice(0, 28))}”</button>`
              : `<button class="btn sm" data-put="${i}" title="Add it to the shopping list as a new item">${I.plus}Put on the list</button>`}
              ${pickable(l).length ? `<select class="field ord-pick" data-pick="${i}" title="Link it to an item that's already on the shopping list"><option value="">${SHOP_ST[o.status] ? 'or pick one on the list…' : 'Link one on the list…'}</option>${pickOpts(l)}</select>` : ''}`}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="small ord-foot">${[['Subtotal', o.subtotal], ['Shipping', o.shipping], ['Tax', o.tax], ['Total', o.total]].filter(([, v]) => v).map(([k, v]) => `${k} <b>${esc(v)}</b>`).join(' · ') || 'No totals'}${o.by && shared ? ` · added by ${esc(youOr(o.by))}` : ''}</div>
      ${o.notes ? `<div class="small ord-notes">${esc(o.notes)}</div>` : ''}`;
  }
  $('.ord-h', c).onclick = (e) => { if (e.target.closest('button, select, a')) return; setOpen(o.id, !open); if (editing) t.ordEdit = null; redraw(); };
  const st = $('[data-a=st]', c);
  if (st) st.onchange = () => {
    ws.updateOrder(o.id, { status: st.value, ...(st.value === 'delivered' ? { tracking: markAll(o.tracking || []) } : {}) });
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
  $$('select[data-pick]', c).forEach(sel => sel.onchange = () => {
    const x = ws.order(o.id), m = ws.shopping.find(s => s.id === sel.value);
    if (m) lineSet(+sel.dataset.pick, { shop: linkItem(x, x.items[+sel.dataset.pick], m) });
  });
  $$('[data-copy]', c).forEach(b => b.onclick = () => copyNum(b.dataset.copy));
  $$('[data-dlv]', c).forEach(b => b.onclick = () => {
    const on = !b.classList.contains('on'), moved = setDelivered(o.id, b.dataset.dlv, on);
    if (on) toast(`Delivered${moved ? `: ${moved} part${moved === 1 ? '' : 's'} on the shopping list marked “Have it”` : ''}${ws.order(o.id).status === 'delivered' ? '. That was the last package, so the order is Delivered.' : ''}`);
    redraw();
  });
  const pst = $('[data-a=paste]', c);
  if (pst) pst.onclick = () => { t.ordPaste = o.id; t.ordFocus = o.id; redraw(); };
  const pbox = $('.ord-paste', c);
  if (pbox) {
    const ta = $('textarea', pbox), alt = htmlPaste(ta, () => pread());
    const pread = () => {
      const x = ws.order(o.id), m = x && readShipping(x, [ta.value, ...alt()]);
      if (!m) return ($('[data-a=pst]', pbox).textContent = 'Paste it first.');
      if (!m.newT && !m.placed) return ($('[data-a=pst]', pbox).textContent = 'No new tracking numbers or parts of this order found in that.');
      ws.updateOrder(x.id, { tracking: m.order.tracking, items: m.order.items, status: m.order.status });
      followStatus(ws.order(x.id));
      t.ordPaste = null;
      toast(shipToast(m));
      redraw();
    };
    $('[data-a=pread]', pbox).onclick = pread;
    $('[data-a=pcancel]', pbox).onclick = () => { t.ordPaste = null; redraw(); };
  }
  $$('[data-go]', c).forEach(a => a.onclick = (e) => { e.preventDefault(); t.view = 'list'; t.filter = 'all'; t.pjs = []; t.flash = a.dataset.go; redraw(); });
  return c;
}
