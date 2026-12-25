// fuel: fuel and mileage log (owner request 38). ws.fuel = [{ id, date, mileage, gallons, cost (total $), full, station, notes, by }].
// MPG is worked out between full tanks: miles since the previous full fill-up / gallons put in since then (partial fills included).
// Every fill-up raises the car's odometer (car.mileage) when it's higher.
import { $, $$, canEdit, car, carPeople, closeModal, esc, fmtMoney, ic, money, openModal, openTab, toast, ws, youOr } from '../main.js';
import { milesOf, moneyOrNull } from '../num.js';
import { chartsHtml, drawCharts, mpgDrop } from './fuelchart.js';
import { fmtDate } from './history.js';
import { bumpMileage, odoBack, odoEdit, odoFields, odoWarn } from './odo.js';
import { trashed } from './trash.js';

const num = moneyOrNull, miles = milesOf;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const f1 = (n) => (n == null ? '' : n.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }));

export function openFuel() { openTab({ id: 'fuel', type: 'fuel', title: 'Fuel & mileage' }); }

/** fill-ups oldest first, each with { miles (since the fill before), mpg (full tanks only), ppg } */
export function fuelRows() {
  const list = ws.fuelSorted();
  let lastFull = null, galSince = 0, prev = null;
  return list.map((x) => {
    const mi = miles(x.mileage), gal = num(x.gallons), cost = money(x.cost);
    const r = { x, mi, gal, cost, miles: prev?.mi != null && mi != null ? mi - prev.mi : null, mpg: null, ppg: gal ? cost / gal : null };
    galSince += gal || 0;
    if (x.full) {
      if (lastFull?.mi != null && mi != null && galSince > 0 && mi > lastFull.mi) r.mpg = (mi - lastFull.mi) / galSince;
      lastFull = r; galSince = 0;
    }
    prev = r;
    return r;
  });
}
/** totals over rows: miles driven (first to last odometer), fuel cost after the first fill, MPG over the full tanks */
export function fuelStats(rows = fuelRows()) {
  const withMi = rows.filter(r => r.mi != null);
  const miles = withMi.length > 1 ? withMi[withMi.length - 1].mi - withMi[0].mi : 0;
  const costAfter = rows.slice(1).reduce((s, r) => s + r.cost, 0);
  const full = rows.filter(r => r.mpg != null);
  // overall MPG = miles between the first and last full tank / gallons after the first full tank up to the last one
  const fi = rows.findIndex(r => r.x.full && r.mi != null), li = rows.map(r => r.x.full && r.mi != null).lastIndexOf(true);
  let mpg = null;
  if (fi >= 0 && li > fi) {
    const gal = rows.slice(fi + 1, li + 1).reduce((s, r) => s + (r.gal || 0), 0);
    if (gal > 0) mpg = (rows[li].mi - rows[fi].mi) / gal;
  }
  return { miles, mpg, last: full.length ? full[full.length - 1].mpg : null, cpm: miles > 0 ? costAfter / miles : null,
    total: rows.reduce((s, r) => s + r.cost, 0), gallons: rows.reduce((s, r) => s + (r.gal || 0), 0) };
}

