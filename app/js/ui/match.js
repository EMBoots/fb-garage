// match: which shopping item a receipt line / RockAuto order line is (owner request 55: "match them to items that were on the shopping
// list so there aren't duplicates"). A line = { pn, name, brand?, price? }. The same part number wins; else the words of the name (store
// receipts shorten them: FRT BRK PAD), never when the two say opposite sides (front / rear, left / right…). An item already marked Have it
// can be the same thing too, unless it was bought well before the receipt / order (then this is another one).
// mergeShop puts two entries for the same thing together; dupPairs finds the ones that look like it (Merge duplicates on the list).
import { $, $$, car, closeModal, esc, openModal, toast, toolbox, ws } from '../main.js';

export const SHOP_NAME = { need: 'To buy', ordered: 'Ordered', have: 'Have it' };
export const pnKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'assembly', 'part', 'parts', 'new', 'qty', 'each', 'pack', 'pcs', 'pair', 'oem', 'premium', 'gold', 'plus']);
const SHORT = { frt: 'front', fr: 'front', rr: 'rear', rt: 'right', rh: 'right', lt: 'left', lh: 'left', upr: 'upper', lwr: 'lower', brk: 'brake', flt: 'filter', fltr: 'filter',
  filt: 'filter', syn: 'synthetic', eng: 'engine', trans: 'transmission', asy: 'assembly', assy: 'assembly', rtr: 'rotor', cal: 'caliper', calip: 'caliper', bat: 'battery', batt: 'battery',
  alt: 'alternator', thermo: 'thermostat', therm: 'thermostat', gskt: 'gasket', gsk: 'gasket', brg: 'bearing', susp: 'suspension', ign: 'ignition', cln: 'cleaner', clnr: 'cleaner',
  coolnt: 'coolant', antifrz: 'antifreeze', plg: 'plug', whl: 'wheel', wpr: 'wiper', bld: 'blade', blde: 'blade' };
export const lineWords = (x) => new Set(String(x || '').toLowerCase().split(/[^a-z0-9]+/).map(w => SHORT[w] || w).filter(w => w.length > 2 && !STOP.has(w)).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)));
const SIDES = [['front', 'rear'], ['left', 'right'], ['upper', 'lower'], ['inner', 'outer'], ['driver', 'passenger']];
/** the two names say opposite sides: never the same thing (one of them saying nothing is fine) */
const opposite = (a, b) => SIDES.some(([x, y]) => (a.has(x) && !a.has(y) && b.has(y) && !b.has(x)) || (a.has(y) && !a.has(x) && b.has(x) && !b.has(y)));
const DAY = 864e5, days = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / DAY);

/** how much an item looks like the line: 100 = same part #, else shared words (0 = nothing, or opposite sides) */
export function likeness(l, s) {
  if (pnKey(l.pn).length >= 3 && pnKey(s.pn) === pnKey(l.pn)) return 100;
  const a = lineWords([l.brand, l.name, l.pn].join(' ')), b = lineWords([s.name, s.pn].join(' '));
  if (opposite(a, b)) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}
/** items that order lines already stand for */
const onOrders = () => new Set(ws.orders.flatMap(o => (o.items || []).map(x => x.shop)).filter(Boolean));
/** could the item be the one on a receipt / order of that day? An item in hand can't when it was bought long before, or has another receipt */
function sameBuy(s, date, claimed) {
  if (s.status !== 'have' || !date || !s.bought) return true;
  const d = days(s.bought, date);
  if (d < -14) return false;                                     // bought well before: this is another one
  return !((s.receipt?.id || claimed.has(s.id)) && Math.abs(d) > 3);   // already accounted for by a receipt / order of another day
}
/**
 * match lines to shopping items, one item each, the surest first → [{ s, how: 'pn' | 'name' } | null] per line.
 * opt: date (of the receipt / order), skip (Set of item ids that can't be used)
 */
