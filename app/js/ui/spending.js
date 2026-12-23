// spending: what a car (or all your cars) cost, per year and by type, with a CSV export (owner request 38).
// Counted: service history jobs that are done or in progress (not the wrap-up entry a finished project makes, which repeats its parts),
// shopping items marked ordered / have (price × qty, on the day they were bought), and fill-ups from the fuel log.
import { $, $$, api, car, esc, fmtMoney, garage, money, openTab, toast, ws, youOr } from '../main.js';
import { jobMoney } from '../workspace.js';

export const SP_CATS = [
  ['maintenance', 'Maintenance', 'Work'], ['repair', 'Repairs', 'Work'], ['upgrade', 'Upgrades', 'Work'], ['otherwork', 'Other work', 'Work'],
  ['part', 'Parts', 'Parts & tools'], ['tool', 'Tools', 'Parts & tools'], ['supply', 'Supplies', 'Parts & tools'], ['fuel', 'Fuel', 'Fuel'],
];
const CAT = Object.fromEntries(SP_CATS.map(([k, label, group]) => [k, { label, group }]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SPN = { other: new Map() };   // other cars' workspaces, fetched when "All my cars" is picked: id -> Promise<doc>

export function openSpending() { SPN.other.clear(); openTab({ id: 'spend', type: 'spend', title: 'Spending' }); }

/** line items of one workspace doc: [{ date, car, cat, what, amount, by }] */
export function spendItems(doc, c) {
  const out = [];
  // a job's shopping-list items are counted with the shopping below, so the job only adds the rest (jobMoney)
  const byId = new Map((doc.shopping || []).map(s => [s.id, s])), seen = new Set();
  for (const e of doc.history || []) {
    if (!['done', 'in-progress'].includes(e.status) || e.refs?.projectSummary) continue;
    const a = jobMoney(e, byId, seen).extra;
    if (!a) continue;
    out.push({ date: e.date || (e.created || '').slice(0, 10), car: c, cat: ['maintenance', 'repair', 'upgrade'].includes(e.kind) ? e.kind : 'otherwork',
      what: e.title || '(untitled job)', amount: a, by: e.buyer || '', ref: { h: e.id } });
  }
  for (const s of doc.shopping || []) {
    if (s.status === 'need') continue;
    const a = money(s.price) * (parseFloat(s.qty) || 1);
    if (!a) continue;
    out.push({ date: s.bought || (s.updated || s.created || '').slice(0, 10), car: c, cat: ['tool', 'supply'].includes(s.kind) ? s.kind : 'part',
      what: s.name || '(unnamed)', amount: a, by: s.buyer || '' });
  }
  for (const f of doc.fuel || []) {
    const a = money(f.cost);
    if (!a) continue;
    out.push({ date: f.date || '', car: c, cat: 'fuel', what: `Fuel ${f.gallons || ''} gal${f.station ? ' · ' + f.station : ''}`, amount: a, by: f.by || '' });
  }
  return out;
}
async function itemsFor(scope) {
  if (scope !== 'all') return spendItems(ws.data, car);
  const lists = await Promise.all(garage.cars.map(c => {
    if (c.id === car.id) return spendItems(ws.data, car);
    if (!SPN.other.has(c.id)) SPN.other.set(c.id, api(`/api/cars/${encodeURIComponent(c.id)}/workspace`).catch(() => ({})));
    return SPN.other.get(c.id).then(d => spendItems(d || {}, c));
  }));
  return lists.flat();
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
function downloadCsv(items, name) {
  const rows = [['Date', 'Car', 'Group', 'Type', 'What', 'Amount', 'Paid by'],
    ...items.map(x => [x.date, x.car.name, CAT[x.cat].group, CAT[x.cat].label, x.what, x.amount.toFixed(2), x.by])];
  const blob = new Blob(['﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function renderSpending(el, t) {
  t.scope ||= 'car';
  t.year ??= '';
  el.innerHTML = '<div class="hist spend"><span class="spinner"></span></div>';
  const all = await itemsFor(t.scope);
  if (!el.isConnected) return;
  const years = [...new Set(all.map(x => x.date.slice(0, 4)).filter(y => /^\d{4}$/.test(y)))].sort();
  if (t.year && !years.includes(t.year)) t.year = '';
  const items = all.filter(x => !t.year || x.date.startsWith(t.year)).sort((a, b) => b.date.localeCompare(a.date));
  const cols = t.year ? MONTHS.map((m, i) => [`${t.year}-${String(i + 1).padStart(2, '0')}`, m]) : years.map(y => [y, y]);
  const colOf = (x) => (t.year ? x.date.slice(0, 7) : x.date.slice(0, 4));
  const sum = (f) => items.filter(f).reduce((s, x) => s + x.amount, 0);
  const total = sum(() => true);
  const cell = (n) => (n ? fmtMoney(n) : '<span class="faint">–</span>');
  const groups = [...new Set(SP_CATS.map(c => c[2]))];
  const used = SP_CATS.filter(([k]) => items.some(x => x.cat === k));
  const body = groups.map(g => {
    const cats = used.filter(c => c[2] === g);
    if (!cats.length) return '';
    return cats.map(([k, label]) => `<tr><td>${esc(label)}</td>${cols.map(([c]) => `<td class="num">${cell(sum(x => x.cat === k && colOf(x) === c))}</td>`).join('')}<td class="num"><b>${cell(sum(x => x.cat === k))}</b></td>
        <td class="sp-bar"><span style="width:${total ? sum(x => x.cat === k) / total * 100 : 0}%"></span></td></tr>`).join('')
      + (cats.length > 1 ? `<tr class="sp-sub"><td>${esc(g)} total</td>${cols.map(([c]) => `<td class="num">${cell(sum(x => CAT[x.cat].group === g && colOf(x) === c))}</td>`).join('')}<td class="num"><b>${cell(sum(x => CAT[x.cat].group === g))}</b></td><td></td></tr>` : '');
  }).join('');
  const byCar = t.scope === 'all' ? garage.cars.map(c => [c, sum(x => x.car.id === c.id)]).filter(([, n]) => n) : [];
  const nOwn = items.filter(x => x.by).length;
  el.innerHTML = `<div class="hist spend">
    <h1>Spending report · ${t.scope === 'all' ? 'all cars' : esc(car.name)}</h1>
    <div class="row" style="margin:6px 0 12px;flex-wrap:wrap">
      <div class="grp"><button class="btn sm ${t.scope === 'car' ? 'on' : ''}" data-scope="car">This car</button><button class="btn sm ${t.scope === 'all' ? 'on' : ''}" data-scope="all">All my cars (${garage.cars.length})</button></div>
      <select class="field" id="spy" style="width:auto"><option value="">All years</option>${years.map(y => `<option ${y === t.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <span class="spacer"></span><button class="btn sm" id="spcsv" ${items.length ? '' : 'disabled'}>Export CSV</button>
    </div>
    <div class="shop-summary">
      <div class="stat"><b>${fmtMoney(total)}</b><span>${t.year ? 'in ' + esc(t.year) : 'in total'}</span></div>
      ${groups.map(g => `<div class="stat"><b>${fmtMoney(sum(x => CAT[x.cat].group === g))}</b><span>${esc(g.toLowerCase())}</span></div>`).join('')}
    </div>
    ${items.length ? `<div class="sp-wrap"><table class="stable sp-tab"><thead><tr><th></th>${cols.map(([, l]) => `<th class="num">${esc(l)}</th>`).join('')}<th class="num">Total</th><th></th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr class="sp-tot"><td>Total</td>${cols.map(([c]) => `<td class="num">${cell(sum(x => colOf(x) === c))}</td>`).join('')}<td class="num">${fmtMoney(total)}</td><td></td></tr></tfoot></table></div>
    ${byCar.length > 1 ? `<h3 style="margin-top:16px">By car</h3><table class="stable sp-tab"><tbody>${byCar.map(([c, n]) => `<tr><td>${esc(c.name)}</td><td class="num">${fmtMoney(n)}</td><td class="sp-bar"><span style="width:${n / total * 100}%"></span></td></tr>`).join('')}</tbody></table>` : ''}
    <details class="sp-items" style="margin-top:14px"><summary class="small">All ${items.length} entries</summary>
      <table class="stable"><thead><tr><th>Date</th>${t.scope === 'all' ? '<th>Car</th>' : ''}<th>Type</th><th>What</th><th class="num">Amount</th>${nOwn ? '<th>Paid by</th>' : ''}</tr></thead><tbody>
      ${items.map(x => `<tr><td class="small">${esc(x.date)}</td>${t.scope === 'all' ? `<td class="small">${esc(x.car.name)}</td>` : ''}<td class="small">${esc(CAT[x.cat].label)}</td><td>${esc(x.what)}</td><td class="num">${fmtMoney(x.amount)}</td>${nOwn ? `<td class="small">${esc(x.by ? youOr(x.by) : '')}</td>` : ''}</tr>`).join('')}</tbody></table></details>
    <p class="small faint" style="margin-top:12px">Jobs count when they're done or in progress (planned ones don't). Parts, tools and supplies count from the shopping list once
      they're ordered or in hand, on the day they were marked. Parts from the list that are linked to a job (<b>From your list</b> in the job's form) count once; if a job's cost
      includes parts that aren't linked to it, link them so they don't count twice. Fuel comes from the fuel log.</p>`
    : '<p class="faint">Nothing spent yet in this view. Costs come from the service history, the shopping list (ordered / have) and the fuel log.</p>'}
  </div>`;
  $$('[data-scope]', el).forEach(b => b.onclick = () => { t.scope = b.dataset.scope; renderSpending(el, t); });
  $('#spy', el).onchange = (e) => { t.year = e.target.value; renderSpending(el, t); };
  $('#spcsv', el).onclick = () => {
    const stem = (t.scope === 'all' ? 'all-cars' : car.name).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'car';
    downloadCsv([...items].reverse(), `peeg-spending-${stem}${t.year ? '-' + t.year : ''}.csv`);
    toast(`${items.length} entries exported`);
  };
}
