// checklists: split out of main.js (owner request 38); shared helpers and state come from main.js
import { summary as diagSummary, isDiag, newDiag } from '../diag.js';
import { $, $$, I, canEdit, car, chip, closeTab, debounce, esc, h, ic, manual, me, openTab, pname, store, timeAgo, toast, ws } from '../main.js';
import { openHistory } from './history.js';
import { garageMode } from './garagemode.js';
import { checklistSheet, jobSheetDialog } from './jobsheet.js';
import { openPage } from './pages.js';
import { partPicker } from './shopping.js';
import { addPhotosTo, photoStrip, pickImages } from './photos.js';
import { boardDrag, pct, pjOrder, rankInto, rk, touch } from './projects.js';
import { trashed } from './trash.js';
import { renderDiag } from './troubleshoot.js';

// ================================================================ checklists
export function openChecklist(id) { openTab({ id: 'ck:' + id, type: 'checklist', cid: id }); }
/** progress of a checklist or a troubleshooting checklist, for lists, post-its and project rows */
export function ckSum(c) {
  if (isDiag(c)) { const s = diagSummary(c); return { text: s.text, short: s.found.length ? 'found' : s.total ? `${s.out}/${s.total} out` : `${s.answered}/${s.tests}`, pct: s.pct }; }
  const d = c.items.filter(i => i.done).length, n = c.items.length;
  return { text: `${d}/${n} done`, short: `${d}/${n}`, pct: n ? d / n : 0 };
}
export const newTroubleshooting = (fields) => openChecklist(ws.addChecklist({ title: 'Troubleshooting', ...newDiag(), ...fields }).id);