export function matchLines(lines, { date = '', skip = new Set() } = {}) {
  const claimed = onOrders(), out = lines.map(() => null), pairs = [];
  const ORDER = { need: 0, ordered: 1, have: 2 };
  lines.forEach((l, i) => {
    const want = lineWords([l.brand, l.name].join(' ')), rows = [];
    for (const s of ws.shopping) {
      if (skip.has(s.id) || !sameBuy(s, date, claimed)) continue;
      const n = likeness(l, s);
      if (!n) continue;
      if (n < 100) {
        const have = lineWords(s.name), hits = [...have].filter(w => want.has(w)).length;
        if (pnKey(s.pn).length >= 4 && pnKey(l.pn).length >= 4 && s.status !== 'need') continue;   // two different part numbers, one of them bought: two things
        // two words in common, or everything a short name says ("Battery")
        if (!(hits >= 2 || (hits === 1 && (want.size <= 2 || have.size === 1)))) continue;
        if (s.status === 'have' && hits < 2) continue;
        rows.push({ i, s, how: 'name', n: hits / Math.max(1, have.size) + hits });
      } else rows.push({ i, s, how: 'pn', n: 100 });
    }
    rows.sort((a, b) => b.n - a.n || ORDER[a.s.status] - ORDER[b.s.status]);
    pairs.push(...rows);
  });
  pairs.sort((a, b) => b.n - a.n || ORDER[a.s.status] - ORDER[b.s.status]);
  const used = new Set();
  for (const p of pairs) if (!out[p.i] && !used.has(p.s.id)) { out[p.i] = { s: p.s, how: p.how }; used.add(p.s.id); }
  return out;
}
/** <option>s of the items a line can be: best guesses first, then the list by status. xs = the items to offer */
export function pickOpts(l, sel, xs) {
  const guess = xs.map(s => [likeness(l, s), s]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => x[1]);
  const cur = xs.find(s => s.id === sel);
  if (cur && !guess.includes(cur)) guess.unshift(cur);
  const opt = (s) => `<option value="${esc(s.id)}" ${sel === s.id ? 'selected' : ''}>${esc((s.name || '(unnamed)').slice(0, 50))}${s.pn && !pnKey(s.name).includes(pnKey(s.pn)) ? ' #' + esc(s.pn) : ''} (${esc(SHOP_NAME[s.status] || s.status)}${s.status === 'have' && s.bought ? ' ' + esc(s.bought) : ''})</option>`;
  const grp = (label, list) => (list.length ? `<optgroup label="${esc(label)}">${list.map(opt).join('')}</optgroup>` : '');
  const rest = xs.filter(s => !guess.includes(s));
  return grp('Best guesses', guess) + ['need', 'ordered', 'have'].map(st => grp(SHOP_NAME[st], rest.filter(s => s.status === st))).join('');
}

// ---------------------------------------------------------------- duplicates that are already on the list
/** [[a, b]] items that look like the same thing twice: the same part #, or one still to buy and one bought since with (nearly) the same name.
 *  Not: Order more items, ones someone said aren't the same (`notDup`), two bought on different days. */
