// wear: brake pads, tire tread and rotors measured over time (owner request 55), with a guess at when they'll need replacing.
// ws.wear = [{ id, kind: 'pads' | 'tires' | 'rotors', set?: 'winter' | 'summer' (tires, when the car swaps them), date, mileage,
// v: { fl, fr, rl, rr } (mm; tread in 32nds of an inch), fresh?: true (new ones just went on), notes, title (for the activity feed), by }].
// Per corner: the wear between the first and the last measurement since new ones went on, in miles, carried on to the limit
// (car.wearLimits = { <kind>: { f, r } }, else LIMIT).
import { $, $$, I, canEdit, car, carChanged, carParts, closeModal, esc, h, ic, openModal, openTab, toast, ws } from '../main.js';
import { fmtDate } from './history.js';
import { tiresOn } from './maint.js';
import { bumpMileage, miOf, milesPerDay, odoBack, odoEdit, odoFields, odoWarn } from './odo.js';
import { localDay } from './projects.js';
import { openShopping } from './shopping.js';
import { trashed } from './trash.js';

const KIND = { pads: ['Brake pads', 'mm', 12], tires: ['Tire tread', '32nds', 11], rotors: ['Rotors', 'mm', null] };
const LIMIT = { pads: { f: 3, r: 3 }, tires: { f: 4, r: 4 }, rotors: { f: null, r: null } };
const CORNER = [['fl', 'Front left'], ['fr', 'Front right'], ['rl', 'Rear left'], ['rr', 'Rear right']];
const PARTS = { pads: ['front-calipers', 'rear-discs', 'rear-drums', 'front-drums'], tires: ['tires'], rotors: ['front-rotors', 'rear-discs'] };
const NEAR = { pads: 1, tires: 1, rotors: 0.5 };
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, '')); return isNaN(n) ? null : n; };
const drums = () => carParts().some(p => p.id === 'rear-drums');
const SETS = { winter: 'winter tires', summer: 'summer tires' };
const swaps = () => ws.schedule.find(x => x.season);
/** what a value is, in words: "7 mm", "6/32"" */
const say = (kind, n) => kind === 'tires' ? `${n}/32″` : `${n} mm`;
export function wearLimit(kind, corner) {
  const side = corner[0], own = num(car.wearLimits?.[kind]?.[side]);
  return own ?? (kind === 'pads' && side === 'r' && drums() ? 1.6 : LIMIT[kind][side]);
}
const keyOf = (x) => x.kind + (x.set ? ':' + x.set : '');
const nameOf = (key) => { const [k, set] = key.split(':'); return KIND[k][0] + (set ? ` · ${SETS[set] || set}` : ''); };
const listOf = (key) => ws.wear.filter(x => KIND[x.kind] && keyOf(x) === key).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (miOf(a.mileage) || 0) - (miOf(b.mileage) || 0));

