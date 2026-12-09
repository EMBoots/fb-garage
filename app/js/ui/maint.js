// maint: split out of main.js (owner request 38); shared helpers and state come from main.js
import { $, $$, api, canEdit, ic, car, carChanged, carParts, chip, closeModal, esc, h, manual, openModal, openTab, pname, renderDoc, renderLeft, selectPart, state, toast, ws } from '../main.js';
import { fmtDate, openHistory } from './history.js';
import { partPicker } from './shopping.js';
import { overdue } from './projects.js';
import { trashed } from './trash.js';
import { openSpending } from './spending.js';
import { serviceRecordDialog } from './records.js';
import { openNotify } from './notify.js';

// ================================================================ maintenance schedule (owner request 37)
// Items repeat every N miles and / or M months; the newest done history entry that counts for an item (`sched: [id]`) is its
// "last done" (else the item's `start`, for work done before anyone logged it). Due = last + interval, against car.mileage / today.
const numOf = (v) => { const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10); return isNaN(n) ? null : n; };
// typical intervals (older cars, normal driving); the page says to check the manual
const SCHED_PRESETS = [
  ['Oil & filter change', 5000, 6, 'oil-system'], ['Tire rotation', 7500, 6, 'tires'], ['Brake inspection', 12000, 12, 'front-calipers'],
  ['Engine air filter', 15000, 12, 'air-cleaner'], ['Cabin air filter', 15000, 12, 'blower-motor'], ['Wiper blades', '', 12, 'cowl-wipers'],
  ['Battery test & terminals', '', 12, 'battery'], ['Brake fluid flush', '', 24, 'master-cylinder'], ['Coolant flush', 30000, 24, 'radiator'],
  ['Transmission fluid & filter', 30000, 24, 'transmission'], ['Transmission fluid & filter', 30000, 24, 'transaxle'],
  ['Differential fluid', 30000, '', 'rear-axle'], ['Spark plugs', 30000, '', 'spark-plugs'], ['Fuel filter', 30000, 24, 'fuel-filter'],
  ['Serpentine belt', 60000, 60, 'serpentine-belt'], ['Alignment check', 12000, 12, 'alignment'], ['Power steering fluid', 30000, 24, 'power-steering-pump'],
];
export const SCHED_ST = { overdue: 'Overdue', soon: 'Due soon', unknown: 'Not logged yet', ok: 'OK' };
const SCHED_RANK = { overdue: 0, soon: 1, unknown: 2, ok: 3 };
function schedStatus(x) {
  const done = ws.schedDone(x.id)[0];
  const last = done ? { date: done.date || '', mileage: numOf(done.mileage), entry: done.id }
    : x.start && (x.start.date || x.start.mileage) ? { date: x.start.date || '', mileage: numOf(x.start.mileage) } : null;
  const odo = numOf(car.mileage), miles = numOf(x.miles), months = numOf(x.months);
  let dueMiles = null, dueDate = null, leftMi = null, leftDays = null;
  if (last && miles && last.mileage != null) { dueMiles = last.mileage + miles; if (odo != null) leftMi = dueMiles - odo; }
  if (last && months && last.date) {
    const d = new Date(last.date + 'T12:00:00');
    d.setMonth(d.getMonth() + months);
    dueDate = d.toISOString().slice(0, 10);
    leftDays = Math.round((d - new Date()) / 864e5);
  }
  const soonMi = miles ? Math.max(300, Math.round(miles * 0.1)) : 0;
  const st = !last || (dueMiles == null && dueDate == null) ? 'unknown'
    : (leftMi != null && leftMi < 0) || (leftDays != null && leftDays < 0) ? 'overdue'
    : (leftMi != null && leftMi <= soonMi) || (leftDays != null && leftDays <= 30) ? 'soon' : 'ok';
  return { last, dueMiles, dueDate, leftMi, leftDays, st };
}
export function dueText(s) {
  if (s.st === 'unknown') return s.last ? 'Set how often' : 'Log when it was last done';
  // whichever comes first: once either side is past, only the late part is said ("333 days late", not "in 6,588 mi or 333 days late")
  const out = [], late = [];
  if (s.leftMi != null) (s.leftMi < 0 ? late : out).push(s.leftMi < 0 ? `${(-s.leftMi).toLocaleString()} mi over` : `in ${s.leftMi.toLocaleString()} mi`);
  else if (s.dueMiles != null) out.push(`at ${s.dueMiles.toLocaleString()} mi`);
  if (s.leftDays != null) (s.leftDays < 0 ? late : out).push(s.leftDays < 0 ? `${-s.leftDays} day${s.leftDays === -1 ? '' : 's'} late` : s.leftDays < 60 ? `in ${s.leftDays} day${s.leftDays === 1 ? '' : 's'}` : `in ${Math.round(s.leftDays / 30.4)} months`);
  return late.length ? late.join(' and ') : out.join(' or ');
}
const everyText = (x) => [numOf(x.miles) ? `${numOf(x.miles).toLocaleString()} mi` : '', numOf(x.months) ? `${numOf(x.months)} mo` : ''].filter(Boolean).join(' / ') || '—';
/** schedule items with their status, most urgent first */
export function schedList() {
  return ws.schedule.map(x => ({ x, s: schedStatus(x) }))
    .sort((a, b) => SCHED_RANK[a.s.st] - SCHED_RANK[b.s.st] || (a.s.leftMi ?? 1e9) - (b.s.leftMi ?? 1e9) || (a.s.leftDays ?? 1e9) - (b.s.leftDays ?? 1e9));
}
export const schedDue = () => schedList().filter(r => r.s.st === 'overdue' || r.s.st === 'soon');