export function dupPairs() {
  const out = [], used = new Set(), xs = ws.shopping;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const a = xs[i], b = xs[j];
    if (used.has(a.id) || used.has(b.id) || a.kind !== b.kind || a.more || b.more || (a.notDup || []).includes(b.id) || (b.notDup || []).includes(a.id)) continue;
    const pa = pnKey(a.pn), pb = pnKey(b.pn), samePn = pa.length >= 4 && pa === pb;
    const open = [a, b].filter(s => s.status === 'need').length;
    if (!samePn) {
      if (open !== 1 || (pa.length >= 4 && pb.length >= 4)) continue;
      const wa = lineWords(a.name), wb = lineWords(b.name), hits = [...wa].filter(w => wb.has(w)).length;
      if (opposite(wa, wb) || hits < 2 || hits < Math.min(wa.size, wb.size) * 0.75 || (a.part && b.part && a.part !== b.part)) continue;
    }
    // the bought one has to be newer than the plan to buy it, and two bought ones from the same days
    const [need, got] = a.status === 'need' ? [a, b] : [b, a];
    if (open === 1 && got.bought && need.created && days(got.bought, need.created.slice(0, 10)) < -1) continue;
    if (!open && a.bought && b.bought && Math.abs(days(a.bought, b.bought)) > 3) continue;
    out.push([a, b]);
    used.add(a.id); used.add(b.id);
  }
  return out;
}
/** two entries for one thing → one: `keep` gets what it's missing from `drop`, whatever pointed at `drop` points at `keep`, `drop` goes to the trash */
export function mergeShop(keepId, dropId) {
  const k = ws.shopping.find(s => s.id === keepId), d = ws.shopping.find(s => s.id === dropId);
  if (!k || !d || k === d) return false;
  const RANK = { need: 0, ordered: 1, have: 2 };
  const got = RANK[d.status] > RANK[k.status] || (d.receipt && !k.receipt) ? d : k;   // the bought one knows the price, store and day
  const f = { status: got.status };
  for (const x of ['price', 'bought', 'source', 'store', 'buyer', 'receipt', 'url', 'pn', 'img', 'part', 'project', 'core', 'warranty', 'place', 'bin', 'shelf', 'loc', 'fitted', 'fitJob', 'fits', 'owners']) {
    const first = ['price', 'bought', 'source', 'store', 'buyer', 'receipt'].includes(x) ? [got, got === k ? d : k] : [k, d];
    const v = first.map(s => s[x]).find(y => y != null && y !== '' && !(Array.isArray(y) && !y.length));
    if (v !== undefined) f[x] = v;
  }
  f.qty = got.qty || 1;
  f.notes = [...new Set([k.notes, d.notes].filter(Boolean))].join(' · ');
  if (!f.url && f.source === d.source) f.url = d.url || '';
  const swap = (ids) => [...new Set(ids.map(i => (i === dropId ? keepId : i)))];
  for (const e of ws.history.filter(x => (x.shop || []).includes(dropId))) ws.updateHistory(e.id, { shop: swap(e.shop) });
  for (const o of ws.orders.filter(x => (x.items || []).some(l => l.shop === dropId))) ws.updateOrder(o.id, { items: o.items.map(l => (l.shop === dropId ? { ...l, shop: keepId } : l)) });
  for (const c of ws.checklists.filter(x => (x.nodes || []).some(n => (n.shop || []).includes(dropId)))) ws.updateChecklist(c.id, { nodes: c.nodes.map(n => ((n.shop || []).includes(dropId) ? { ...n, shop: swap(n.shop) } : n)) });
  ws.updateShop(keepId, f);
  ws.deleteShop(dropId);
  const x = d.kind === 'tool' && toolbox.fromShop(car.id, dropId);   // a bought tool is in the toolbox once per list item
  if (x) toolbox.remove(x.id);
  return true;
}
const line = (s) => `<b>${esc(s.name || '(unnamed)')}</b><div class="small faint">${[SHOP_NAME[s.status] || s.status, s.pn ? '#' + s.pn : '', s.price ? `${s.price}${s.qty > 1 ? ' × ' + s.qty : ''}` : '', s.source, s.status !== 'need' && s.bought ? s.bought : '', s.receipt?.id ? 'has a receipt' : ''].filter(Boolean).map(esc).join(' · ')}</div>`;
/** Merge duplicates: every pair, one at a time to decide */
export function openDups(after) {
  openModal('Merge duplicates', '<div id="dp"></div>', true);
  const draw = () => {
    const box = $('#dp'), pairs = dupPairs();
    if (!box) return;
    if (!pairs.length) { closeModal(); toast('No duplicates left'); after(); return; }
    box.innerHTML = `<p class="small" style="margin:0 0 8px">These look like the same thing on the list twice. Merge keeps one of them, with the price, store and receipt
        of the one you bought and the project, car part and notes of both. The other goes to the trash.</p>
      ${pairs.map(([a, b], i) => `<div class="dup-pair" data-i="${i}"><div>${line(a)}</div><div>${line(b)}</div>
        <div class="row" style="gap:6px"><button class="btn sm primary" data-a="merge">Merge</button><button class="btn sm" data-a="no">Not the same</button></div></div>`).join('')}
      <div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn" id="dp-x">Close</button></div>`;
    $('#dp-x', box).onclick = () => { closeModal(); after(); };
    $$('.dup-pair', box).forEach(p => {
      const [a, b] = pairs[+p.dataset.i];
      // keep the one that was there first: the project, the checklists and the job point at it
      // (a bought tool stays the one it is: the toolbox and projects know it by its id)
      const bought = a.kind === 'tool' && a.status !== b.status && (a.status === 'need' ? b : b.status === 'need' ? a : null);
      const [keep, drop] = bought ? [bought, bought === a ? b : a] : (a.created || '') <= (b.created || '') ? [a, b] : [b, a];
      $('[data-a=merge]', p).onclick = () => { if (mergeShop(keep.id, drop.id)) toast(`Merged into “${keep.name || 'item'}”`); draw(); };
      $('[data-a=no]', p).onclick = () => { ws.updateShop(a.id, { notDup: [...(a.notDup || []), b.id] }); draw(); };
    });
  };
  draw();
}