function fillForm(x = {}) {
  const odo = x.mileage ?? (miles(car.mileage) != null ? String(miles(car.mileage)) : '');
  return `<form class="hform fu-form" autocomplete="off"><div class="hgrid">
    <label>Date<input class="field" type="date" name="date" value="${esc(x.date || today())}"></label>
    <label>Odometer (mi)<input class="field" name="mileage" inputmode="numeric" required value="${esc(odo)}" placeholder="e.g. 142,530"></label>
    <label>Gallons<input class="field" name="gallons" inputmode="decimal" required value="${esc(x.gallons || '')}" placeholder="e.g. 14.2"></label>
    <label>Price / gal<input class="field" name="ppg" inputmode="decimal" value="${esc(x.gallons && x.cost ? (money(x.cost) / num(x.gallons)).toFixed(3) : '')}" placeholder="$3.459"></label>
    <label>Total cost<input class="field" name="cost" inputmode="decimal" value="${esc(x.cost || '')}" placeholder="$49.12"></label>
    <label>Station<input class="field" name="station" value="${esc(x.station || '')}" placeholder="optional"></label>
    <label class="hfull fu-full"><input type="checkbox" name="full" ${x.full === false ? '' : 'checked'}> Filled the tank (MPG is worked out between full tanks)</label>
    <label class="hfull">Notes<input class="field" name="notes" value="${esc(x.notes || '')}" placeholder="e.g. 93 octane, towing, winter blend"></label>
  </div><div class="row" style="margin-top:8px"><span class="small faint fu-calc"></span><span class="spacer"></span>
    <button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${x.id ? 'Save' : 'Add fill-up'}</button></div></form>`;
}
/** total ↔ price per gallon: the one typed last stays, the other is worked out (a saved fill-up's total stays when its gallons are corrected) */
function bindCalc(f) {
  const calc = $('.fu-calc', f);
  let typed = num(f.cost.value) ? 'cost' : 'ppg';
  const upd = (src) => {
    const g = num(f.gallons.value), p = num(f.ppg.value), c = num(f.cost.value);
    if (src === 'cost' || src === 'ppg') typed = num(f[src].value) ? src : src === 'cost' ? 'ppg' : 'cost';
    if (src && g && typed === 'cost' && c) f.ppg.value = (c / g).toFixed(3);
    else if (src && src !== 'cost' && g && typed === 'ppg' && p) f.cost.value = (g * p).toFixed(2);
    calc.textContent = g && num(f.cost.value) ? `${fmtMoney(num(f.cost.value))} for ${g} gal` : '';
  };
  f.gallons.oninput = () => upd('gallons'); f.ppg.oninput = () => upd('ppg'); f.cost.oninput = () => upd('cost');
  upd('');
}
function readForm(f) {
  const c = num(f.cost.value);
  return { date: f.date.value, mileage: String(miles(f.mileage.value) ?? ''), gallons: String(num(f.gallons.value) ?? ''), cost: c != null ? fmtMoney(c) : '',
    full: f.full.checked, station: f.station.value.trim(), notes: f.notes.value.trim() };
}
function editFill(x, after) {
  openModal('Edit fill-up', fillForm(x), true);
  const f = $('#modal-body form');
  bindCalc(f);
  $('[data-a=cancel]', f).onclick = closeModal;
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = readForm(f), was = { ...x }, warn = odoWarn(v.mileage, v.date, x.id);
    if (warn && !confirm(warn)) return;
    odoEdit(was, v, (fields) => ws.updateFill(x.id, fields));
    closeModal();
    after();
  };
}

