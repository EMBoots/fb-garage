// history: split out of main.js (owner request 38); shared helpers and state come from main.js
import { parseReport, preparePhoto, readDocument } from '../scan.js';
import { $, $$, I, api, buyerSel, canEdit, car, carParts, carPeople, chip, debounce, esc, fmtMoney, h, ic, me, money, openTab, pname, renderDoc, selectPart, spentSplit, state, store, toast, ws, youOr } from '../main.js';
import { serviceRecordDialog } from './records.js';
import { openChecklist } from './checklists.js';
import { SCHED_ST, dueText, openMaint, schedDue } from './maint.js';
import { partPicker } from './shopping.js';
import { localDay, openProject } from './projects.js';
import { setRecall } from './recalls.js';
import { bumpMileage, odoBack, odoEdit, odoFields, odoWarn } from './odo.js';
import { trashed } from './trash.js';
import { milesOf } from '../num.js';
import { itemAmount, jobMoney } from '../workspace.js';

/** a cost as typed ("$64", "186.4") shown as money ("$64.00"); anything with words in it stays as typed */
export const costText = (c) => /^\s*\$?\s*[\d,]+(\.\d+)?\s*$/.test(c || '') ? fmtMoney(money(c)) : (c || '');
/** a job's cost as shown: as typed, or with shopping-list items linked to it the whole job, counted once (jobMoney) */
export function jobCostText(e) {
  if (!(e.shop || []).length) return costText(e.cost);
  const m = jobMoney(e, ws.shopping);
  return m.items.length ? fmtMoney(m.total) : costText(e.cost);
}
/** the shopping-list items a job used, on its card */
function shopLine(e) {
  const items = (e.shop || []).map(id => ws.shopping.find(s => s.id === id)).filter(Boolean);
  if (!items.length) return '';
  const m = jobMoney(e, ws.shopping);
  return `<div class="h-shop small">${ic('shopping')}From your list: ${items.map(s => `${esc(s.name || 'item')}${s.status === 'need' ? ' <span class="faint">(to buy)</span>' : ''}`).join(', ')}${m.parts ? ` <span class="faint">· ${esc(fmtMoney(m.parts))} of parts ${e.shopIn === false ? 'on top of the cost' : 'in the cost'}, counted once</span>` : ''}</div>`;
}

// ================================================================ service history
export const BY = { me: 'Me', shop: 'Shop', dealer: 'Dealer', 'previous-owner': 'Previous owner', other: 'Other' };
export const KIND = { maintenance: 'Maintenance', repair: 'Repair', upgrade: 'Upgrade / mod', inspection: 'Inspection', project: 'Project', other: 'Other' };
export const STATUS = { done: 'Done', 'in-progress': 'In progress', planned: 'Planned' };
export const fmtMiles = (m) => { const n = milesOf(m); return n == null ? '' : n.toLocaleString() + ' mi'; };
export const fmtDate = (d) => { if (!d) return 'no date'; const [y, m, dd] = d.split('-'); return new Date(+y, (+m || 1) - 1, +dd || 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: dd ? 'numeric' : undefined }); };
export const fmtStamp = (iso) => new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function openHistory(opts = {}) {
  openTab({ id: 'history', type: 'history', title: 'Service history' });
  const t = state.tabs.find(x => x.id === 'history');
  t.draft = opts.draft || null;
  t.focus = opts.focus || null;
  if ('q' in opts) t.q = opts.q;
  renderDoc(t);
}