// ---- Discord reminders per item (request 43): `DC.v` = { setUp, linked, mode, on: [item ids], shared } for the open car (notify.watch_view);
// `shared` (request 44) = the car's shared thread { on, can, channel, by, made, people: [{ user, name, linked, on, me }], error }
const DC = { car: null, v: null, loading: false };
const dcOn = () => DC.v && DC.v.linked && DC.v.mode !== 'off';
async function loadDc(force) {
  if (DC.loading || (!force && DC.car === car.id)) return;
  DC.loading = true;
  const id = car.id;
  try { DC.v = await api('/api/notify/watch?car=' + encodeURIComponent(id)); } catch { DC.v = null; }
  DC.car = id;
  DC.loading = false;
  if (id === car.id) refreshMaint();
}
const draftOf = (x) => ({ title: x.title, miles: x.miles, months: x.months, notes: x.notes, start: x.start });
/** turn reminders for one item on / off; the server sends a confirmation when it's turned on */
async function setDc(x, on, quiet) {
  try {
    const r = await api('/api/notify/watch', { method: 'PUT', body: { car: car.id, item: x.id, on, draft: draftOf(x) } });
    if (DC.v) DC.v.on = r.on;
    if (r.error) toast(`Reminders on for “${x.title}”, but the confirmation didn't go through: ${r.error}`);
    else if (!quiet || r.sent) toast(on ? `Discord reminders on for “${x.title}”${r.sent ? ' (confirmation sent)' : ''}` : `No more Discord reminders for “${x.title}”`);
  } catch (e) { toast(e.message); }
  refreshMaint();
}
async function sendExample(x, btn) {
  const was = btn.innerHTML;
  btn.disabled = true; btn.textContent = 'Sending…';
  try { const r = await api('/api/notify/example', { method: 'POST', body: { car: car.id, item: x.id || '', draft: draftOf(x) } }); toast(`Sent an example to ${r.where}`); }
  catch (e) { toast(e.message); }
  btn.disabled = false; btn.innerHTML = was;
}
/** the car's shared Discord thread (request 44): one thread for everyone with the car, tagging whoever has the item's bell on */
async function setShared(on, btn) {
  if (!on && !confirm('Turn the shared thread off? Reminders for this car go back to each person\'s own DM or thread.')) return;
  btn.disabled = true;
  try {
    const r = await api('/api/notify/shared', { method: 'PUT', body: { car: car.id, on } });
    toast(r.error ? `Shared thread ${on ? 'on' : 'off'}, but Discord said: ${r.error}` : on ? 'Shared thread on: the bot said hi in it and tagged everyone' : 'Shared thread off');
  } catch (e) { toast(e.message); }
  loadDc(true);
}
function sharedHtml(dc) {
  const s = dc.shared;
  if (!s || (!s.on && s.people.length < 2)) return '';
  const names = (l) => l.map(p => p.me ? 'you' : esc(p.name)).join(', ');
  const inIt = s.people.filter(p => p.on), out = s.people.filter(p => !p.on);
  if (s.on) return `<div class="mt-share on">${ic('people')}<span><b>Shared Discord thread.</b> This car's reminders go in one thread for ${inIt.length ? names(inIt) : 'nobody yet'}
      and tag whoever has the item's bell on${s.by ? ` (turned on by ${esc(s.by)})` : ''}.${out.length ? ` <span class="faint">Not in it (Discord reminders off or not linked): ${names(out)}.</span>` : ''}
      ${s.error ? `<span class="err">${esc(s.error)}</span>` : ''}</span>${s.can ? '<button class="btn sm" data-sh="0">Turn off</button>' : ''}</div>`;
  if (!s.can) return '';
  const why = !dc.linked ? 'Link Discord first (your name › Notifications…)' : !s.channel ? 'An admin hasn\'t picked the alerts channel yet' : '';
  return `<div class="mt-share">${ic('people')}<span>Shared with ${names(s.people.filter(p => !p.me))}. <span class="faint">Make one Discord thread for everyone with the car:
      its reminders tag whoever has that item's bell on, instead of going out separately.</span></span>
    <button class="btn sm" data-sh="1" ${why ? `disabled title="${esc(why)}"` : ''}>Make a shared thread</button></div>`;
}
const dcHint = () => !DC.v?.linked ? 'Link Discord first (your name › Notifications…)' : DC.v.mode === 'off' ? 'Your Discord reminders are off (your name › Notifications…)' : '';
export function openMaint() { openTab({ id: 'maint', type: 'maint', title: 'Maintenance' }); }
function logSched(x) {
  openHistory({ draft: { title: x.title, kind: 'maintenance', parts: x.part ? [x.part] : [], mileage: car.mileage || '', sched: [x.id] } });
}
function schedForm(x = {}) {
  const f = h(`<form class="hform" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">What<input class="field" name="title" required value="${esc(x.title || '')}" placeholder="e.g. Oil & filter change"></label>
      <label>Every … miles<input class="field" name="miles" inputmode="numeric" value="${esc(x.miles ?? '')}" placeholder="e.g. 5000"></label>
      <label>Every … months<input class="field" name="months" inputmode="numeric" value="${esc(x.months ?? '')}" placeholder="e.g. 6"></label>
      <label style="grid-column:span 2">Car part<span id="sf-part"></span></label>
      <label>Last done (before logging)<input class="field" name="sdate" type="date" value="${esc(x.start?.date || '')}"></label>
      <label>at mileage<input class="field" name="smiles" inputmode="numeric" value="${esc(x.start?.mileage || '')}"></label>
    </div>
    <label class="hfull">Notes<textarea class="field" name="notes" rows="2" placeholder="Oil type and amount, filter part number…">${esc(x.notes || '')}</textarea></label>
    ${DC.v?.setUp ? `<div class="sf-dc"><label class="rl"><input type="checkbox" name="dc" ${dcOn() ? '' : 'disabled'} ${(x.id ? DC.v.on.includes(x.id) : dcOn()) ? 'checked' : ''}><span>${ic('bell')}${DC.v.shared?.on ? 'Tag me in the car\'s shared Discord thread' : 'Remind me on Discord'}
        <span class="small">${dcOn() ? 'A ping when it\'s due soon, again when it\'s overdue. Turning it on sends a confirmation.' : esc(dcHint())}</span></span></label>
      <button type="button" class="btn sm" data-a="example" ${dcOn() ? '' : 'disabled'} title="Sends you what this item's reminder looks like (its buttons greyed out)">Send an example</button></div>` : ''}
    <p class="small faint" style="margin:0">Logging the job in the service history (<b>Log done</b>) resets it. <b>Last done (before logging)</b> is for work done before you kept records here.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${x.id ? 'Save' : 'Add'}</button></div></form>`);
  const pp = partPicker({ value: x.part || '', placeholder: 'Car part (optional)' });
  $('#sf-part', f).append(pp);
  f.read = () => ({ title: f.title.value.trim(), miles: numOf(f.miles.value) ?? '', months: numOf(f.months.value) ?? '', part: pp.value || null, notes: f.notes.value.trim(),
    start: f.sdate.value || numOf(f.smiles.value) != null ? { date: f.sdate.value, mileage: numOf(f.smiles.value) ?? '' } : null });
  return f;
}
function editSched(x) {
  openModal(x.id ? 'Edit maintenance item' : 'Add maintenance item', '<div id="sf"></div>');
  const f = schedForm(x);
  $('#sf').append(f);
  $('[data-a=cancel]', f).onclick = closeModal;
  const ex = $('[data-a=example]', f);
  if (ex) ex.onclick = () => { const v = f.read(); sendExample({ ...v, id: x.id, title: v.title || 'Maintenance' }, ex); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = f.read();
    if (!v.title) return;
    const it = x.id ? (ws.updateSched(x.id, v), ws.schedItem(x.id)) : ws.addSched(v);
    closeModal();
    refreshMaint();
    if (f.dc && !f.dc.disabled && it && f.dc.checked !== DC.v.on.includes(it.id)) setDc(it, f.dc.checked);
  };
}
function refreshMaint() {
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur && ['maint', 'history'].includes(cur.type)) renderDoc(cur);
  if (state.left === 'history') renderLeft();
}
export function renderMaint(el, t) {
  loadDc();
  const rows = schedList(), ro = !canEdit();
  const dc = DC.car === car.id && DC.v?.setUp ? DC.v : null;
  const n = (st) => rows.filter(r => r.s.st === st).length;
  const have = new Set(ws.schedule.map(x => x.title.toLowerCase()));
  const parts = new Set(carParts().map(p => p.id));
  const presets = SCHED_PRESETS.filter(([title, , , part]) => !have.has(title.toLowerCase()) && (!part || parts.has(part)))
    .filter(([title], i, a) => a.findIndex(y => y[0] === title) === i);
  el.innerHTML = `<div class="hist maint">
    <div class="row mt-top"><h1>Maintenance schedule · ${esc(car.name)}</h1><span class="spacer"></span>
      <button class="btn sm" id="mt-spend">${ic('coin')}Spending report</button>
      <button class="btn sm" id="mt-rec" title="The whole service history as one document to print or save as PDF">${ic('page')}Service record (print / PDF)…</button></div>
    <div class="shop-summary">
      <div class="stat ${n('overdue') ? 'mt-bad' : ''}"><b>${n('overdue')}</b><span>overdue</span></div>
      <div class="stat ${n('soon') ? 'mt-warn' : ''}"><b>${n('soon')}</b><span>due soon</span></div>
      <div class="stat"><b>${n('ok')}</b><span>OK</span></div>
      <div class="stat"><b>${n('unknown')}</b><span>not logged yet</span></div>
      ${dc ? `<div class="stat mt-dc">${dc.linked ? `<b>${dc.mode === 'off' ? 'off' : `${rows.filter(r => dc.on.includes(r.x.id)).length} of ${rows.length}`}</b><span>${dc.mode === 'off' ? 'Discord reminders · ' : 'on Discord · '}<a href="#" id="mt-nt">settings</a></span>`
        : `<b>${ic('bell')}</b><span><a href="#" id="mt-nt">Get reminders on Discord</a></span>`}</div>` : ''}
      <form class="stat mt-odo" id="mt-odo"><b><input class="field" name="odo" inputmode="numeric" value="${esc(numOf(car.mileage) != null ? numOf(car.mileage).toLocaleString() : '')}" placeholder="—" ${ro ? 'disabled' : ''}></b><span>odometer (mi) · Enter to save</span></form>
    </div>
    ${dc ? sharedHtml(dc) : ''}
    ${rows.length ? `<div class="tbl-wrap"><table class="stable mt-table"><thead><tr><th>Item</th><th>Every</th><th>Last done</th><th>Next due</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(({ x, s }) => `<tr data-id="${esc(x.id)}">
      <td class="name"><b style="font-weight:500">${esc(x.title)}</b>${x.part ? ` <a href="#" class="chip-x part" data-p="${esc(x.part)}" style="padding-right:7px">${esc(pname(x.part))}</a>` : ''}${x.notes ? `<div class="small faint">${esc(x.notes)}</div>` : ''}</td>
      <td class="small" data-l="Every">${esc(everyText(x))}</td>
      <td class="small" data-l="Last done">${s.last ? `${s.last.date ? esc(fmtDate(s.last.date)) : ''}${s.last.mileage != null ? `<div class="faint">${esc(s.last.mileage.toLocaleString())} mi</div>` : ''}${s.last.entry ? `<a href="#" data-h="${esc(s.last.entry)}" class="small">in history ›</a>` : '<div class="faint">before logging</div>'}` : '<span class="faint">—</span>'}</td>
      <td class="small" data-l="Next due">${s.dueDate ? esc(fmtDate(s.dueDate)) : ''}${s.dueMiles != null ? `<div class="faint">${esc(s.dueMiles.toLocaleString())} mi</div>` : ''}<div>${esc(dueText(s))}</div></td>
      <td><span class="mt-st st-${esc(s.st)}">${esc(SCHED_ST[s.st])}</span></td>
      <td style="text-align:right;white-space:nowrap">${dc?.linked ? `<button class="btn sm mt-bell${dc.on.includes(x.id) ? ' on' : ''}" data-a="dc" ${dc.mode === 'off' ? 'disabled' : ''} title="${dc.mode === 'off' ? esc(dcHint()) : dc.shared?.on ? (dc.on.includes(x.id) ? 'You get tagged in the shared thread: click to stop' : 'Tag me in the shared thread when it\'s due') : dc.on.includes(x.id) ? 'Discord reminders on: click to turn them off' : 'Remind me on Discord'}">${ic('bell')}</button> ` : ''}${ro ? '' : `<button class="btn sm primary" data-a="log">Log done</button> <button class="btn sm" data-a="edit">Edit</button> <button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>`}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="faint">Nothing scheduled yet. Add the jobs you repeat, or start from the common ones below.</p>'}
    ${ro ? '' : `<div class="row" style="margin-top:10px"><button class="btn primary sm" id="mt-add">+ Add an item</button></div>
    ${presets.length ? `<div class="mt-presets"><div class="small" style="margin:12px 0 5px">Common items (typical intervals for normal driving: check your owner's manual or the service manual's maintenance schedule)</div>
      <div class="chips">${presets.map(([title, mi, mo, part], i) => `<button class="btn sm" data-pre="${i}">+ ${esc(title)} <span class="faint">${esc(everyText({ miles: mi, months: mo }))}</span></button>`).join('')}</div></div>` : ''}`}
  </div>`;
  $('#mt-spend', el).onclick = openSpending;
  $('#mt-rec', el).onclick = serviceRecordDialog;
  const odo = $('#mt-odo', el);
  odo.onsubmit = (e) => {
    e.preventDefault();
    const v = numOf(odo.odo.value);
    if (v == null) return;
    car.mileage = String(v);
    carChanged();
    renderMaint(el, t);
    toast(`Odometer: ${v.toLocaleString()} mi`);
  };
  $$('tr[data-id]', el).forEach(tr => {
    const x = ws.schedItem(tr.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, tr);
    if (b('log')) b('log').onclick = () => logSched(x);
    if (b('dc')) b('dc').onclick = () => setDc(x, !DC.v.on.includes(x.id));
    if (b('edit')) b('edit').onclick = () => editSched(x);
    if (b('del')) b('del').onclick = () => { ws.deleteSched(x.id); renderMaint(el, t); trashed(x.id, `“${x.title}”`); };
  });
  $$('[data-h]', el).forEach(a => a.onclick = (e) => { e.preventDefault(); openHistory({ focus: a.dataset.h }); });
  $$('[data-p]', el).forEach(a => a.onclick = (e) => { e.preventDefault(); selectPart(a.dataset.p, { focus: true }); });
  const nt = $('#mt-nt', el);
  if (nt) nt.onclick = (e) => { e.preventDefault(); openNotify(() => loadDc(true)); };
  $$('[data-sh]', el).forEach(b => b.onclick = () => setShared(b.dataset.sh === '1', b));
  if (ro) return;
  $('#mt-add', el).onclick = () => editSched({});
  $$('[data-pre]', el).forEach(b => b.onclick = () => {
    const [title, miles, months, part] = presets[+b.dataset.pre];
    const it = ws.addSched({ title, miles, months, part: parts.has(part) ? part : null });
    renderMaint(el, t);
    if (dcOn()) setDc(it, true, true);   // new items are on, like ones made with the form
  });
}