/** one corner: { now, limit, st: 'none' | 'ok' | 'soon' | 'bad', left (miles, null = can't tell), when (ISO month), was (first value of this set) } */
export function cornerOf(key, corner) {
  const kind = key.split(':')[0], limit = wearLimit(kind, corner), other = corner[0] + (corner[1] === 'l' ? 'r' : 'l');
  let run = [];
  for (const x of listOf(key)) {
    const v = num(x.v?.[corner]);
    if (v == null) { if (x.fresh && num(x.v?.[other]) != null) run = []; continue; }   // new ones on this axle, this side not measured
    if (x.fresh || (run.length && v > run.at(-1).v + NEAR[kind])) run = [];   // new ones went on
    run.push({ v, mi: miOf(x.mileage), date: x.date });
  }
  const last = run.at(-1);
  if (!last) return { now: null, limit, st: 'none', left: null, when: '' };
  const pts = run.filter(p => p.mi != null), a = pts[0], b = pts.at(-1);
  let left = null, when = '';
  if (limit != null && pts.length > 1 && b.mi - a.mi >= 500 && a.v > b.v) {
    const perMi = (a.v - b.v) / (b.mi - a.mi);
    left = Math.round((b.v - limit) / perMi - Math.max(0, (miOf(car.mileage) ?? b.mi) - b.mi));
    const day = milesPerDay();
    if (day && left > 0 && left / day < 3650) when = new Date(Date.now() + (left / day) * 864e5).toISOString().slice(0, 7);
  }
  const st = limit == null ? 'ok' : last.v <= limit || (left != null && left <= 0) ? 'bad' : last.v <= limit * 1.35 || (left != null && left < 3000) ? 'soon' : 'ok';
  return { now: last.v, limit, st, left, when, was: run[0].v, date: last.date, mi: last.mi, n: run.length };
}
const monthText = (m) => new Date(m + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const leftText = (c) => c.left == null ? '' : c.left <= 0 ? 'due now' : `about ${(c.left > 2000 ? Math.round(c.left / 500) * 500 : Math.round(c.left / 100) * 100 || 100).toLocaleString()} mi left${c.when ? `, around ${monthText(c.when)}` : ''}`;
const RANK = { bad: 0, soon: 1, ok: 2, none: 3 };
/** every kind that's been measured with its worst corner, most worn first: [{ key, name, corner, c, text }] */
export function wearList() {
  return [...new Set(ws.wear.filter(x => KIND[x.kind]).map(keyOf))].map(key => {
    const cs = CORNER.map(([k, n]) => ({ corner: n, c: cornerOf(key, k) })).filter(x => x.c.st !== 'none');
    const w = cs.sort((a, b) => RANK[a.c.st] - RANK[b.c.st] || (a.c.left ?? 1e9) - (b.c.left ?? 1e9) || a.c.now - b.c.now)[0];
    return w && { key, name: nameOf(key), corner: w.corner, c: w.c, text: `${w.corner} ${say(key.split(':')[0], w.c.now)}${w.c.st === 'bad' ? ', replace it' : w.c.left != null ? `, ${leftText(w.c)}` : ''}` };
  }).filter(Boolean).sort((a, b) => RANK[a.c.st] - RANK[b.c.st]);
}
export const wearDue = () => wearList().filter(w => w.c.st === 'bad' || w.c.st === 'soon');
/** the kinds a car part is measured by (Part tab) */
export const wearForPart = (part) => Object.keys(PARTS).filter(k => PARTS[k].includes(part));

export function openWear(kind) { openTab({ id: 'wear', type: 'wear', title: 'Wear log' }); if (kind) setTimeout(() => { const f = $('#view-doc .wear-add'); if (f) { f.open = true; const s = $('[name=kind]', f); s.value = kind; s.onchange(); } }, 30); }

function form(x = {}) {
  const sw = swaps(), on = sw && tiresOn(sw);
  const f = h(`<form class="hform wear-form" autocomplete="off"><div class="wear-top">
      <label>What<select class="field" name="kind">${Object.entries(KIND).map(([k, [n]]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${sw || x.set ? `<label data-set>Which set<select class="field" name="set"><option value="">–</option>${Object.entries(SETS).map(([k, n]) => `<option value="${k}" ${(x.id ? x.set : on) === k ? 'selected' : ''}>${n[0].toUpperCase() + n.slice(1)}</option>`).join('')}</select></label>` : ''}
      <label>Date<input class="field" type="date" name="date" required value="${esc(x.date || localDay())}"></label>
      <label>Odometer (mi)<input class="field" name="mileage" inputmode="numeric" value="${esc(x.mileage ?? (miOf(car.mileage) ?? ''))}" placeholder="needed for the estimate"></label></div>
    <div class="wear-in">${CORNER.map(([k, n]) => `<label>${n}<span class="wear-u"><input class="field" name="${k}" inputmode="decimal" value="${esc(x.v?.[k] ?? '')}"><span class="faint" data-u></span></span></label>`).join('')}</div>
    <label class="rl"><input type="checkbox" name="fresh" ${x.fresh ? 'checked' : ''}><span>New ones just went on<span class="small">The estimate starts again for the end of the car you measured.</span></span></label>
    <label class="hfull">Notes<input class="field" name="notes" value="${esc(x.notes || '')}" placeholder="e.g. inner pad is thinner, tread measured in the middle"></label>
    <p class="small faint" data-tip style="margin:0"></p>
    <div class="row" style="justify-content:flex-end;gap:6px"><button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${x.id ? 'Save' : 'Add it'}</button></div></form>`);
  const TIP = { pads: `Pad material only, without the metal plate. New ones are around 10 to 12 mm.${drums() ? ' Rear drum brakes: the shoe lining, about 5 mm when new.' : ''} Leave out a corner you didn't measure.`,
    tires: 'A tread gauge reads 32nds of an inch. No gauge: a quarter upside down in the tread, Washington\'s head just showing = 4/32″. New tires are around 10/32″.',
    rotors: 'Measured with a micrometer. The minimum is stamped on the rotor (MIN TH): set it under Replace at.' };
  f.kind.onchange = () => {
    const k = f.kind.value;
    $$('[data-u]', f).forEach(u => { u.textContent = k === 'tires' ? '/32″' : 'mm'; });
    $('[data-tip]', f).textContent = TIP[k];
    $('[data-set]', f)?.classList.toggle('hidden', k !== 'tires');
  };
  f.kind.onchange();
  return f;
}
/** the form's values, or null (with a message) when they can't be saved */
function read(f, id) {
  const kind = f.kind.value, v = {};
  for (const [k, n] of CORNER) {
    const raw = f[k].value.trim(), x = num(raw);
    if (!raw) continue;
    if (x == null || x > (kind === 'rotors' ? 60 : 40)) { toast(`${n}: ${raw} doesn't look right`); f[k].focus(); return null; }
    v[k] = String(x);
  }
  if (!Object.keys(v).length) { toast('Fill in at least one corner'); return null; }
  const mi = miOf(f.mileage.value), warn = odoWarn(f.mileage.value, f.date.value, id);
  if (warn && !confirm(warn)) return null;
  return { kind, ...(kind === 'tires' && f.set?.value ? { set: f.set.value } : { set: '' }), date: f.date.value, mileage: mi != null ? String(mi) : '', v, fresh: f.fresh.checked, notes: f.notes.value.trim(),
    title: `${KIND[kind][0]}: ${CORNER.filter(([k]) => v[k]).map(([k]) => `${k.toUpperCase()} ${v[k]}`).join(', ')}` };
}
function edit(x, after) {
  openModal('Edit measurement', '<div id="we"></div>', true);
  const f = form(x);
  $('#we').append(f);
  $('[data-a=cancel]', f).onclick = closeModal;
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = read(f, x.id), was = { ...x };
    if (!v) return;
    odoEdit(was, v, (f) => ws.updateWear(x.id, f));
    closeModal();
    after();
  };
}
function editLimits(kind, after) {
  openModal(`Replace at · ${KIND[kind][0]}`, `<form id="wl" autocomplete="off"><p class="small" style="margin:0 0 8px">${kind === 'tires'
    ? 'Tread where you want new tires, in 32nds of an inch. 2/32″ is the legal minimum in most states; wet grip drops off well before that, so Peeg uses 4/32″.'
    : kind === 'pads' ? 'Pad thickness where you want new ones, in mm. Many shops say 3 mm; your manual may say something else.' : 'The minimum thickness stamped on the rotor (MIN TH), in mm.'}</p>
    <div class="care-g"><label>Front<input class="field" name="f" inputmode="decimal" value="${esc(wearLimit(kind, 'fl') ?? '')}"></label><label>Rear<input class="field" name="r" inputmode="decimal" value="${esc(wearLimit(kind, 'rl') ?? '')}"></label></div>
    <div class="row" style="justify-content:flex-end;gap:6px;margin-top:10px"><button type="button" class="btn" id="wl-x">Cancel</button><button class="btn primary">Save</button></div></form>`, true);
  $('#wl-x').onclick = closeModal;
  $('#wl').onsubmit = (e) => {
    e.preventDefault();
    car.wearLimits = { ...(car.wearLimits || {}), [kind]: { f: e.target.f.value.trim(), r: e.target.r.value.trim() } };
    carChanged();
    closeModal();
    after();
  };
}
/** the four corners, laid out like the car seen from above */
function cornersHtml(key) {
  const kind = key.split(':')[0];
  const cs = CORNER.map(([k, n]) => [k, n, cornerOf(key, k)]);
  const full = Math.max(KIND[kind][2] || 0, ...cs.map(([, , c]) => Math.max(c.was || 0, c.now || 0)));
  return `<div class="wear-car">${cs.map(([, n, c]) => {
    if (c.st === 'none') return `<div class="wear-c none"><span class="wear-n">${n}</span><span class="faint">not measured</span></div>`;
    const at = (x) => `${Math.max(0, Math.min(100, (x / full) * 100)).toFixed(1)}%`;
    return `<div class="wear-c st-${c.st}"><span class="wear-n">${n}</span><b>${esc(say(kind, c.now))}</b>
      <span class="wear-bar" title="${esc(c.limit != null ? `Replace at ${say(kind, c.limit)}` : 'No minimum set')}"><i style="width:${at(c.now)}"></i>${c.limit != null ? `<u style="left:${at(c.limit)}"></u>` : ''}</span>
      <span class="small ${c.st === 'ok' ? 'faint' : ''}">${esc(c.st === 'bad' ? 'Time to replace' : leftText(c) || (c.limit == null ? 'Set the minimum below' : c.n > 1 ? 'No wear to go by yet' : 'Measure again later for an estimate'))}</span></div>`; }).join('')}</div>`;
}
export function renderWear(el, t) {
  const ro = !canEdit(), list = wearList(), redraw = () => renderWear(el, t);
  const rows = [...ws.wear].filter(x => KIND[x.kind]).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  el.innerHTML = `<div class="hist wear">
    <h1>Wear log<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small">Measure the pads, tread or rotors now and then. From the second measurement on, Peeg works out how fast they wear and about when they'll be done.</p>
    ${ro ? '' : `<details class="fu-add wear-add" ${rows.length ? '' : 'open'}><summary class="btn primary sm">+ Log a measurement</summary></details>`}
    ${list.map(w => { const kind = w.key.split(':')[0];
      return `<section class="wear-k"><div class="wear-h"><h3>${esc(w.name)}</h3>${w.c.st === 'bad' || w.c.st === 'soon' ? `<span class="mt-st st-${w.c.st === 'bad' ? 'overdue' : 'soon'}">${w.c.st === 'bad' ? 'Replace' : 'Getting low'}</span>` : ''}
        <span class="small faint">last measured ${esc(fmtDate(listOf(w.key).at(-1).date))}</span><span class="spacer"></span>
        ${ro ? '' : `<button class="btn sm" data-lim="${kind}" title="When they count as worn out">Replace at…</button>`}${w.c.st === 'bad' || w.c.st === 'soon' ? `<button class="btn sm" data-buy="${esc(w.key)}">${I.shopping}Add to the list</button>` : ''}</div>
        ${cornersHtml(w.key)}</section>`; }).join('')}
    ${rows.length ? `<div class="tbl-wrap"><table class="stable fu-table wear-table"><thead><tr><th>Date</th><th>Odometer</th><th>What</th>${CORNER.map(([k, n]) => `<th title="${n}">${k.toUpperCase()}</th>`).join('')}<th>Notes</th><th></th></tr></thead><tbody>
      ${rows.map(x => `<tr data-id="${esc(x.id)}"><td>${esc(fmtDate(x.date))}</td><td>${miOf(x.mileage) != null ? esc(miOf(x.mileage).toLocaleString()) : ''}</td><td>${esc(nameOf(keyOf(x)))}${x.fresh ? ' <span class="badge">new</span>' : ''}</td>
        ${CORNER.map(([k]) => `<td>${num(x.v?.[k]) != null ? esc(String(num(x.v[k]))) : '<span class="faint">–</span>'}</td>`).join('')}<td class="small">${esc(x.notes || '')}</td>
        <td style="text-align:right;white-space:nowrap">${ro ? '' : '<button class="btn sm" data-a="edit">Edit</button> <button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>'}</td></tr>`).join('')}</tbody></table></div>
      <p class="small faint">Pads and rotors in mm, tread in 32nds of an inch. The estimate is a straight line through your measurements: city driving, towing or a sticking caliper changes it.</p>`
    : '<p class="faint">Nothing measured yet.</p>'}</div>`;
  const box = $('.wear-add', el);
  if (box) {
    const f = form({ kind: t.kind || 'pads' });
    box.append(f);
    $('[data-a=cancel]', f).onclick = () => { box.open = false; };
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = read(f);
      if (!v) return;
      t.kind = v.kind;
      ws.addWear({ ...v, ...odoFields(v.mileage) });
      bumpMileage(v.mileage);
      toast('Measurement logged');
      redraw();
    };
  }
  $$('[data-lim]', el).forEach(b => b.onclick = () => editLimits(b.dataset.lim, redraw));
  $$('[data-buy]', el).forEach(b => b.onclick = () => {
    const [kind] = b.dataset.buy.split(':'), w = list.find(x => x.key === b.dataset.buy), rear = w.corner.startsWith('Rear');
    const have = carParts().map(p => p.id), part = (kind === 'tires' ? ['tires'] : rear ? ['rear-discs', 'rear-drums'] : kind === 'rotors' ? ['front-rotors'] : ['front-calipers', 'front-drums']).find(p => have.includes(p)) || '';
    openShopping({ view: 'list', prefill: { part, name: kind === 'tires' ? 'Tires' : `${rear ? 'Rear' : 'Front'} ${kind === 'rotors' ? 'brake rotors' : rear && drums() ? 'brake shoes' : 'brake pads'}` } });
  });
  $$('tr[data-id]', el).forEach(tr => {
    const x = ws.wear.find(y => y.id === tr.dataset.id);
    const e = $('[data-a=edit]', tr), d = $('[data-a=del]', tr);
    if (e) e.onclick = () => edit(x, redraw);
    if (d) d.onclick = () => { ws.deleteWear(x.id); const to = odoBack(x); trashed(x.id, `Measurement of ${fmtDate(x.date)}`, to); redraw(); };
  });
}
/** Part tab: the latest numbers for a brake / tire part ('' = this part isn't measured) */
export function wearPanel(box, part) {
  const kinds = wearForPart(part), list = wearList().filter(w => kinds.includes(w.key.split(':')[0]));
  box.innerHTML = `<div class="mlist">${list.map(w => `<div class="mi">${ic('ruler')}${esc(w.name)}<small class="${w.c.st === 'bad' ? 'err' : ''}">${esc(w.text)}</small></div>`).join('')}</div>
    <div class="row" style="margin-top:4px"><button class="btn sm" data-a="log">${list.length ? 'Wear log' : 'Log a measurement'}</button></div>`;
  $$('.mi', box).forEach(m => m.onclick = () => openWear());
  $('[data-a=log]', box).onclick = () => openWear(list.length ? null : kinds[0]);
}
