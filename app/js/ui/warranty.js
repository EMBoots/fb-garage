// warranty: how long a bought part is covered (owner request 55): shopping item `warranty` = { life: true } | { months } | { days } |
// { until: 'YYYY-MM-DD' }, + { miles, odo }? (covered for that many miles from that odometer). It runs from the day it was bought.
// When the same part is needed again, Peeg says the old one is still covered and opens its receipt: the shopping list, the Part tab, a
// troubleshooting cause and the quote checker use warrantyFor. The shield on a shopping row opens the dialog (with its core charge).
import { $, canEdit, car, closeModal, esc, fmtMoney, h, ic, money, openModal, toast, ws } from '../main.js';
import { fileUrl, fmtDate } from './history.js';
import { coreOf } from './cores.js';
import { likeness, lineWords, pnKey } from './match.js';
import { openShopping } from './shopping.js';
import { localDay } from './projects.js';

const num = (v) => { const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10); return isNaN(n) ? null : n; };
const TERMS = [['', 'None'], ['d90', '90 days'], ['m6', '6 months'], ['m12', '1 year'], ['m24', '2 years'], ['m36', '3 years'], ['m60', '5 years'], ['life', 'Lifetime'], ['until', 'Until a date…']];
/** the length in words: "Lifetime", "2 year", "90 day" */
export const warrantyText = (w) => !w ? '' : w.life ? 'Lifetime' : w.until ? `Until ${fmtDate(w.until)}` : w.days ? `${w.days} day` : w.months ? (w.months % 12 ? `${w.months} month` : `${w.months / 12} year`) : w.miles ? `${w.miles.toLocaleString()} mi` : '';
/** the last day it covers ('' = no end date: lifetime, or only miles) */
function endOf(s) {
  const w = s.warranty || {};
  if (w.life) return '';
  if (w.until) return w.until;
  if (!s.bought || !(w.months || w.days)) return '';
  const d = new Date(s.bought + 'T12:00:00'), day = d.getDate();
  if (w.days) d.setDate(day + w.days);
  else { d.setMonth(d.getMonth() + w.months); if (d.getDate() !== day) d.setDate(0); }   // Jan 31 + 1 month = the end of February
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** { on, until, text } of a bought item's warranty, or null when it has none */
export function warrantyOf(s) {
  const w = s?.warranty;
  if (!w || s.status === 'need' || !(w.life || w.until || w.months || w.days || w.miles)) return null;
  const until = endOf(s), odo = num(car?.mileage), endMi = w.miles && w.odo != null ? w.odo + w.miles : null;
  const lateDay = until && until < localDay(), lateMi = endMi != null && odo != null && odo > endMi;
  if (lateDay || lateMi) return { on: false, until, text: lateDay ? `Warranty ran out ${fmtDate(until)}` : `Warranty ran out at ${endMi.toLocaleString()} mi` };
  const bits = [until ? `until ${fmtDate(until)}` : '', endMi != null ? `${until ? 'or ' : 'until '}${endMi.toLocaleString()} mi` : ''].filter(Boolean).join(' ');
  return { on: true, until, text: w.life ? `Lifetime warranty${bits ? ' ' + bits : ''}` : bits ? `Under warranty ${bits}` : `${warrantyText(w)} warranty (set the day you bought it)` };
}
/** bought items still under warranty that a thing you need is: same part number, or the same name / car part. what = { id?, name, pn?, part? } */
export function warrantyFor(what) {
  const pn = pnKey(what.pn), want = lineWords(what.name);
  return ws.shopping.filter(s => {
    if (s.id === what.id || s.gone || !warrantyOf(s)?.on) return false;
    if (pn.length >= 4 && pnKey(s.pn) === pn) return true;
    if (what.part && s.part && what.part !== s.part) return false;
    const n = likeness({ name: what.name }, s), have = lineWords(s.name).size;
    return n >= 2 || (n === 1 && (have === 1 || want.size === 1 || (!!what.part && what.part === s.part)));
  }).sort((a, b) => (b.bought || '').localeCompare(a.bought || ''));
}
const from = (s) => [s.store || s.source, s.bought ? fmtDate(s.bought) : ''].filter(Boolean).join(', ');
/** "Receipt" link of an item: the scanned receipt, else its RockAuto order */
export const receiptLink = (s) => s.receipt?.id ? `<a href="${esc(fileUrl(s.receipt.view || s.receipt.id))}" target="_blank" rel="noopener">${ic('receipt')}Receipt</a>`
  : ws.orders.some(o => (o.items || []).some(l => l.shop === s.id)) ? `<a href="#" data-worder="${esc(s.id)}">${ic('box')}Order</a>` : '';
/** wire the links receiptLink / coverNote made inside el */
export function bindCover(el) {
  el.querySelectorAll('[data-worder]').forEach(a => a.onclick = (e) => {
    e.preventDefault();
    const o = ws.orders.find(x => (x.items || []).some(l => l.shop === a.dataset.worder));
    if (o) openShopping({ view: 'orders', order: o.id });
  });
  el.querySelectorAll('[data-wshow]').forEach(a => a.onclick = (e) => { e.preventDefault(); openShopping({ view: 'list', flash: a.dataset.wshow }); });
}
/** "the one you have is still under warranty" for something you're about to buy / replace ('' = nothing covers it) */
export function coverNote(what) {
  const s = warrantyFor(what)[0];
  if (!s) return '';
  const w = warrantyOf(s), t = w.text;
  return `${ic('shield')}<span>You have one ${esc(t[0].toLowerCase() + t.slice(1))}: <a href="#" data-wshow="${esc(s.id)}">${esc(s.name || 'item')}</a>${from(s) ? ` (${esc(from(s))})` : ''}. ${receiptLink(s)}</span>`;
}
/** toast after adding something that's still covered; true when it said so */
export function warrantyWarn(s) {
  const x = s && s.status === 'need' && warrantyFor(s)[0];
  if (!x) return false;
  toast(`“${x.name}” is still covered: ${warrantyOf(x).text.replace(/^Under warranty /, '')}`, { label: 'Show', go: () => openShopping({ view: 'list', flash: x.id }) });
  return true;
}
/** the lines of a shopping row: its own warranty, or the one that covers what's still to buy, and its core charge */
export function careNote(s, pad) {
  const row = (cls, html) => `<div class="small ${cls}" style="padding-left:${pad}px">${html}</div>`;
  if (s.status === 'need') { const c = coverNote(s); return c ? row('tb-note warn cover', c) : ''; }
  const w = warrantyOf(s), c = coreOf(s);
  return (w ? row(w.on ? 'tb-note' : 'faint', ic('shield') + esc(w.text)) : '')
    + (c?.st === 'owed' ? row('tb-note warn', `${ic('repeat')}Core charge ${esc(fmtMoney(c.amt))}: old part to send back <a href="#" data-cores>Cores</a>`)
      : c?.st === 'back' ? row('faint', `${ic('repeat')}Core charge ${esc(fmtMoney(c.amt))} back${c.at ? ' ' + esc(fmtDate(c.at)) : ''}`) : '');
}
/** the Part tab's Warranty panel: this part's bought items with a warranty; returns how many (0 = no panel needed) */
export const partCovers = (part) => ws.shopping.filter(s => s.part === part && warrantyOf(s)).sort((a, b) => warrantyOf(b).on - warrantyOf(a).on || (b.bought || '').localeCompare(a.bought || ''));
export function warrantyPanel(box, part) {
  box.innerHTML = partCovers(part).map(s => { const w = warrantyOf(s);
    return `<div class="mi wty${w.on ? '' : ' faint'}">${ic('shield')}<a href="#" data-wshow="${esc(s.id)}">${esc(s.name || 'item')}</a><small>${esc(w.text)}${from(s) ? ' · ' + esc(from(s)) : ''} ${receiptLink(s)}</small></div>`; }).join('');
  bindCover(box);
}

/** the shield button: an item's warranty and core charge */
export function openCare(id, done = () => {}) {
  const s = ws.shopping.find(x => x.id === id);
  if (!s) return;
  if (!canEdit()) { toast('View only'); return; }
  const w = s.warranty || {}, c = coreOf(s);
  const cur = w.life ? 'life' : w.until ? 'until' : w.days ? 'd' + w.days : w.months ? 'm' + w.months : '';
  const terms = TERMS.some(([k]) => k === cur) ? TERMS : [...TERMS, [cur, warrantyText(w)]];
  openModal(`Warranty and core · ${s.name || 'item'}`, '<div id="cr"></div>', true);
  const f = h(`<form class="care" autocomplete="off">
    <h3 class="tb-h">Warranty</h3>
    <div class="care-g"><label>Covered for<select class="field" name="term">${terms.map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label data-u>Until<input class="field" type="date" name="until" value="${esc(w.until || '')}"></label>
      <label>Bought<input class="field" type="date" name="bought" value="${esc(s.bought || '')}"></label>
      <label><span>Or miles <span class="faint">(optional)</span></span><input class="field" name="miles" inputmode="numeric" value="${esc(w.miles || '')}" placeholder="e.g. 36,000"></label>
      <label data-o>From odometer<input class="field" name="odo" inputmode="numeric" value="${esc(w.odo ?? num(car.mileage) ?? '')}"></label></div>
    <p class="small faint" style="margin:4px 0 10px">If it fails while it's covered, Peeg says so when you go to buy another one${s.receipt?.id ? ' and opens this receipt' : ' (and opens the receipt, if you scan one)'}.</p>
    <h3 class="tb-h">Core charge</h3>
    <div class="care-g"><label>Deposit<input class="field" name="core" value="${esc(c ? fmtMoney(c.amt) : '')}" placeholder="$ (none)"></label>
      <label>Old part<select class="field" name="cst"><option value="owed">Still has to go back</option><option value="back">Went back, got the money</option><option value="kept">Keeping it (no money back)</option></select></label></div>
    <div class="row" style="justify-content:flex-end;gap:6px;margin-top:12px"><button type="button" class="btn" data-a="x">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('#cr').append(f);
  f.cst.value = c?.st || 'owed';
  const show = () => { $('[data-u]', f).classList.toggle('hidden', f.term.value !== 'until'); $('[data-o]', f).classList.toggle('hidden', !f.miles.value.trim()); };
  f.term.onchange = show; f.miles.oninput = show; show();
  $('[data-a=x]', f).onclick = closeModal;
  f.onsubmit = (e) => {
    e.preventDefault();
    const t = f.term.value, mi = num(f.miles.value), o = num(f.odo.value);
    if (t === 'until' && !f.until.value) { toast('Pick the date it runs out'); return; }
    const v = { ...(t === 'life' ? { life: true } : t === 'until' ? { until: f.until.value } : t[0] === 'd' ? { days: +t.slice(1) } : t[0] === 'm' ? { months: +t.slice(1) } : {}), ...(mi ? { miles: mi, ...(o != null ? { odo: o } : {}) } : {}) };
    const amt = money(f.core.value);
    ws.updateShop(id, { warranty: Object.keys(v).length ? v : null, ...(f.bought.value !== (s.bought || '') ? { bought: f.bought.value } : {}),
      core: amt > 0 ? { amt: fmtMoney(amt), st: f.cst.value, ...(f.cst.value === 'owed' ? {} : { at: (c?.st === f.cst.value && c.at) || localDay() }) } : c ? { amt: '', st: 'none' } : null });
    closeModal();
    done();
  };
}