export function renderFuel(el, t) {
  const rows = fuelRows(), st = fuelStats(rows), low = mpgDrop(rows), ro = !canEdit(), shared = carPeople().length > 0;
  const year = String(new Date().getFullYear());
  const thisYear = rows.filter(r => (r.x.date || '').startsWith(year)).reduce((s, r) => s + r.cost, 0);
  el.innerHTML = `<div class="hist fuel">
    <h1>Fuel & mileage<span class="h-car"> · ${esc(car.name)}</span></h1>
    <div class="shop-summary">
      <div class="stat"><b>${st.mpg != null ? f1(st.mpg) : '—'}</b><span>MPG overall</span></div>
      <div class="stat"><b>${st.last != null ? f1(st.last) : '—'}</b><span>MPG last tank</span></div>
      <div class="stat"><b>${st.cpm != null ? '$' + st.cpm.toFixed(3) : '—'}</b><span>fuel cost per mile</span></div>
      <div class="stat"><b>${st.miles ? st.miles.toLocaleString() : '—'}</b><span>miles logged</span></div>
      <div class="stat"><b>${fmtMoney(thisYear)}</b><span>on fuel in ${year}</span></div>
      <div class="stat"><b>${miles(car.mileage) != null ? miles(car.mileage).toLocaleString() : '—'}</b><span>odometer</span></div>
    </div>
    ${ro ? '' : `<details class="fu-add" ${rows.length ? '' : 'open'}><summary class="btn primary sm">+ Log a fill-up</summary>${fillForm()}</details>`}
    ${low ? `<div class="gb-due">${ic('fuel')}<span><b>MPG is down about ${low.pct}%.</b> The last two tanks averaged ${f1(low.now)}, and ${f1(low.usual)} is usual for this car. Towing, short trips and cold weather do that; if it's none of those, check tire pressure, the air filter, a dragging brake and the check-engine light.</span></div>` : ''}
    ${chartsHtml(rows)}
    ${rows.length ? `<div class="tbl-wrap"><table class="stable fu-table"><thead><tr><th>Date</th><th>Odometer</th><th>Miles</th><th>Gallons</th><th>$/gal</th><th>Cost</th><th>MPG</th><th>Notes</th>${shared ? '<th>By</th>' : ''}<th></th></tr></thead><tbody>
      ${[...rows].reverse().map(r => `<tr data-id="${esc(r.x.id)}">
        <td class="name">${esc(fmtDate(r.x.date))}</td><td data-l="Odometer">${r.mi != null ? esc(r.mi.toLocaleString()) : ''}</td><td class="faint" data-l="Miles">${r.miles != null ? esc(r.miles.toLocaleString()) : ''}</td>
        <td data-l="Gallons">${r.gal != null ? esc(String(r.gal)) : ''}${r.x.full ? '' : ' <span class="badge" title="Not filled to the top: counted in the next full tank’s MPG">partial</span>'}</td>
        <td data-l="$/gal">${r.ppg != null && r.cost ? '$' + r.ppg.toFixed(3) : ''}</td><td data-l="Cost">${esc(r.x.cost || '')}</td>
        <td data-l="MPG"><b>${r.mpg != null ? f1(r.mpg) : ''}</b></td>
        <td class="small wide">${esc([r.x.station, r.x.notes].filter(Boolean).join(' · '))}</td>${shared ? `<td class="small">${esc(r.x.by ? youOr(r.x.by) : '')}</td>` : ''}
        <td style="text-align:right;white-space:nowrap">${ro ? '' : '<button class="btn sm" data-a="edit">Edit</button> <button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>'}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small faint">MPG shows on full tanks after the first one. A partial fill counts toward the next full tank. Fuel cost per mile = what you paid after the first fill-up / miles since it.</p>`
    : '<p class="faint">No fill-ups yet. Log each one with the odometer reading: after two full tanks you get MPG and cost per mile, and the car’s odometer stays current.</p>'}
  </div>`;
  drawCharts(el, rows);
  const redraw = () => renderFuel(el, t);
  const f = $('.fu-form', el);
  if (f) {
    bindCalc(f);
    $('[data-a=cancel]', f).onclick = () => { f.reset(); bindCalc(f); $('.fu-add', el).open = false; };
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(f), warn = odoWarn(v.mileage, v.date);
      if (warn && !confirm(warn)) return;
      ws.addFill({ ...v, ...odoFields(v.mileage) });
      bumpMileage(v.mileage);
      const r = fuelRows().find(x => x.x.mileage === v.mileage && x.x.date === v.date);
      toast(r?.mpg != null ? `Fill-up logged: ${f1(r.mpg)} MPG` : 'Fill-up logged');
      redraw();
    };
  }
  $$('tr[data-id]', el).forEach(tr => {
    const x = ws.fill(tr.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, tr);
    if (b('edit')) b('edit').onclick = () => editFill(x, redraw);
    if (b('del')) b('del').onclick = () => { ws.deleteFill(x.id); trashed(x.id, `Fill-up on ${fmtDate(x.date)}`, odoBack(x)); redraw(); };
  });
}