export function leftHistory(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter jobs, shops, notes…" value="${esc(q)}"><button class="btn primary sm" id="hn">+ Log</button></div></div>
    <div class="lp-body"><div id="hdue"></div><div id="hlist"></div></div>`;
  $('#hn', el).onclick = () => openHistory({ draft: { parts: state.part ? [state.part] : [] } });
  const due = schedDue();
  const dueBox = $('#hdue', el);
  dueBox.innerHTML = `<div class="grp-h">${I.maint} Maintenance${due.length ? ` <span class="mt-count">${due.length} due</span>` : ''}</div>${due.slice(0, 5).map(({ x, s }) => `<div class="li li-col" data-sched="${esc(x.id)}"><span>${esc(x.title)} <span class="mt-st st-${esc(s.st)}">${esc(SCHED_ST[s.st])}</span></span><span class="sub">${esc(dueText(s))}</span></div>`).join('')}
    <div class="li li-col" data-sched=""><span class="sub">${ws.schedule.length ? `All ${ws.schedule.length} items ›` : 'Set up a maintenance schedule ›'}</span></div>`;
  $$('[data-sched]', dueBox).forEach(r => r.onclick = openMaint);
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#hlist', el);
    list.innerHTML = '';
    const items = ws.historySorted().filter(e => historyHit(e, f));
    if (!items.length) list.innerHTML = `<div class="empty">${ws.history.length ? 'Nothing matches.' : 'No history yet. Log past work from shops or previous owners (receipts, Carfax, records in the glovebox) and your own jobs as you do them.'}</div>`;
    let year = null;
    for (const e of items) {
      const y = (e.date || '').slice(0, 4) || 'Undated';
      if (y !== year) { list.append(h(`<div class="grp-h">${esc(y)}</div>`)); year = y; }
      const row = h(`<div class="li li-col"><span><span class="hdot ${esc(e.by)}"></span>${esc(e.title || '(untitled job)')}${e.status !== 'done' ? ` <span class="badge">${esc(STATUS[e.status])}</span>` : ''}</span>
        <span class="sub">${esc(fmtDate(e.date))}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · ${esc(BY[e.by] || e.by)}${e.who ? ' (' + esc(e.who) + ')' : ''}${jobCostText(e) ? ' · ' + esc(jobCostText(e)) : ''}</span></div>`);
      row.onclick = () => openHistory({ focus: e.id });
      list.append(row);
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

export function partHistory(box, pid) {
  const items = ws.historySorted().filter(e => e.parts?.includes(pid));
  box.innerHTML = '';
  if (items.length) {
    const last = items.find(e => e.status === 'done');
    if (last) box.append(h(`<div class="small" style="margin-bottom:4px">Last done <b style="color:var(--text)">${esc(fmtDate(last.date))}</b>${last.mileage ? ' at ' + esc(fmtMiles(last.mileage)) : ''}${car.mileage && last.mileage ? ` (${(parseInt(String(car.mileage).replace(/\D/g, ''), 10) - parseInt(String(last.mileage).replace(/\D/g, ''), 10)).toLocaleString()} mi ago)` : ''}</div>`));
    const list = h(`<div class="mlist"></div>`);
    items.slice(0, 8).forEach(e => {
      const r = h(`<div class="mi"><span class="hdot ${esc(e.by)}"></span>${esc(e.title)}<small>${esc(fmtDate(e.date))}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · ${esc(BY[e.by])}${e.who ? ' (' + esc(e.who) + ')' : ''}${e.status !== 'done' ? ' · ' + esc(STATUS[e.status]) : ''}</small></div>`);
      r.onclick = () => openHistory({ focus: e.id });
      list.append(r);
    });
    box.append(list);
  } else box.append(h(`<div class="empty" style="padding:2px 2px 6px">No service logged for this part.</div>`));
  const b = h(`<div class="row"><button class="btn sm">+ Log a job on ${esc(pname(pid))}</button></div>`);
  $('button', b).onclick = () => openHistory({ draft: { parts: [pid], title: pname(pid) + ' – ' } });
  box.append(b);
}

// ---------------------------------------------------------------- service report files: photos / PDFs stored on the server
// (data/cars/<car>/files), their text read in the browser (scan.js) and kept on the history entry as `docs` so it's searchable:
// docs = [{ id, thumb (preview file id), view (JPEG copy of a HEIC photo, opened instead of it), name, type, size, kind, pages, text, scanned, note }]
// kind 'photo' = a job / part photo (attached as is, nothing read); otherwise (no kind) a scanned report
export const fileUrl = (id, carId = car.id) => `/api/cars/${encodeURIComponent(carId)}/files/${encodeURIComponent(id)}`;
export async function uploadFile(blob, name, carId = car.id) {
  const r = await fetch(`/api/cars/${encodeURIComponent(carId)}/files?name=${encodeURIComponent(name || 'scan')}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `upload failed (HTTP ${r.status})`);
  return j;
}
/** delete stored files of these docs (originals and previews) */
export const dropFiles = (docs, carId = car.id) => (docs || []).forEach(d => [d.id, d.thumb, d.view].filter(Boolean).forEach(id => fetch(fileUrl(id, carId), { method: 'DELETE' }).catch(() => {})));
/** store the preview and the JPEG copy (HEIC) made for file f → { thumb, view } file ids */
async function storeExtras(f, made, pre, status, carId = car.id) {
  let thumb = null, view = null;
  if (made.thumb) { try { thumb = (await uploadFile(made.thumb, `preview of ${f.name}.jpg`, carId)).id; } catch { /* no preview */ } }
  if (made.copy) { status(`${pre}: saving a JPEG copy…`); try { view = (await uploadFile(made.copy, f.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg', carId)).id; } catch { /* the original still opens in Safari */ } }
  return { thumb, view };
}
const filePrefix = (files, i, f) => (files.length > 1 ? `${i + 1} of ${files.length} · ${f.name}` : f.name);
/** store photos / PDFs of reports and read their text; status(text) shows progress. → docs */
async function scanFiles(files, status) {
  const docs = [], carId = car.id;   // reading takes a while: somebody may open another car meanwhile
  for (const [i, f] of [...files].entries()) {
    const pre = filePrefix(files, i, f);
    status(`${pre}: uploading…`);
    const meta = await uploadFile(f, f.name, carId);   // the original first: it's kept even if reading it fails
    let read = { pages: [''], thumb: null, note: '' };
    try { read = await readDocument(f, (m) => status(`${pre} · ${m}`)); } catch (e) { read.note = `Couldn't read its text (${e.message || e}).`; }
    docs.push({ id: meta.id, ...(await storeExtras(f, read, pre, status, carId)), name: meta.name, type: meta.type, size: meta.size, pages: read.pages.length,
      text: read.pages.join('\n\n— next page —\n\n').slice(0, 60000), scanned: new Date().toISOString(), note: read.note || '' });
  }
  return docs;
}
/** store job / part photos as they are (nothing is read, no fields change). → docs */
export async function addPhotos(files, status) {
  const docs = [], carId = car.id;   // somebody may open another car while it uploads
  for (const [i, f] of [...files].entries()) {
    const pre = filePrefix(files, i, f);
    status(`${pre}: uploading…`);
    const meta = await uploadFile(f, f.name, carId);
    let made = { thumb: null, copy: null, note: '' };
    try { made = await preparePhoto(f, (m) => status(`${pre} · ${m}`)); } catch { /* attached without a preview */ }
    docs.push({ id: meta.id, ...(await storeExtras(f, made, pre, status, carId)), name: meta.name, type: meta.type, size: meta.size, kind: 'photo',
      added: new Date().toISOString(), note: made.note || '' });
  }
  return docs;
}
/** does entry e match every word of the search q (title, shop, notes, parts, scanned text…)? */
export function historyHit(e, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [e.title, e.who, e.notes, e.cost, e.mileage, BY[e.by], KIND[e.kind], ...(e.parts || []).map(pname), ...(e.shop || []).map(id => ws.shopping.find(s => s.id === id)?.name || ''), ...(e.docs || []).map(d => d.name + ' ' + (d.text || ''))].join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}
/** escaped text with the search words highlighted */
function markText(text, q) {
  const words = String(q || '').split(/\s+/).filter(w => w.length > 1).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // marked first, escaped after: "amp" must not match inside an "&amp;"
  return words.length ? String(text ?? '').split(new RegExp(`(${words.join('|')})`, 'gi')).map((x, i) => (i % 2 ? `<mark>${esc(x)}</mark>` : esc(x))).join('') : esc(text);
}
/** a few words of scanned text around the first search hit (for search results) */
export function docSnippet(e, q) {
  const ql = String(q || '').toLowerCase();
  for (const d of e.docs || []) {
    const i = (d.text || '').toLowerCase().indexOf(ql);
    if (i >= 0) return '…' + d.text.slice(Math.max(0, i - 30), i + ql.length + 40).replace(/\s+/g, ' ') + '…';
  }
  return '';
}
const docLinks = (docs) => `<div class="h-docs">${docs.map(d => `<a class="h-doc${d.kind === 'photo' ? ' photo' : ''}" href="${fileUrl(d.view || d.id)}" target="_blank" rel="noopener" title="Open ${esc(d.name)}${d.view ? ' (as JPEG; the original HEIC is kept too)' : ''}">${d.thumb ? `<img src="${fileUrl(d.thumb)}" alt="" loading="lazy">` : `<span class="h-doc-ic">${d.type === 'application/pdf' ? 'PDF' : 'IMG'}</span>`}<span class="h-doc-n">${esc(d.name)}</span></a>`).join('')}</div>`;

function historyForm(e, { onSave, onCancel }) {
  const isNew = !e.id;
  const f = h(`<form class="hform" autocomplete="off">
    ${e.scanned && isNew ? `<div class="h-scan-note">Filled in from the scan. Check the fields before saving: the reading isn't perfect. The full text stays with the entry (under Reports &amp; photos) and is searchable.${(e.scanNotes || []).length ? '<br>' + e.scanNotes.map(esc).join('<br>') : ''}</div>` : ''}
    <div class="hgrid">
      <label>What was done<input class="field" name="title" required value="${esc(e.title || '')}" placeholder="e.g. Replaced front brake pads and rotors"></label>
      <label>Date<input class="field" name="date" type="date" value="${esc(e.date || localDay())}"></label>
      <label>Time<input class="field" name="time" type="time" value="${esc(e.time || '')}"></label>
      <label>Mileage<input class="field" name="mileage" inputmode="numeric" value="${esc(e.mileage || '')}" placeholder="${esc(car.mileage || 'odometer')}"></label>
      <label>Done by<select class="field" name="by">${Object.entries(BY).map(([k, v]) => `<option value="${k}" ${(e.by || 'me') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Shop / person<input class="field" name="who" value="${esc(e.who || '')}" placeholder="e.g. Midas on 5th, Grandpa Joe"></label>
      <label>Type<select class="field" name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${(e.kind || 'repair') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Status<select class="field" name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${(e.status || 'done') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Finished<input class="field" name="end" type="date" value="${esc(e.end || '')}" title="For projects that took several days"></label>
      <label>Cost<input class="field" name="cost" value="${esc(e.cost || '')}" placeholder="$"></label>
      ${carPeople().length ? `<label>Paid by${buyerSel(e.id || 'buyer' in e ? e.buyer || '' : e.by === 'previous-owner' ? '' : me.user, 'class="field" name="buyer"')}</label>` : ''}
    </div>
    <div class="hfull hlab">Parts<span class="chips" id="hparts"></span></div>
    <div class="hfull hlab" title="Parts, tools and supplies from this car's shopping list that went into this job: their money is counted once in every total, not again with the job's cost. Once the job is done its parts are marked fitted">From your list<span class="chips" id="hshop"></span></div>
    <div class="hfull hshop-x" id="hshop-x"></div>
    ${ws.schedule.length ? `<div class="hfull hlab" title="Ticked items count as done on this date / mileage (Quick items › Maintenance schedule)">Counts as<span class="chips" id="hsched">${ws.schedule.map(x => `<label class="chip-x mt-chip"><input type="checkbox" value="${esc(x.id)}" ${(e.sched || []).includes(x.id) ? 'checked' : ''}> ${esc(x.title)}</label>`).join('')}</span></div>` : ''}
    <label class="hfull">Notes<textarea class="field" name="notes" data-size="h-notes" rows="3" placeholder="Parts used, torque specs, what you found, receipt / invoice #…">${esc(e.notes || '')}</textarea></label>
    <div class="hfull h-files">Reports &amp; photos<div id="hdocs"></div>
      <div class="row"><label class="btn sm" title="An invoice, receipt or inspection sheet (photo or PDF): its text is read, fills in the empty fields and is kept with the job so you can search it">${I.doc} Scan a report<input type="file" accept="image/*,.heic,.heif,application/pdf" multiple hidden id="hfile"></label><label class="btn sm" title="Pictures of the job or the parts: attached as they are, nothing is read">${I.camera} Add photos<input type="file" accept="image/*,.heic,.heif" multiple hidden id="hphoto"></label><span class="small" id="hfile-s"><b>Scan a report</b> reads an invoice or receipt into the job; <b>Add photos</b> just attaches pictures of the work or parts.</span></div></div>
    <div class="row" style="justify-content:flex-end"><span class="small spacer">${isNew ? '' : `Logged ${esc(fmtStamp(e.created))} · edited ${esc(fmtStamp(e.updated))}`}</span>
      <button type="button" class="btn" data-a="now" title="Set date and time to right now">Now</button>
      <button type="button" class="btn" data-a="cancel">Cancel</button><button class="btn primary">${isNew ? 'Add to history' : 'Save'}</button></div>
  </form>`);
  const parts = [...(e.parts || [])];
  const drawParts = () => {
    const c = $('#hparts', f);
    c.innerHTML = '';
    parts.forEach(pid => { const x = h(`<span class="chip-x part">${esc(pname(pid))}<button type="button">✕</button></span>`); $('button', x).onclick = () => { parts.splice(parts.indexOf(pid), 1); drawParts(); }; c.append(x); });
    c.append(partPicker({ adder: true, placeholder: '+ part', exclude: parts, onChange: (id) => { parts.push(id); drawParts(); } }));
    drawShop();   // its suggestions follow the parts
  };
  // shopping-list items used in the job (request 52 follow-up): counted once in every total (jobMoney); an item belongs to one job
  const shop = (e.shop || []).filter(id => ws.shopping.some(s => s.id === id));
  let shopIn = e.shopIn !== false;
  const elsewhere = new Set(ws.history.filter(x => x.id !== e.id).flatMap(x => x.shop || []));
  const shopSum = () => {
    const x = $('#hshop-x', f);
    const m = jobMoney({ cost: f.cost.value, shop, shopIn }, ws.shopping);
    const need = shop.map(id => ws.shopping.find(s => s.id === id)).filter(s => s && s.status === 'need').length;
    const sum = !m.items.length ? '' : !shopIn ? `Counted once: ${fmtMoney(m.cost)} + ${fmtMoney(m.parts)} of parts = ${fmtMoney(m.total)}`
      : m.cost >= m.parts ? `Counted once: ${fmtMoney(m.parts)} of parts + ${fmtMoney(m.extra)} for the rest = ${fmtMoney(m.total)}`
      : `The cost is less than these parts, so the job counts as their ${fmtMoney(m.parts)}`;
    x.innerHTML = shop.length ? `<label class="hshop-in"><input type="checkbox" data-a="in" ${shopIn ? 'checked' : ''}> The cost above already includes these</label>
      <span class="small faint">${esc(sum)}${need ? `${sum ? '. ' : ''}${need === 1 ? 'One is' : need + ' are'} still “To buy”: counted once bought.` : ''}</span>` : '';
    const cb = $('[data-a=in]', x);
    if (cb) cb.onchange = () => { shopIn = cb.checked; shopSum(); };
  };
  const drawShop = () => {
    const c = $('#hshop', f);
    c.innerHTML = '';
    for (const id of shop) {
      const s = ws.shopping.find(x => x.id === id);
      const x = h(`<span class="chip-x lst">${esc(s.name || 'item')} <span class="faint">${itemAmount(s) ? esc(fmtMoney(itemAmount(s))) : ''}${s.status === 'need' ? ' · to buy' : ''}</span><button type="button" title="Take it off this job">✕</button></span>`);
      $('button', x).onclick = () => { shop.splice(shop.indexOf(id), 1); drawShop(); };
      c.append(x);
    }
    const left = ws.shopping.filter(s => !shop.includes(s.id) && !elsewhere.has(s.id));
    const sugg = left.filter(s => (s.part && parts.includes(s.part)) || (e.project && s.project === e.project));
    const rest = left.filter(s => !sugg.includes(s));
    const day = (s) => s.bought || (s.updated || '').slice(0, 10);
    const opt = (s) => `<option value="${esc(s.id)}">${esc(String(s.name || 'item').slice(0, 60))}${itemAmount(s) ? ' · ' + esc(fmtMoney(itemAmount(s))) : ''}</option>`;
    const grp = (label, xs) => xs.length ? `<optgroup label="${esc(label)}">${xs.map(opt).join('')}</optgroup>` : '';
    const sel = h(`<select class="field hshop-add" title="${left.length ? 'Add an item from the shopping list' : 'Nothing else on the list (items already in another job are left out)'}"><option value="">+ from the shopping list…</option>${grp('Suggested', sugg)}${grp('Have it / ordered', rest.filter(s => s.status !== 'need').sort((a, b) => day(b).localeCompare(day(a))))}${grp('To buy', rest.filter(s => s.status === 'need'))}</select>`);
    sel.disabled = !left.length;
    sel.onchange = () => { if (sel.value) { shop.push(sel.value); drawShop(); } };
    c.append(sel);
    shopSum();
  };
  f.cost.addEventListener('input', shopSum);
  drawParts();
  // attached reports: files already saved with the entry stay unless removed (deleted on Save); files added here are
  // deleted again on Cancel
  const docs = (e.docs || []).map(d => ({ ...d }));
  const kept = new Set(isNew ? [] : (ws.history.find(x => x.id === e.id)?.docs || []).map(d => d.id));
  const removed = [];
  const readTexts = () => $$('#hdocs textarea[data-doc]', f).forEach(ta => { const d = docs.find(x => x.id === ta.dataset.doc); if (d) d.text = ta.value; });
  const drawDocs = () => {
    readTexts();
    const box = $('#hdocs', f);
    box.innerHTML = docs.length ? docLinks(docs) : '';
    $$('.h-doc', box).forEach((a, i) => {
      const x = h(`<button type="button" class="h-doc-x" title="Remove this file">✕</button>`);
      x.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); const [d] = docs.splice(i, 1); (kept.has(d.id) ? removed : []).push(d); if (!kept.has(d.id)) dropFiles([d]); drawDocs(); };
      a.append(x);
    });
    for (const d of docs.filter(d => d.kind !== 'photo')) box.append(h(`<details class="h-scan"><summary>Text read from ${esc(d.name)}${d.pages > 1 ? ` · ${d.pages} pages` : ''} <span class="faint">(fix mistakes here)</span></summary><textarea class="field mono" data-doc="${esc(d.id)}" data-size="h-scan" rows="8">${esc(d.text || '')}</textarea></details>`));
  };
  drawDocs();
  const fileIn = $('#hfile', f), fileS = $('#hfile-s', f);
  fileIn.onchange = async () => {
    const files = [...fileIn.files];
    fileIn.value = '';
    if (!files.length) return;
    fileS.innerHTML = '<span class="spinner"></span> Starting…';
    try {
      const add = await scanFiles(files, (m) => { fileS.textContent = m; });
      docs.push(...add);
      // fill only what's still empty (or today's default date on a new entry)
      const g = parseReport(add.map(d => d.text).join('\n\n'), carParts());
      const blank = (k) => !f[k].value.trim() || (k === 'date' && isNew && f.date.value === localDay());
      for (const k of ['title', 'date', 'time', 'mileage', 'who', 'cost', 'notes']) if (g[k] && blank(k)) f[k].value = g[k];
      if (g.end && f.end && blank('end') && f.status.value === 'done') f.end.value = g.end;
      if (isNew && g.who && f.by.value === 'me') { f.by.value = g.by; f.kind.value = g.kind; }
      g.parts.forEach(pid => { if (!parts.includes(pid)) parts.push(pid); });
      drawParts();
      fileS.textContent = [`Added ${add.length} file${add.length > 1 ? 's' : ''}; empty fields were filled in from the text.`, ...add.map(d => d.note).filter(Boolean)].join(' ');
    } catch (err) { fileS.textContent = `Couldn't add it: ${err.message}`; }
    drawDocs();
  };
  const photoIn = $('#hphoto', f);
  photoIn.onchange = async () => {
    const files = [...photoIn.files];
    photoIn.value = '';
    if (!files.length) return;
    fileS.innerHTML = '<span class="spinner"></span> Starting…';
    try {
      const add = await addPhotos(files, (m) => { fileS.textContent = m; });
      docs.push(...add);
      fileS.textContent = [`Added ${add.length} photo${add.length > 1 ? 's' : ''}.`, ...add.map(d => d.note).filter(Boolean)].join(' ');
    } catch (err) { fileS.textContent = `Couldn't add it: ${err.message}`; }
    drawDocs();
  };
  $('[data-a=now]', f).onclick = () => { const d = new Date(); f.date.value = localDay(); f.time.value = d.toTimeString().slice(0, 5); };
  $('[data-a=cancel]', f).onclick = () => { dropFiles(docs.filter(d => !kept.has(d.id))); onCancel(); };
  f.onsubmit = (ev) => {
    ev.preventDefault();
    readTexts();
    const v = Object.fromEntries(['title', 'date', 'time', 'mileage', 'by', 'who', 'kind', 'status', 'end', 'cost', 'notes', 'buyer'].filter(k => f[k]).map(k => [k, f[k].value.trim()]));
    v.parts = parts;
    v.docs = docs;
    v.shop = [...shop];
    v.shopIn = shopIn;
    if ($('#hsched', f)) v.sched = $$('#hsched input:checked', f).map(i => i.value);
    const warn = v.status !== 'planned' && v.mileage !== (e.mileage || '') && odoWarn(v.mileage, v.date, e.id);
    if (warn && !confirm(warn)) { f.mileage.focus(); return; }
    dropFiles(removed);
    onSave(v);
  };
  return f;
}

export function renderHistory(el, t) {
  const board = store.get('histView', 'timeline') === 'board';
  if (board && ['in-progress', 'planned'].includes(t.filter)) t.filter = 'all';   // the board has a column for each status
  const filter = t.filter || 'all';
  const all = ws.historySorted();
  const items = all.filter(e => (filter === 'all' || (filter === 'mine' ? e.by === 'me' : filter === 'others' ? e.by !== 'me' : e.status === filter)) && historyHit(e, t.q));
  // planned jobs aren't paid for yet; shopping items linked to a job count once (jobMoney), each for the first job that has it
  const byId = new Map(ws.shopping.map(s => [s.id, s])), seen = new Set();
  const paid = all.filter(e => e.status !== 'planned').map(e => [e, jobMoney(e, byId, seen)]);
  const spent = paid.reduce((a, [, m]) => a + m.counted, 0);
  const planned = all.filter(e => e.status === 'planned').reduce((a, e) => a + jobMoney(e, byId, seen).counted, 0);
  const paidBy = paid.flatMap(([e, m]) => [[e.buyer, m.extra], ...m.items.map(s => [s.buyer || '', itemAmount(s)])]);
  const mine = all.filter(e => e.by === 'me').length;
  const miles = all.map(e => milesOf(e.mileage)).filter(n => n != null);
  el.innerHTML = `<div class="hist">
    <h1>Service history<span class="h-car"> · ${esc(car.name)}</span></h1>
    <div class="shop-summary">
      <div class="stat"><b>${all.length}</b><span>entries</span></div>
      <div class="stat"><b>${mine}</b><span>by me</span></div>
      <div class="stat"><b>${all.length - mine}</b><span>shops / previous owners</span></div>
      <div class="stat total"><b>${fmtMoney(spent)}</b><span>total spent</span>${spentSplit(paidBy)}</div>
      ${planned ? `<div class="stat"><b>${fmtMoney(planned)}</b><span>planned (estimate)</span></div>` : ''}
      <div class="stat"><b>${miles.length ? Math.max(...miles).toLocaleString() : '—'}</b><span>highest logged miles</span></div>
      <div class="stat"><b>${all.filter(e => e.status === 'in-progress').length}</b><span>jobs in progress</span></div>
    </div>
    <div id="hnew"></div>
    <div class="filters"><div class="grp" id="hview"><button data-v="timeline" class="${board ? '' : 'on'}">Timeline</button><button data-v="board" class="${board ? 'on' : ''}">Board</button></div>
      <div class="f-chips">${[['all', 'All'], ['mine', 'My work'], ['others', 'Shops & previous owners'], ...(board ? [] : [['in-progress', 'In progress'], ['planned', 'Planned']])].map(([k, v]) => `<button class="btn sm ${filter === k ? 'primary' : ''}" data-f="${k}">${v}</button>`).join('')}</div>
      <span class="spacer"></span><button class="btn sm" id="hmaint" title="What's due: oil changes, filters, fluids…">${I.maint} Maintenance${schedDue().length ? ` <span class="mt-count">${schedDue().length} due</span>` : ''}</button><button class="btn sm primary" id="hadd">+ Log a job</button><label class="btn sm" id="hscan" title="Photo or PDF of an invoice / receipt / inspection: it's read and filled into a new entry">${I.doc} Scan a report<input type="file" accept="image/*,.heic,.heif,application/pdf" multiple hidden></label><button class="btn sm" id="hrec" title="The whole history with receipts as one printable document (Save as PDF)">${I.page} Service record</button><button class="btn sm" id="hcopy" title="Copy the whole history as text (for selling the car, insurance…)">Copy as text</button></div>
    <div class="h-search"><input class="field" id="hq" placeholder="Search jobs, shops, notes and scanned reports…" value="${esc(t.q || '')}">${t.q ? `<span class="small">${items.length} match${items.length === 1 ? '' : 'es'}</span>` : ''}</div>
    ${board ? `<div class="pj-board h-board" style="--cols:3">${['planned', 'in-progress', 'done'].map(st => `<div class="pj-col" data-col="${st}"><div class="pj-col-h">${esc(STATUS[st])}<span class="faint">${items.filter(e => e.status === st).length}</span>${colSpent(((seen) => items.filter(e => e.status === st).reduce((a, e) => a + jobMoney(e, byId, seen).counted, 0))(new Set()), st === 'planned')}</div><div class="pj-cards"></div></div>`).join('')}</div>
      <p class="small" style="margin-top:10px">Drag a card to another column to change its status. Click a card for its details, updates and edit.</p>` : '<div class="timeline" id="tl"></div>'}
  </div>`;
  const newBox = $('#hnew', el);
  const showNew = (draft = {}) => {
    newBox.innerHTML = '';
    newBox.append(historyForm(draft, {
      onSave: (v) => {
        const e = ws.addHistory({ ...v, ...(v.status === 'planned' ? {} : odoFields(v.mileage)), refs: draft.refs || {}, ...(draft.project ? { project: draft.project } : {}), ...(draft.recall ? { recall: draft.recall } : {}), ...(draft.tires ? { tires: draft.tires } : {}) });
        if (draft.recall && v.status === 'done') setRecall({ id: draft.recall }, 'done', { entry: e.id });
        if (v.status !== 'planned') bumpMileage(v.mileage);
        t.draft = null; t.focus = e.id;
        toast('Added to service history');
        renderHistory(el, t);
      },
      onCancel: () => { t.draft = null; newBox.innerHTML = ''; },
    }));
    newBox.querySelector('[name=title]').focus();
  };
  if (t.draft) showNew(t.draft);
  $('#hadd', el).onclick = () => showNew({ parts: state.part ? [state.part] : [] });
  $('#hmaint', el).onclick = openMaint;
  $('#hrec', el).onclick = serviceRecordDialog;
  $('#hq', el).oninput = debounce((ev) => { t.q = ev.target.value; t.draft = null; renderHistory(el, t); const q = $('#hq', el); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250);
  const scanIn = $('#hscan input', el);
  scanIn.onchange = async () => {
    const files = [...scanIn.files];
    scanIn.value = '';
    if (!files.length) return;
    if (!canEdit()) return toast(`View only: you can't add to ${car.name}'s history`);
    newBox.innerHTML = '<div class="h-scanning"><span class="spinner"></span> <span id="hscan-s">Starting…</span></div>';
    const from = car;
    try {
      const docs = await scanFiles(files, (m) => { const st = $('#hscan-s', el); if (st) st.textContent = m; });
      if (car.id !== from.id) { dropFiles(docs, from.id); return toast(`You opened another car while that was being read, so nothing was logged. Scan it again on ${from.name}.`); }
      const g = parseReport(docs.map(d => d.text).join('\n\n'), carParts());
      t.draft = { ...g, status: 'done', docs, scanned: true, scanNotes: docs.map(d => d.note).filter(Boolean) };
      if (state.active !== t.id) return toast('Your scan is ready: it\'s waiting in Service history');   // looking at something else: don't draw over it
      if (!newBox.isConnected) return renderHistory(el, t);   // the page was redrawn meanwhile
      showNew(t.draft);
    } catch (err) {
      newBox.innerHTML = `<div class="h-scanning">Couldn't scan it: ${esc(err.message)}</div>`;
    }
  };
  $$('.filters [data-f]', el).forEach(b => b.onclick = () => { t.filter = b.dataset.f; t.draft = null; renderHistory(el, t); });
  $$('#hview [data-v]', el).forEach(b => b.onclick = () => { store.set('histView', b.dataset.v); t.draft = null; renderHistory(el, t); });
  $('#hcopy', el).onclick = () => {
    const txt = `${car.name} – service history\n\n` + all.map(e => `${e.date || '????-??-??'}${e.mileage ? '  ' + fmtMiles(e.mileage) : ''}  ${e.title}  [${BY[e.by]}${e.who ? ': ' + e.who : ''}]${jobCostText(e) ? '  ' + jobCostText(e) : ''}${e.status !== 'done' ? '  (' + STATUS[e.status] + ')' : ''}${e.notes ? '\n    ' + e.notes.replace(/\n/g, '\n    ') : ''}`).join('\n');
    navigator.clipboard.writeText(txt).then(() => toast('Copied'));
  };
  if (board) return historyBoard(el, t, items);
  const tl = $('#tl', el);
  if (!items.length) tl.innerHTML = `<div class="empty">${all.length ? 'Nothing in this filter.' : 'Start with what you know: shop invoices, previous-owner receipts, Carfax entries, then log your own jobs as you go.'}</div>`;
  let year = null;
  for (const e of items) {
    const y = (e.date || '').slice(0, 4) || 'Undated';
    if (y !== year) { tl.append(h(`<div class="tl-year">${esc(y)}</div>`)); year = y; }
    tl.append(historyCard(e, el, t));
  }
  if (t.focus) setTimeout(() => { const c = $(`[data-h="${CSS.escape(t.focus)}"]`, el); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } t.focus = null; }, 30);
}

/** a column's spending, for board column headers */
export const colSpent = (n, est) => n ? `<span class="spacer"></span><span class="col-spent${est ? ' est' : ''}" title="${est ? 'Estimated cost' : 'Spent'}">${est ? 'est. ' : ''}${fmtMoney(n)}</span>` : '';
/** service history as a board: Planned / In progress / Done columns, drag a card to change its status, click to open it */
function historyBoard(el, t, items) {
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '');
  for (const col of $$('.h-board .pj-col', el)) {
    const st = col.dataset.col, box = $('.pj-cards', col);
    const xs = items.filter(e => e.status === st).sort(st === 'planned' ? (a, b) => -byDate(a, b) : byDate);   // planned: soonest first
    if (!xs.length) box.innerHTML = `<div class="empty" style="padding:6px 2px">${st === 'done' ? 'Nothing finished yet.' : 'Nothing here.'}</div>`;
    for (const e of xs) {
      if (t.openCard === e.id) {
        const full = historyCard(e, el, t);
        const less = h('<button class="hbtn h-less" title="Collapse">▴ Less</button>');
        less.onclick = () => { t.openCard = null; renderHistory(el, t); };
        full.prepend(less);
        box.append(full);
        continue;
      }
      const c = h(`<div class="pj-card h-card ${esc(e.by)}" draggable="true" data-h="${esc(e.id)}">
        <div class="t">${esc(e.title || '(untitled job)')}</div>
        <div class="m"><span>${esc(fmtDate(e.date))}</span>${e.mileage ? `<span>${esc(fmtMiles(e.mileage))}</span>` : ''}<span><span class="hdot ${esc(e.by)}"></span>${esc(BY[e.by] || e.by)}${e.who ? ' · ' + esc(e.who) : ''}</span>${jobCostText(e) ? `<span class="h-cost">${esc(jobCostText(e))}${e.buyer && carPeople().length ? ` <small class="faint">${esc(youOr(e.buyer))}</small>` : ''}</span>` : ''}</div>
        <div class="m"><span class="badge">${esc(KIND[e.kind] || e.kind)}</span>${e.project && ws.project(e.project) ? `<span>${ic('projects')}${esc(ws.project(e.project).title)}</span>` : ''}${(e.log || []).length ? `<span>${e.log.length} update${e.log.length > 1 ? 's' : ''}</span>` : ''}${(e.docs || []).length ? `<span title="Attached reports / photos">${ic('clip')}${e.docs.length}</span>` : ''}</div>
        ${(e.parts || []).length ? `<div class="chips" style="margin-top:5px">${e.parts.slice(0, 3).map(pid => `<span class="chip-x part" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}${e.parts.length > 3 ? `<span class="faint small">+${e.parts.length - 3}</span>` : ''}</div>` : ''}
      </div>`);
      c.ondragstart = (ev) => { ev.dataTransfer.setData('text/x-history', e.id); ev.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
      c.ondragend = () => c.classList.remove('dragging');
      c.onclick = () => { t.openCard = e.id; renderHistory(el, t); };
      box.append(c);
    }
    col.ondragover = (ev) => { ev.preventDefault(); col.classList.add('over'); };
    col.ondragleave = (ev) => { if (!col.contains(ev.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = (ev) => {
      ev.preventDefault();
      col.classList.remove('over');
      const e = ws.history.find(x => x.id === ev.dataTransfer.getData('text/x-history'));
      if (!e || e.status === st) return;
      setHistoryStatus(e, st);
      renderHistory(el, t);
    };
  }
  if (t.focus) setTimeout(() => { const c = $(`[data-h="${CSS.escape(t.focus)}"]`, el); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } t.focus = null; }, 30);
}
/** a job planned for a day still to come that's started or finished now: it happened today, not then (the maintenance schedule counts from its date) */
const startedBy = (e, st) => (st !== 'planned' && (e.date || '') > localDay() ? { date: localDay() } : {});
function setHistoryStatus(e, st) {
  const from = e.status;
  ws.updateHistory(e.id, { status: st, ...startedBy(e, st), ...(st === 'done' && !e.end ? { end: localDay() } : {}) });
  ws.addHistoryLog(e.id, `Status: ${STATUS[from] || from} → ${STATUS[st]}`);
}

function historyCard(e, el, t) {
  const card = h(`<div class="tl-card ${esc(e.by)}" data-h="${esc(e.id)}">
    <div class="tl-dot"></div>
    <div class="tl-head"><b>${esc(e.title || '(untitled job)')}</b>
      <span class="badge">${esc(KIND[e.kind] || e.kind)}</span>${e.status !== 'done' ? `<span class="badge st-${esc(e.status)}">${esc(STATUS[e.status])}</span>` : ''}${e.project && ws.project(e.project) ? `<a href="#" class="small" data-a="pj">project: ${esc(ws.project(e.project).title)}</a>` : ''}
      <span class="spacer"></span><span class="tl-cost">${esc(jobCostText(e))}${jobCostText(e) && e.buyer && carPeople().length ? `<small class="paid-by">paid by ${esc(youOr(e.buyer).replace(/^You$/, 'you'))}</small>` : ''}</span></div>
    <div class="tl-meta">${esc(fmtDate(e.date))}${e.time ? ' ' + esc(e.time) : ''}${e.end ? ' → ' + esc(fmtDate(e.end)) : ''}${e.mileage ? ' · ' + esc(fmtMiles(e.mileage)) : ''} · <span class="hdot ${esc(e.by)}"></span>${esc(BY[e.by] || e.by)}${e.who ? ' · ' + esc(e.who) : ''}</div>
    ${(e.sched || []).some(id => ws.schedItem(id)) ? `<div class="small" style="margin-top:3px">${I.maint} counts as ${e.sched.map(id => ws.schedItem(id)?.title).filter(Boolean).map(esc).join(', ')}</div>` : ''}
    ${(e.parts || []).length ? `<div class="chips" style="margin-top:4px">${e.parts.map(pid => `<span class="chip-x part" data-p="${esc(pid)}" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}</div>` : ''}
    ${shopLine(e)}
    ${e.notes ? `<div class="tl-notes">${esc(e.notes)}</div>` : ''}
    ${(e.docs || []).length ? docLinks([...e.docs.filter(d => d.kind !== 'photo'), ...e.docs.filter(d => d.kind === 'photo')]) + e.docs.filter(d => d.text).map(d => { const hit = t.q && historyHit({ docs: [d] }, t.q); return `<details class="h-scan"${hit ? ' open' : ''}><summary>Text of ${esc(d.name)}${d.pages > 1 ? ` · ${d.pages} pages` : ''}${hit ? ' <mark>match</mark>' : ''}${d.view ? ` · <a href="${fileUrl(d.id)}" download="${esc(d.name)}">original HEIC</a>` : ''}</summary><div class="h-scan-t">${markText(d.text, hit ? t.q : '')}</div></details>`; }).join('') : ''}
    ${(e.log || []).length ? `<div class="tl-log">${e.log.map(l => `<div><span class="faint">${esc(fmtStamp(l.at))}</span> ${esc(l.text)}</div>`).join('')}</div>` : ''}
    <div class="tl-actions">
      ${e.status !== 'done' ? `<input class="field" placeholder="Add a progress update…" data-a="log"><button class="btn sm" data-a="logb">Add update</button><button class="btn sm" data-a="finish">Mark done</button>` : ''}
      ${e.refs?.checklist && ws.checklist(e.refs.checklist) ? `<button class="btn sm" data-a="ck">Checklist</button>` : ''}
      <span class="spacer"></span><button class="hbtn" data-a="edit">Edit</button><button class="hbtn" data-a="del">Delete</button></div>
  </div>`);
  $$('[data-p]', card).forEach(c => c.onclick = () => selectPart(c.dataset.p, { focus: true }));
  const logIn = $('[data-a=log]', card);
  const addLog = () => { if (logIn.value.trim()) { ws.addHistoryLog(e.id, logIn.value); t.focus = e.id; renderHistory(el, t); } };
  if (logIn) { logIn.onkeydown = (ev) => { if (ev.key === 'Enter') addLog(); }; $('[data-a=logb]', card).onclick = addLog; }
  const fin = $('[data-a=finish]', card);
  if (fin) fin.onclick = () => { ws.updateHistory(e.id, { status: 'done', ...startedBy(e, 'done'), end: e.end || localDay() }); ws.addHistoryLog(e.id, 'Marked done'); t.focus = e.id; renderHistory(el, t); };
  const ck = $('[data-a=ck]', card);
  if (ck) ck.onclick = () => openChecklist(e.refs.checklist);
  const pj = $('[data-a=pj]', card);
  if (pj) pj.onclick = (ev) => { ev.preventDefault(); openProject(e.project); };
  $('[data-a=del]', card).onclick = () => { ws.deleteHistory(e.id); const to = e.status === 'planned' ? null : odoBack(e); renderHistory(el, t); trashed(e.id, `“${e.title || 'Job'}”`, to); };
  $('[data-a=edit]', card).onclick = () => {
    card.replaceWith(historyForm(e, {
      onSave: (v) => { if (v.status === 'planned') ws.updateHistory(e.id, v); else odoEdit({ ...e }, v, (x) => ws.updateHistory(e.id, x)); t.focus = e.id; renderHistory(el, t); },
      onCancel: () => renderHistory(el, t),
    }));
  };
  return card;
}
