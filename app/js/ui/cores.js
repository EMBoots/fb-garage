// cores: core charges (owner request 55). Stores hold a deposit on some parts (alternators, calipers, batteries…) until the old one comes
// back. A shopping item's `core` = { amt: '$22.00', st: 'owed' | 'back' | 'kept' | 'none', at }. Store receipts and RockAuto orders fill
// it in; the shield on a shopping row sets it by hand. This is the shopping tab's Cores view: what still has to go back, to which store.
// The deposits aren't part of any total: they're only money lent until the old part is returned.
import { $, $$, canEdit, esc, fmtMoney, money, toast, ws } from '../main.js';
import { fmtDate } from './history.js';
import { localDay } from './projects.js';
import { bindCover, openCare, receiptLink } from './warranty.js';

/** an item's core charge { amt (number), st, at } or null. Older ones (before request 55) are read from the note a receipt left, or its order line */
export function coreOf(s) {
  if (s.core) return money(s.core.amt) > 0 && s.core.st !== 'none' ? { ...s.core, amt: money(s.core.amt) } : null;
  if (s.status === 'need') return null;
  const m = String(s.notes || '').match(/\+ (\$[\d.,]+) core charge/);
  if (m) return { amt: money(m[1]), st: 'owed' };
  for (const o of ws.orders) if (!['returned', 'cancelled'].includes(o.status)) for (const l of o.items || []) if (l.shop === s.id && money(l.core) > 0) return { amt: money(l.core), st: 'owed' };
  return null;
}
const all = () => ws.shopping.filter(s => s.status !== 'need').map(s => ({ s, c: coreOf(s) })).filter(x => x.c);
/** cores that still have to go back: [{ s, c }] */
export const coresOwed = () => all().filter(x => x.c.st === 'owed');
export const coresSum = (xs = coresOwed()) => xs.reduce((a, x) => a + x.c.amt, 0);
const ago = (d) => { const n = Math.round((Date.now() - new Date(d + 'T12:00:00')) / 864e5); return n < 1 ? 'today' : n === 1 ? 'yesterday' : n < 60 ? `${n} days ago` : `${Math.round(n / 30.4)} months ago`; };

export function renderCores(el, t, head, redraw) {
  const ro = !canEdit(), rows = all(), owed = rows.filter(x => x.c.st === 'owed'), back = rows.filter(x => x.c.st === 'back'), kept = rows.filter(x => x.c.st === 'kept');
  const stores = [...new Set(owed.map(x => x.s.store || x.s.source || 'Not sure where'))].sort();
  const others = ws.shopping.filter(s => s.status !== 'need' && !coreOf(s));
  const line = ({ s, c }) => `<div class="core-row" data-id="${esc(s.id)}"><div class="core-n"><a href="#" data-wshow="${esc(s.id)}">${esc(s.name || '(unnamed)')}</a>
      <div class="small faint">${[s.pn ? '#' + s.pn : '', s.status === 'ordered' ? 'still on order' : s.bought ? `bought ${fmtDate(s.bought)} (${ago(s.bought)})` : ''].filter(Boolean).map(esc).join(' · ')} ${receiptLink(s)}</div></div>
      <b>${esc(fmtMoney(c.amt))}</b>
      ${c.st === 'owed' ? (ro ? '' : '<span class="core-act"><button class="btn sm primary" data-a="back" title="The old part went back and you got the deposit">Got it back</button><button class="btn sm" data-a="kept" title="You\'re not sending the old part back">Keeping it</button></span>')
        : `<span class="small faint core-act">${c.st === 'back' ? 'Back' : 'Kept'}${c.at ? ' ' + esc(fmtDate(c.at)) : ''}${ro ? '' : ' <button class="btn sm" data-a="owed">Undo</button>'}</span>`}</div>`;
  el.innerHTML = `<div class="shop cores">${head}
    <div class="shop-summary">
      <div class="stat ${owed.length ? 'mt-warn' : ''}"><b>${fmtMoney(coresSum(owed))}</b><span>still to get back</span></div>
      <div class="stat"><b>${owed.length}</b><span>old part${owed.length === 1 ? '' : 's'} to send back</span></div>
      <div class="stat total"><b>${fmtMoney(coresSum(back))}</b><span>got back so far</span></div>
    </div>
    <p class="small">A core charge is a deposit on the old part: bring or send it back and the store gives you the money. Receipts and RockAuto orders fill these in by themselves.
      ${owed.some(x => /rockauto/i.test(x.s.store || x.s.source || '')) ? 'For RockAuto, print the core return label from <a href="https://www.rockauto.com/orderstatus/" target="_blank" rel="noopener">their order status page ↗</a>.' : ''}</p>
    ${stores.map(st => { const xs = owed.filter(x => (x.s.store || x.s.source || 'Not sure where') === st);
      return `<div class="core-st"><h3 class="tb-h">${esc(st)} <span class="faint">${esc(fmtMoney(coresSum(xs)))}</span></h3>${xs.map(line).join('')}</div>`; }).join('')}
    ${owed.length ? '' : `<div class="empty">${rows.length ? 'Nothing left to send back.' : 'No core charges yet.'}</div>`}
    ${ro || !others.length ? '' : `<div class="row core-add"><select class="field" id="core-add"><option value="">+ Add one by hand: pick the part…</option>${others.map(s => `<option value="${esc(s.id)}">${esc((s.name || '(unnamed)').slice(0, 60))}</option>`).join('')}</select></div>`}
    ${back.length || kept.length ? `<details class="core-done"><summary>${back.length + kept.length} done</summary>${[...back, ...kept].sort((a, b) => (b.c.at || '').localeCompare(a.c.at || '')).map(line).join('')}</details>` : ''}
  </div>`;
  bindCover(el);
  $$('.core-row', el).forEach(r => $$('[data-a]', r).forEach(b => b.onclick = () => {
    const s = ws.shopping.find(x => x.id === r.dataset.id), c = coreOf(s), st = b.dataset.a;
    ws.updateShop(s.id, { core: { amt: fmtMoney(c.amt), st, ...(st === 'owed' ? {} : { at: localDay() }) } });
    if (st === 'back') toast(`${fmtMoney(c.amt)} back for “${s.name || 'the old part'}”`);
    redraw();
  }));
  const add = $('#core-add', el);
  if (add) add.onchange = () => { if (add.value) openCare(add.value, redraw); add.value = ''; };
}