// ---- checklist board: every checklist and troubleshooting chart of the car as cards, in columns (by status, type, project or part)
export function openCkBoard() { openTab({ id: 'ckboard', type: 'ckboard', title: 'Checklists' }); }
/** to do / in progress / done, from the ticks (checklist) or the answers (troubleshooting: done = a cause found) */
function ckStatus(c) {
  if (isDiag(c)) {
    const s = diagSummary(c);
    return s.found.length ? 'done' : s.answered || s.out || (c.nodes || []).some(n => n.done || n.status || (n.checks || []).some(g => g.res)) ? 'active' : 'todo';
  }
  const n = c.items.length, d = c.items.filter(i => i.done).length;
  return n && d === n ? 'done' : d ? 'active' : 'todo';
}
const CK_STATUS = { todo: 'To do', active: 'In progress', done: 'Done' };
const CK_GROUP = { status: 'Status', kind: 'Type', project: 'Project', part: 'Car part' };
const CK_SORT = {
  manual: ['My order (drag cards)', (a, b) => rk(a) - rk(b)],
  updated: ['Recently changed', (a, b) => (b.updated || '').localeCompare(a.updated || '')],
  progress: ['Progress', (a, b) => ckSum(b).pct - ckSum(a).pct],
  title: ['Name', (a, b) => String(a.title || '').localeCompare(String(b.title || ''))],
};
export function renderCkBoard(el, t) {
  const group = CK_GROUP[store.get('ckGroup', 'status')] ? store.get('ckGroup', 'status') : 'status';
  const sortBy = CK_SORT[store.get('ckSortBy', 'manual')] ? store.get('ckSortBy', 'manual') : 'manual';
  const showDone = t.showDone ?? true, q = (t.q || '').toLowerCase().trim();
  const keyOf = {
    status: ckStatus,
    kind: (c) => isDiag(c) ? 'diag' : 'list',
    project: (c) => c.project && ws.project(c.project) ? c.project : '',
    part: (c) => c.part || '',
  }[group];
  const hit = (c) => !q || [c.title, c.symptom, c.part ? pname(c.part) : '', ws.project(c.project)?.title, ...(c.items || []).map(i => i.text), ...(c.nodes || []).map(n => n.text)]
    .join(' ').toLowerCase().includes(q);
  const all = ws.checklists, shown = all.filter(c => hit(c) && (showDone || ckStatus(c) !== 'done'));
  const order = (xs) => xs.map((x, i) => [x, i]).sort(([a, i], [b, j]) => CK_SORT[sortBy][1](a, b) || rk(a) - rk(b) || i - j).map(([x]) => x);
  const cols = group === 'status' ? Object.entries(CK_STATUS).filter(([k]) => showDone || k !== 'done')
    : group === 'kind' ? [['list', 'Checklists'], ['diag', 'Troubleshooting']]
    : group === 'project' ? [...ws.projects.filter(p => p.status !== 'done' || all.some(c => c.project === p.id)).sort(pjOrder).map(p => [p.id, p.title || '(untitled)']), ['', 'No project']]
    : [...[...new Set(all.map(c => c.part).filter(Boolean))].map(p => [p, pname(p)]).sort((a, b) => a[1].localeCompare(b[1])), ['', 'No car part']];
  const inCol = (k) => order(shown.filter(c => keyOf(c) === k));
  const count = (st) => all.filter(c => ckStatus(c) === st).length;
  el.innerHTML = `<div class="hist pj-wrap">
    <h1>Checklists · ${esc(car.name)}</h1>
    <div class="shop-summary">
      <div class="stat"><b>${all.length}</b><span>checklists &amp; charts</span></div>
      <div class="stat"><b>${count('todo')}</b><span>to do</span></div>
      <div class="stat"><b>${count('active')}</b><span>in progress</span></div>
      <div class="stat"><b>${count('done')}</b><span>done</span></div>
      <div class="stat"><b>${all.filter(c => isDiag(c) && ckStatus(c) !== 'done').length}</b><span>troubleshooting still open</span></div>
    </div>
    <form class="filters" id="ckadd" autocomplete="off"><input class="field" name="title" placeholder="New checklist or troubleshooting, e.g. “Cluster backlight dead”" style="max-width:340px">
      <button class="btn sm primary" name="list">+ Checklist</button><button class="btn sm" type="button" id="ckdiag">${I.diag} + Troubleshoot</button>
      <input class="field" id="ckq" placeholder="Find…" value="${esc(t.q || '')}" style="max-width:180px">
      <span class="spacer"></span>
      <label class="row small">Columns <select class="field" id="ckgroup" style="width:auto">${Object.entries(CK_GROUP).map(([k, v]) => `<option value="${k}" ${k === group ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small">Sort <select class="field" id="cksort" style="width:auto">${Object.entries(CK_SORT).map(([k, [v]]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small"><input type="checkbox" id="ckdone" ${showDone ? 'checked' : ''}> Show done</label></form>
    <div class="pj-board" style="--cols:${cols.length}">${cols.map(([k, v]) => `<div class="pj-col" data-col="${esc(k)}"><div class="pj-col-h">${esc(v)}<span class="faint">${inCol(k).length}</span></div><div class="pj-cards"></div></div>`).join('')}</div>
    <p class="small" style="margin-top:10px">${{ status: 'To do / In progress / Done follow the ticked steps (troubleshooting: done once a cause is found).', kind: '', project: 'Drag a card to another project to move it there.', part: 'Drag a card to another part to file it there.' }[group]}
      Drag cards up and down a column to put them in your own order (Sort: My order). Click one to open it.</p>
  </div>`;
  for (const col of $$('.pj-col', el)) $('.pj-cards', col).append(...inCol(col.dataset.col).map(ckCard));
  const fa = $('#ckadd', el), title = () => fa.title.value.trim();
  fa.onsubmit = (e) => { e.preventDefault(); if (!canEdit()) return; openChecklist(ws.addChecklist({ title: title() || 'New checklist', part: null }).id); };
  $('#ckdiag', el).onclick = () => { if (canEdit()) newTroubleshooting({ title: title() || 'Troubleshooting', part: null }); };
  $('#ckq', el).oninput = debounce((e) => { t.q = e.target.value; renderCkBoard(el, t); const f = $('#ckq', el); f.focus(); f.setSelectionRange(99, 99); }, 250);
  $('#ckgroup', el).onchange = (e) => { store.set('ckGroup', e.target.value); renderCkBoard(el, t); };
  $('#cksort', el).onchange = (e) => { store.set('ckSortBy', e.target.value); renderCkBoard(el, t); };
  $('#ckdone', el).onchange = (e) => { t.showDone = e.target.checked; renderCkBoard(el, t); };
  boardDrag(el, 'text/x-checklist', (id, k, before) => {
    const c = ws.checklist(id);
    if (!c || !canEdit()) return;
    if (keyOf(c) !== k) {
      if (group === 'project') ws.updateChecklist(id, { project: k || null });
      else if (group === 'part') ws.updateChecklist(id, { part: k || null });
      else return toast(group === 'status' ? 'Its status follows its ticks / answers: open it to change them' : "A checklist can't turn into a troubleshooting chart (or back)");
    }
    if (sortBy !== 'manual') {
      for (const [ck] of cols) inCol(ck).forEach((x, n) => { if (x.rank !== n) touch(x, { rank: n }); });
      store.set('ckSortBy', 'manual');
      toast('Sort is now My order: the board keeps the order you drag');
    }
    // the hand-made order is shared by every grouping: rank the cards of the column it lands in
    const into = all.filter(x => x.id === id || keyOf(x) === k).map((x, i) => [x, i]).sort(([a, i], [b, j]) => rk(a) - rk(b) || i - j).map(([x]) => x);
    rankInto(into, id, before, (x, f) => touch(ws.checklist(x), f));
    ws.updateChecklist(id, {});
    renderCkBoard(el, t);
  });
}
function ckCard(c) {
  const s = ckSum(c), d = isDiag(c), st = ckStatus(c), pj = c.project && ws.project(c.project);
  const el = h(`<div class="pj-card ck-card st-${st}" draggable="${canEdit()}" data-id="${esc(c.id)}">
    <div class="t">${ic(d ? 'diag' : 'checklists')}${esc(c.title || '(untitled)')}</div>
    ${d && c.symptom ? `<div class="g">${esc(c.symptom.split('\n')[0].slice(0, 140))}</div>` : ''}
    <div class="progress"><div style="width:${s.pct * 100}%"></div></div>
    <div class="m"><span class="${st === 'done' ? 'ck-done' : ''}">${esc(s.text.slice(0, 80))}</span>${pj ? `<span>${ic('projects')}${esc(pj.title || '(untitled)')}</span>` : ''}<span>${esc(timeAgo(c.updated))}</span></div>
    ${c.part ? `<div class="chips" style="margin-top:5px"><span class="chip-x part" style="padding-right:7px">${esc(pname(c.part))}</span></div>` : ''}
  </div>`);
  el.ondragstart = (e) => { e.dataTransfer.setData('text/x-checklist', c.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); };
  el.ondragend = () => el.classList.remove('dragging');
  el.onclick = () => openChecklist(c.id);
  return el;
}
export function renderChecklist(el, t) {
  const c = ws.checklist(t.cid);
  if (!c) { el.innerHTML = '<div class="doc"><h1>Checklist deleted</h1></div>'; return; }
  if (isDiag(c)) return renderDiag(el, t, c);
  const done = c.items.filter(i => i.done).length;
  el.innerHTML = `<div class="ck">
    <div class="row" style="flex-wrap:wrap;row-gap:6px"><input class="title" value="${esc(c.title)}"><button class="btn primary" id="cgm" title="Full screen, one step at a time, big buttons; keeps the screen on">${I.full} Garage mode</button><button class="btn" id="clog" title="Add this job to the car's service history">Log in history</button><button class="btn" id="cprint" title="A printable sheet with the steps, parts and notes">Print</button><button class="btn danger" id="cdel">Delete</button></div>
    <div class="row small" style="margin-top:6px">
      <span>Part</span><span id="cpart" class="ck-part"></span>
      <span>Project</span><select id="cproj" class="field" style="width:auto;max-width:200px"><option value="">— none —</option>${ws.projects.map(pj => `<option value="${esc(pj.id)}" ${c.project === pj.id ? 'selected' : ''}>${esc(pj.title)}</option>`).join('')}</select>
      ${c.src ? `<a href="#" id="csrc">source procedure</a>` : ''}
      <span class="spacer"></span><span>${done}/${c.items.length} done</span><button class="hbtn" id="cclear">Uncheck all</button>
    </div>
    <div class="progress"><div style="width:${c.items.length ? done / c.items.length * 100 : 0}%"></div></div>
    <div id="citems"></div>
    <div class="ck-add"><input class="field" id="cnew" placeholder="Add a step and press Enter…" style="height:24px"><button class="btn primary" id="cadd" style="height:24px">Add</button></div>
    <div class="small" style="margin-top:12px">Click a step to edit it. Paste several lines to add several steps.</div></div>`;
  $('.title', el).oninput = debounce(e => ws.updateChecklist(c.id, { title: e.target.value }), 300);
  $('#cpart', el).replaceWith(partPicker({ value: c.part || '', placeholder: '— none — type to search', onChange: (id) => ws.updateChecklist(c.id, { part: id || null }) }));
  $('#cproj', el).onchange = (e) => ws.updateChecklist(c.id, { project: e.target.value || null });
  $('#cdel', el).onclick = () => { ws.deleteChecklist(c.id); closeTab(t.id); trashed(c.id, `Checklist “${c.title}”`); };
  $('#clog', el).onclick = () => {
    const done = c.items.filter(i => i.done);
    openHistory({ draft: { title: c.title, parts: c.part ? [c.part] : [], by: 'me', status: done.length === c.items.length && c.items.length ? 'done' : 'in-progress',
      notes: done.length ? 'Done:\n' + done.map(i => '- ' + i.text).join('\n') : '', refs: { checklist: c.id } } });
  };
  $('#cclear', el).onclick = () => { c.items.forEach(i => (i.done = false)); ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
  $('#cprint', el).onclick = () => jobSheetDialog(checklistSheet(c));
  $('#cgm', el).onclick = () => garageMode(c.id, () => renderChecklist(el, t));
  const src = $('#csrc', el);
  if (src) src.onclick = (e) => { e.preventDefault(); openPage(c.src.m, c.src.p, c.title); };
  const list = $('#citems', el);
  c.items.forEach((it, i) => {
    const row = h(`<div class="ck-item ${it.done ? 'done' : ''}"><span class="ck-grip" title="Drag to move this step">⠿</span><input type="checkbox" ${it.done ? 'checked' : ''}><div class="txt" contenteditable="true">${esc(it.text)}</div>
      <div class="tools"><button class="hbtn" data-a="photo" title="Add a photo of this step">${I.camera}</button><button class="hbtn" data-a="up">↑</button><button class="hbtn" data-a="down">↓</button><button class="hbtn" data-a="del">✕</button></div></div>`);
    $('input', row).onchange = (e) => { it.done = e.target.checked; ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
    $('.txt', row).oninput = debounce(e => { it.text = e.target.innerText; ws.updateChecklist(c.id, {}); }, 300);
    $('[data-a=up]', row).onclick = () => { if (i > 0) { [c.items[i - 1], c.items[i]] = [c.items[i], c.items[i - 1]]; ws.updateChecklist(c.id, {}); renderChecklist(el, t); } };
    $('[data-a=down]', row).onclick = () => { if (i < c.items.length - 1) { [c.items[i + 1], c.items[i]] = [c.items[i], c.items[i + 1]]; ws.updateChecklist(c.id, {}); renderChecklist(el, t); } };
    $('[data-a=del]', row).onclick = () => { c.items.splice(i, 1); ws.updateChecklist(c.id, {}); renderChecklist(el, t); };
    $('[data-a=photo]', row).onclick = () => pickImages(async (files) => { toast('Adding photos…'); if (await addPhotosTo({ checklist: c.id, step: it.id }, files)) renderChecklist(el, t); });
    // drag by the grip to move a step (the row is only draggable while the grip is held, so selecting text still works)
    $('.ck-grip', row).onmousedown = () => { row.draggable = true; };
    row.onmouseup = () => { row.draggable = false; };
    row.ondragstart = (e) => { e.dataTransfer.setData('text/x-step', it.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); };
    row.ondragend = () => { row.draggable = false; row.classList.remove('dragging'); };
    row.ondragover = (e) => {
      if (!e.dataTransfer.types.includes('text/x-step')) return;
      e.preventDefault();
      const r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
      row.classList.toggle('drop-below', below); row.classList.toggle('drop-above', !below);
    };
    row.ondragleave = () => row.classList.remove('drop-above', 'drop-below');
    row.ondrop = (e) => {
      e.preventDefault();
      const below = row.classList.contains('drop-below');
      row.classList.remove('drop-above', 'drop-below');
      const from = c.items.findIndex(x => x.id === e.dataTransfer.getData('text/x-step'));
      if (from < 0 || c.items[from] === it) return;
      const [moved] = c.items.splice(from, 1);
      c.items.splice(c.items.indexOf(it) + (below ? 1 : 0), 0, moved);
      ws.updateChecklist(c.id, {}); renderChecklist(el, t);
    };
    list.append(row);
    if (ws.photosFor({ checklist: c.id, step: it.id }).length) list.append(photoStrip({ checklist: c.id, step: it.id }, { compact: true }));
  });
  const add = () => {
    $('#cnew', el).value.split('\n').map(s => s.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim()).filter(Boolean).forEach(s => c.items.push({ id: Math.random().toString(36).slice(2), text: s, done: false }));
    ws.updateChecklist(c.id, {});
    renderChecklist(el, t);
    setTimeout(() => $('#cnew', el)?.focus(), 0);
  };
  $('#cadd', el).onclick = add;
  $('#cnew', el).onkeydown = (e) => { if (e.key === 'Enter') add(); };
  $('#cnew', el).onpaste = (e) => { const tx = e.clipboardData.getData('text'); if (tx.includes('\n')) { e.preventDefault(); $('#cnew', el).value = tx; add(); } };
}
