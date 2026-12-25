// projects: split out of main.js (owner request 38); shared helpers and state come from main.js
import { DSTATUS, isDiag, pathText, suspects } from '../diag.js';
import { Manual } from '../manual.js';
import { PART_BY_ID } from '../parts.js';
import { Toolbox } from '../toolbox.js';
import { $, $$, I, buyerSel, canEdit, car, carChanged, carPeople, chip, closeModal, closeTab, debounce, esc, fmtMoney, garage, h, ic, isPhone, mBadge, manual, me, money, openModal, openTab, pname, renderLeft, renderTabs, selectPart, setLeft, setPane, showTab, spentSplit, state, store, timeAgo, toast, toolbox, ws, youOr } from '../main.js';
import { ckSum, newTroubleshooting, openChecklist } from './checklists.js';
import { STATUS, colSpent, costText, fmtDate, fmtStamp, openHistory } from './history.js';
import { jobSheetDialog, projectSheet } from './jobsheet.js';
import { bindWikiLinks, openNote, renderMarkdown } from './notes.js';
import { openPage } from './pages.js';
import { pastedPhotos, photoDrop, photoGrid, pickImages } from './photos.js';
import { openShopping, partPicker } from './shopping.js';
import { openToolbox, toolWhose } from './toolbox.js';
import { trashed } from './trash.js';

// ================================================================ projects (planner)
// A project is something being worked towards on this car. Checklists, shopping items, notes and history
// entries join it (their `project` field); its progress and money are worked out from them.
export const PSTATUS = { idea: 'Ideas', planned: 'Planned', active: 'In progress', blocked: 'Blocked / waiting', done: 'Done' };
// Board columns (owner request 52): car.pjCols = [{ id, name, like?, off? }] in board order, the same for everyone on the car. The five
// built-in columns (PSTATUS keys) can be renamed, moved and hidden (not Done: Mark done puts projects there). Own columns (ids "c-…")
// "work like" one of the open built-in ones, which is what the stats count them as; a project in one has that id as its status.
// No pjCols = the five as they always were. A project whose column is hidden or gone shows in the first shown column that works the same way.
const LIKE = { idea: 'Ideas', planned: 'Planned', active: 'In progress', blocked: 'Blocked / waiting' };
export function pjCols() {
  const out = [], seen = new Set();
  for (const c of Array.isArray(car?.pjCols) ? car.pjCols : []) {
    const id = String(c?.id || '');
    if (seen.has(id) || !(PSTATUS[id] || /^c-[a-z0-9]{3,12}$/.test(id))) continue;
    seen.add(id);
    out.push({ id, name: String(c.name || '').trim().slice(0, 40) || PSTATUS[id] || 'Column', like: PSTATUS[id] ? id : LIKE[c.like] ? c.like : 'planned',
      off: id !== 'done' && !!c.off, own: !PSTATUS[id] });
  }
  for (const id of Object.keys(PSTATUS)) {
    if (seen.has(id)) continue;
    const at = id === 'done' ? -1 : out.findIndex(c => c.id === 'done');
    out.splice(at < 0 ? out.length : at, 0, { id, name: PSTATUS[id], like: id, off: false, own: false });
  }
  return out;
}
export const shownCols = () => pjCols().filter(c => !c.off);
/** a status's name on this car's board */
export const stName = (st) => pjCols().find(c => c.id === st)?.name || PSTATUS[st] || st || '';
/** which built-in status a status counts as (own columns: their "works like") */
export const stLike = (st) => pjCols().find(c => c.id === st)?.like || (PSTATUS[st] ? st : 'planned');
/** the board column a project shows in */
export function colOf(p) {
  const cs = shownCols();
  if (cs.some(c => c.id === p.status)) return p.status;
  const like = stLike(p.status);
  return (cs.find(c => c.like === like) || cs.find(c => c.id !== 'done') || cs[0]).id;
}
/** where a new project goes: Planned, or the first shown column like it */
export const newCol = () => colOf({ status: 'planned' });
const PRIO = { high: 'High', normal: 'Normal', low: 'Low' };
const PRIO_N = { high: 0, normal: 1, low: 2 };
export const localDay = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const pjSort = (a, b) => (PRIO_N[a.priority] ?? 1) - (PRIO_N[b.priority] ?? 1) || (a.target || '9999').localeCompare(b.target || '9999') || (b.updated || '').localeCompare(a.updated || '');
export const overdue = (p) => !!p.target && p.status !== 'done' && p.target < localDay();
// Boards keep a hand-made order per column: `rank` (0, 1, 2… within its column) on projects and checklists, set by dragging.
// Cards without a rank (never dragged) come after the ranked ones, in the default order.
export const rk = (x) => x.rank ?? 1e9;
const PJ_SORT = {
  manual: ['My order (drag cards)', (a, b) => rk(a) - rk(b) || pjSort(a, b)],
  priority: ['Priority, then target date', pjSort],
  target: ['Target date', (a, b) => (a.target || '9999').localeCompare(b.target || '9999') || pjSort(a, b)],
  progress: ['Progress', (a, b) => ws.projectStats(b.id).pct - ws.projectStats(a.id).pct || pjSort(a, b)],
  updated: ['Recently changed', (a, b) => (b.updated || '').localeCompare(a.updated || '')],
  title: ['Name', (a, b) => String(a.title || '').localeCompare(String(b.title || ''))],
};
export const pjOrder = PJ_SORT.manual[1];
// change a record's fields without a change event each (merging still needs `updated`); one ws.update…(id, {}) afterwards saves them
export const touch = (o, f) => { if (o) Object.assign(o, f, { updated: new Date().toISOString() }); };
/** put `id` into a column's order just before `before` (null = at the end) and store the ranks that changed */
export function rankInto(items, id, before, update) {
  const ids = items.map(x => x.id).filter(x => x !== id);
  const i = before ? ids.indexOf(before) : -1;
  ids.splice(i < 0 ? ids.length : i, 0, id);
  ids.forEach((x, n) => { const it = items.find(y => y.id === x); if (!it || it.rank !== n) update(x, { rank: n }); });
}
/** drag and drop on a board (.pj-col[data-col] with .pj-card[data-id]): shows where the card lands (above / below a card)
 *  and calls drop(id, column, beforeId | null). Dropping a card on itself does nothing. */
export function boardDrag(el, type, drop) {
  let mark = null, self = false;
  const clear = () => { mark?.classList.remove('drop-above', 'drop-below'); mark = null; };
  for (const col of $$('.pj-col', el)) {
    col.ondragover = (e) => {
      if (!e.dataTransfer.types.includes(type)) return;
      e.preventDefault();
      col.classList.add('over');
      const card = e.target.closest('.pj-card');
      clear();
      self = !!card?.classList.contains('dragging');
      if (card && !self) { const r = card.getBoundingClientRect(); mark = card; card.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below'); }
    };
    col.ondragleave = (e) => { if (!col.contains(e.relatedTarget)) { col.classList.remove('over'); clear(); } };
    col.ondrop = (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const id = e.dataTransfer.getData(type);
      let before = mark ? (mark.classList.contains('drop-above') ? mark : mark.nextElementSibling) : null;
      if (before?.dataset.id === id) before = before.nextElementSibling;
      clear();
      if (id && !self) drop(id, col.dataset.col, before?.dataset.id || null);
      self = false;
    };
  }
}
export const pct = (x) => Math.round(x * 100) + '%';

export function openProjects() { openTab({ id: 'projects', type: 'projects', title: 'Projects' }); }
export function openProject(id) { openTab({ id: 'pj:' + id, type: 'project', pid: id }); }
export function newProject(fields = {}) {
  if (!canEdit()) return toast(`View only: you can't add projects to ${car.name}`);
  const p = ws.addProject({ parts: state.part ? [state.part] : [], status: newCol(), ...fields });
  ws.addProjectLog(p.id, 'Project created');
  openProject(p.id);   // renders synchronously, so the title can take focus right away
  const ti = $('#view-doc .pj-title');
  if (ti) { ti.focus(); ti.select(); }
  return p;
}
function setProjectStatus(p, status) {
  if (!pjCols().some(c => c.id === status) || p.status === status) return;
  const from = p.status;
  ws.updateProject(p.id, { status, finished: status === 'done' ? localDay() : '' });
  ws.addProjectLog(p.id, `Status: ${stName(from)} → ${stName(status)}`);
}

export function leftProjects(el, q = '') {
  el.innerHTML = `
    <div class="lp-head"><div class="lp-row"><input class="lp-q" placeholder="Filter projects…" value="${esc(q)}"><button class="btn primary sm" id="pn">+ New</button></div>
      <div class="lp-row" style="margin-top:4px"><button class="btn sm" id="pb" style="flex:1">Open project board</button></div></div>
    <div class="lp-body" id="plist"></div>`;
  $('#pn', el).onclick = () => newProject();
  $('#pb', el).onclick = openProjects;
  const draw = () => {
    const f = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#plist', el);
    list.innerHTML = '';
    const items = ws.projects.filter(p => !f || [p.title, p.goal, ...(p.parts || []).map(pname)].join(' ').toLowerCase().includes(f));
    if (!items.length) list.innerHTML = `<div class="empty">${ws.projects.length ? 'Nothing matches.' : 'No projects yet. A project is something you\'re working towards, like “Brake lines + tires” or “Pass inspection”. Hang its checklists, parts to buy and notes on it and watch the progress bar fill up.'}</div>`;
    // the board's columns in its order, Done last
    for (const st of [...shownCols().filter(c => c.id !== 'done'), { id: 'done' }].map(c => c.id)) {
      const g = items.filter(p => colOf(p) === st).sort(pjOrder);
      if (!g.length) continue;
      list.append(h(`<div class="grp-h">${esc(stName(st))} <span class="faint">${g.length}</span></div>`));
      for (const p of (st === 'done' ? g.slice(0, 8) : g)) {
        const s = ws.projectStats(p.id);
        const row = h(`<div class="li li-col ${state.active === 'pj:' + p.id ? 'active' : ''}"><span>${p.priority === 'high' ? '<span class="pj-hi" title="High priority">!</span>' : ''}${esc(p.title || '(untitled)')}</span>
          <span class="sub">${s.total ? pct(s.pct) + ' done' : 'nothing linked yet'}${p.target && p.status !== 'done' ? ` · <span class="${overdue(p) ? 'overdue' : ''}">due ${esc(fmtDate(p.target))}</span>` : ''}${s.toBuy ? ` · ${s.toBuy} to buy` : ''}</span>
          <div class="progress" style="width:100%;margin:3px 0 0;height:3px"><div style="width:${s.pct * 100}%"></div></div></div>`);
        row.onclick = () => openProject(p.id);
        list.append(row);
      }
    }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

export function renderProjects(el, t) {
  const showDone = t.showDone ?? true;
  const sortBy = PJ_SORT[store.get('pjSortBy', 'manual')] ? store.get('pjSortBy', 'manual') : 'manual';
  const sorted = (st) => ws.projects.filter(p => colOf(p) === st).sort(PJ_SORT[sortBy][1]);
  const cols = shownCols().filter(c => showDone || c.id !== 'done').map(c => c.id);
  const open = ws.projects.filter(p => p.status !== 'done');
  const count = (...st) => ws.projects.filter(p => st.includes(stLike(p.status))).length;
  const spentOn = (ps) => ps.reduce((a, p) => a + ws.projectStats(p.id).spent, 0);
  el.innerHTML = `<div class="hist pj-wrap">
    <h1>Projects<span class="h-car"> · ${esc(car.name)}</span></h1>
    <div class="shop-summary">
      <div class="stat"><b>${count('active')}</b><span>in progress</span></div>
      <div class="stat"><b>${count('planned', 'idea')}</b><span>planned & ideas</span></div>
      <div class="stat"><b>${count('blocked')}</b><span>blocked / waiting</span></div>
      <div class="stat"><b>${open.filter(overdue).length}</b><span>past target date</span></div>
      <div class="stat"><b>${fmtMoney(open.reduce((a, p) => a + ws.projectStats(p.id).toBuyCost, 0))}</b><span>still to buy</span></div>
      <div class="stat"><b>${count('done')}</b><span>done</span></div>
      <div class="stat total"><b>${fmtMoney(spentOn(ws.projects))}</b><span>total spent on projects</span>${spentSplit(ws.projects.flatMap(p => ws.projectStats(p.id).spentBy))}</div>
    </div>
    <form class="filters" id="pjadd" autocomplete="off"><input class="field" name="title" placeholder="New project, e.g. “Replace brake lines”, then Enter" style="max-width:340px"><button class="btn sm primary">+ Add project</button>
      <span class="spacer"></span><label class="row small">Sort <select class="field" id="pjsort" style="width:auto">${Object.entries(PJ_SORT).map(([k, [v]]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="row small"><input type="checkbox" id="pjdone" ${showDone ? 'checked' : ''}> Show done</label>
      ${canEdit() ? '<button type="button" class="btn sm" id="pjcols" title="Rename, move, hide or add columns">Columns…</button>' : ''}</form>
    <div class="pj-board" style="--cols:${cols.length}">${cols.map(st => `<div class="pj-col" data-col="${esc(st)}"><div class="pj-col-h">${esc(stName(st))}<span class="faint">${sorted(st).length}</span>${colSpent(spentOn(sorted(st)))}</div><div class="pj-cards"></div></div>`).join('')}</div>
    <p class="small" style="margin-top:10px">Drag a card to another column to change its status, or up and down in a column to put them in your own order (Sort: My order). Open a project to hang checklists, parts to get, notes and logged work on it.</p>
  </div>`;
  $('#pjadd', el).onsubmit = (e) => {
    e.preventDefault();
    const v = e.target.title.value.trim();
    if (!v) return;
    const p = ws.addProject({ title: v, parts: [], status: newCol() });
    ws.addProjectLog(p.id, 'Project created');
    renderProjects(el, t);
    $('#pjadd [name=title]', el).focus();
  };
  $('#pjdone', el).onchange = (e) => { t.showDone = e.target.checked; renderProjects(el, t); };
  $('#pjsort', el).onchange = (e) => { store.set('pjSortBy', e.target.value); renderProjects(el, t); };
  const pc = $('#pjcols', el);
  if (pc) pc.onclick = () => editColumns(() => renderProjects(el, t));
  for (const col of $$('.pj-col', el)) $('.pj-cards', col).append(...sorted(col.dataset.col).map(projectCard));
  boardDrag(el, 'text/x-project', (id, st, before) => {
    const p = ws.project(id);
    if (!p || !canEdit()) return;
    // dragging while sorted some other way: keep what's on screen as your own order first, then move the card
    if (sortBy !== 'manual') {
      for (const c of shownCols()) sorted(c.id).forEach((x, n) => { if (x.rank !== n) touch(x, { rank: n }); });
      store.set('pjSortBy', 'manual');
      toast('Sort is now My order: the board keeps the order you drag');
    }
    const into = ws.projects.filter(x => colOf(x) === st).sort(pjOrder);
    setProjectStatus(p, st);
    rankInto(into, id, before, (x, f) => touch(ws.project(x), f));
    ws.updateProject(id, {});   // one change event (and save) for all the ranks
    renderProjects(el, t);
  });
}
/** Board columns (request 52): rename, move, hide / show the built-in ones, add your own and take them out. Saved with the car, so
 *  everyone it's shared with gets the same board. A column with projects in it can only go once they're moved somewhere else. */
export function editColumns(after = () => {}) {
  if (!canEdit()) return toast(`View only: you can't change ${car.name}'s board`);
  let moving = null;   // the column whose projects are being moved before it's hidden / taken out
  const n = (id) => ws.projects.filter(p => p.status === id).length;
  const put = (cols) => {
    car.pjCols = cols.map(({ id, name, like, off, own }) => ({ id, name, ...(own ? { like } : {}), ...(off ? { off: true } : {}) }));
    carChanged();
    after();
    if (state.left === 'projects') renderLeft();
    draw();
  };
  const likeSel = (v, attrs = '') => `<select class="field pc-like" ${attrs} title="What it counts as in the board's numbers (in progress, planned…)">${Object.entries(LIKE).map(([k, x]) => `<option value="${k}" ${v === k ? 'selected' : ''}>counts as ${x.toLowerCase()}</option>`).join('')}</select>`;
  const draw = () => {
    const cols = pjCols(), box = $('#pc-body');
    if (!box) return;
    const shown = cols.filter(c => !c.off);
    const custom = ws.projects.some(p => !PSTATUS[p.status]);
    box.innerHTML = `<div class="small" style="margin-bottom:8px">The project board's columns, left to right. Rename them, move them, hide the ones you don't use or add your own
      (“Waiting on parts”, “At the shop”…). The board is the same for everyone ${esc(car.name)} is shared with.</div>
      <div class="pc-list">${cols.map((c, i) => `<div class="pc-row${c.off ? ' off' : ''}" data-id="${esc(c.id)}">
        <span class="pc-mv"><button class="hbtn" data-up title="Move left" ${i ? '' : 'disabled'}>↑</button><button class="hbtn" data-down title="Move right" ${i < cols.length - 1 ? '' : 'disabled'}>↓</button></span>
        <input class="field pc-name" value="${esc(c.name)}" maxlength="40" ${c.off ? 'title="Hidden column"' : ''}>
        ${c.own ? likeSel(c.like) : `<span class="small faint pc-base">${c.id === 'done' ? 'Mark done puts projects here' : 'built in'}</span>`}
        <span class="small faint pc-n">${[n(c.id) ? `${n(c.id)} project${n(c.id) === 1 ? '' : 's'}` : '', c.off ? 'hidden' : ''].filter(Boolean).join(' · ')}</span>
        ${c.id === 'done' ? '<span class="pc-x"></span>' : c.own ? `<button class="hbtn pc-x" data-rm title="Take this column out">✕</button>`
          : `<button class="hbtn pc-x" data-eye title="${c.off ? 'Show it on the board' : 'Hide it from the board'}">${c.off ? I.eyeoff : I.eye}</button>`}
      </div>${moving === c.id ? `<div class="pc-move small">Its ${n(c.id)} project${n(c.id) === 1 ? ' goes' : 's go'} to
        <select class="field" id="pc-to" style="width:auto">${shown.filter(x => x.id !== c.id).map(x => `<option value="${esc(x.id)}" ${x.like === c.like ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <button class="btn sm primary" data-go>Move them and ${c.own ? 'take it out' : 'hide it'}</button><button class="btn sm" data-stop>Cancel</button></div>` : ''}`).join('')}</div>
      <form class="pc-add" autocomplete="off"><input class="field" name="name" maxlength="40" placeholder="New column, e.g. Waiting on parts">${likeSel('planned', 'name="like"')}<button class="btn sm primary">${I.plus}Add column</button></form>
      <div class="row" style="margin-top:10px;gap:6px"><button class="btn sm" data-reset ${custom ? 'disabled title="Some projects are in your own columns: move them first"' : ''}>Back to the usual columns</button>
        <span class="spacer"></span><button class="btn sm primary" data-close>Done</button></div>`;
    const idx = (row) => cols.findIndex(c => c.id === row.dataset.id);
    $$('.pc-row', box).forEach(row => {
      const i = idx(row), c = cols[i];
      const swap = (j) => { if (j < 0 || j >= cols.length) return; [cols[i], cols[j]] = [cols[j], cols[i]]; put(cols); };
      $('[data-up]', row).onclick = () => swap(i - 1);
      $('[data-down]', row).onclick = () => swap(i + 1);
      $('.pc-name', row).onchange = (e) => { c.name = e.target.value.trim() || PSTATUS[c.id] || 'Column'; put(cols); };
      const lk = $('.pc-like', row);
      if (lk) lk.onchange = () => { c.like = lk.value; put(cols); };
      const gone = () => { if (c.own) cols.splice(i, 1); else c.off = true; put(cols); };
      const ask = () => {
        if (!c.off && !shown.some(x => x.id !== 'done' && x.id !== c.id)) return toast('Keep at least one column besides Done');
        if (n(c.id)) { moving = c.id; draw(); } else gone();
      };
      const eye = $('[data-eye]', row);
      if (eye) eye.onclick = () => { if (c.off) { c.off = false; put(cols); } else ask(); };
      const rm = $('[data-rm]', row);
      if (rm) rm.onclick = ask;
    });
    const go = $('[data-go]', box);
    if (go) go.onclick = () => {
      const c = cols.find(x => x.id === moving), to = $('#pc-to', box).value;
      for (const p of ws.projects.filter(p => p.status === moving)) setProjectStatus(p, to);
      moving = null;
      if (c.own) cols.splice(cols.indexOf(c), 1); else c.off = true;
      put(cols);
    };
    const stop = $('[data-stop]', box);
    if (stop) stop.onclick = () => { moving = null; draw(); };
    $('.pc-add', box).onsubmit = (e) => {
      e.preventDefault();
      const name = e.target.name.value.trim();
      if (!name) return;
      const at = cols.findIndex(c => c.id === 'done');
      cols.splice(at < 0 ? cols.length : at, 0, { id: 'c-' + Math.random().toString(36).slice(2, 8), name: name.slice(0, 40), like: e.target.like.value, off: false, own: true });
      put(cols);
      $('.pc-add [name=name]')?.focus();
    };
    $('[data-reset]', box).onclick = () => { if (!confirm('Go back to Ideas / Planned / In progress / Blocked / Done, with their usual names?')) return; car.pjCols = null; carChanged(); after(); if (state.left === 'projects') renderLeft(); draw(); };
    $('[data-close]', box).onclick = closeModal;
  };
  openModal('Board columns', '<div id="pc-body"></div>', true);
  draw();
}

function projectCard(p) {
  const s = ws.projectStats(p.id), nPh = ws.photosFor({ project: p.id }).length;
  const when = p.status === 'done' && p.finished ? `<span>done ${esc(fmtDate(p.finished))}</span>` : p.target ? `<span class="${overdue(p) ? 'overdue' : ''}">due ${esc(fmtDate(p.target))}</span>` : '';
  const c = h(`<div class="pj-card prio-${esc(p.priority || 'normal')}" draggable="${canEdit()}" data-id="${esc(p.id)}">
    <div class="t">${esc(p.title || '(untitled)')}</div>
    ${p.goal ? `<div class="g">${esc(p.goal.split('\n')[0].slice(0, 140))}</div>` : ''}
    <div class="progress"><div style="width:${s.pct * 100}%"></div></div>
    <div class="m">${s.total ? `<span>${pct(s.pct)}</span>` : ''}${s.steps ? `<span>${s.stepsDone}/${s.steps} steps</span>` : ''}${s.items ? `<span>${s.have}/${s.items} parts in hand</span>` : ''}${s.toBuy ? `<span class="status-need">${fmtMoney(s.toBuyCost)} to buy</span>` : ''}${nPh ? `<span title="Photos">${ic('camera')}${nPh}</span>` : ''}${p.budget ? `<span>${fmtMoney(s.spent)} of ${esc(p.budget)}</span>` : s.spent ? `<span>${fmtMoney(s.spent)} spent</span>` : ''}${when}</div>
    ${(p.parts || []).length ? `<div class="chips" style="margin-top:5px">${p.parts.slice(0, 3).map(pid => `<span class="chip-x part" style="padding-right:7px">${esc(pname(pid))}</span>`).join('')}${p.parts.length > 3 ? `<span class="faint small">+${p.parts.length - 3}</span>` : ''}</div>` : ''}
  </div>`);
  c.ondragstart = (e) => { e.dataTransfer.setData('text/x-project', p.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
  c.ondragend = () => c.classList.remove('dragging');
  c.onclick = () => openProject(p.id);
  return c;
}

// a picture pasted anywhere on an open project page goes in its Photos
let addToOpen = null;
document.addEventListener('paste', (e) => {
  if (!addToOpen || !ws || !canEdit() || state.tabs.find(x => x.id === state.active)?.type !== 'project') return;
  if (!$('#modal').classList.contains('hidden') || document.querySelector('.lightbox, .gm')) return;
  const fs = pastedPhotos(e);
  if (fs.length) { e.preventDefault(); addToOpen(fs); }
});
export function renderProject(el, t) {
  const p = ws.project(t.pid);
  addToOpen = null;
  if (!p) { el.innerHTML = '<div class="doc"><h1>Project deleted</h1></div>'; return; }
  const s = ws.projectStats(p.id), L = ws.linked(p.id);
  const labelOf = { checklists: c => c.title, shopping: x => x.name || '(unnamed)', notes: n => n.title, history: e => `${e.title || '(untitled job)'} · ${fmtDate(e.date)}` };
  const linkSel = (k, what) => {
    const xs = (ws.data[k] || []).filter(x => !x.project);
    return xs.length ? `<select class="field pj-link" data-k="${k}"><option value="">Link existing ${what}…</option>${xs.map(x => `<option value="${esc(x.id)}">${esc(labelOf[k](x))}</option>`).join('')}</select>` : '';
  };
  const unl = (k, id) => `<button class="hbtn" data-unlink="${k}:${esc(id)}" title="Take it out of this project (it isn't deleted)">✕</button>`;
  const budget = money(p.budget);
  // checklists and notes can be expanded in place (remembered per item in localStorage)
  const exp = new Set(store.get('pjExp', []));
  const expBtn = (k) => `<button class="hbtn pj-exp${exp.has(k) ? ' open' : ''}" data-exp="${esc(k)}" title="${exp.has(k) ? 'Collapse' : 'Expand'}">▸</button>`;
  const expBody = (k) => exp.has(k) ? `<div class="pj-detail" data-detail="${esc(k)}"></div>` : '';
  el.innerHTML = `<div class="hist pj">
    <div class="row" style="flex-wrap:wrap;row-gap:6px"><input class="title pj-title" value="${esc(p.title)}" placeholder="Project name">
      ${p.status === 'done' ? '<button class="btn" data-a="reopen">Reopen</button>' : '<button class="btn primary" data-a="done">Mark done</button>'}
      <button class="btn" data-a="board">Board</button><button class="btn" data-a="print" title="A printable sheet with the steps, parts, part numbers and tools">Job sheet</button><button class="btn danger" data-a="del">Delete</button></div>
    <div class="pj-fields">
      <label>Status<select class="field" data-f="status">${[...shownCols(), ...(shownCols().some(c => c.id === p.status) ? [] : [{ id: p.status, name: stName(p.status) + ' (hidden column)' }])].map(c => `<option value="${esc(c.id)}" ${p.status === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Priority<select class="field" data-f="priority">${Object.entries(PRIO).map(([k, v]) => `<option value="${k}" ${(p.priority || 'normal') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Target date<input class="field ${overdue(p) ? 'overdue' : ''}" type="date" data-f="target" value="${esc(p.target || '')}"></label>
      <label>Budget<input class="field" data-f="budget" value="${esc(p.budget || '')}" placeholder="$"></label>
    </div>
    <label class="pj-goal">Goal: what “done” looks like<textarea class="field" data-f="goal" data-size="pj-goal" rows="3" placeholder="e.g. All four brake lines replaced with stainless, system bled, pedal firm, no pull under hard braking.">${esc(p.goal || '')}</textarea></label>
    <div class="progress" style="height:6px;margin:12px 0 4px"><div style="width:${s.pct * 100}%"></div></div>
    <div class="small">${s.total ? `<b style="color:var(--text)">${pct(s.pct)}</b> ${s.steps ? ` · ${s.stepsDone} of ${s.steps} steps done` : ''}${s.items ? ` · ${s.have} of ${s.items} parts in hand` : ''}` : 'Progress fills in as you add checklist steps and parts below.'}${s.toBuy ? ` · <span class="status-need">${s.toBuy} to buy (${fmtMoney(s.toBuyCost)})</span>` : ''} · ${fmtMoney(s.spent)} spent${p.budget ? ` of ${esc(p.budget)} budget${budget && s.spent + s.toBuyCost > budget ? ' <span class="overdue">(heading over budget)</span>' : ''}` : ''}</div>
    ${spentSplit(s.spentBy, true)}
    <div class="pj-sec"><div class="pj-sec-h">Parts of the car</div><div class="chips" id="pjparts"></div></div>
    <div class="pj-sec" id="pjphotos"><div class="pj-sec-h">${I.camera} Photos <span class="faint" data-n>${ws.photosFor({ project: p.id }).length}</span><span class="spacer"></span><span class="small ph-status"></span>${canEdit() ? '<button class="btn sm" data-a="photo">+ Add photos</button>' : ''}</div></div>
    <div class="pj-sec"><div class="pj-sec-h">${I.manual} Manual pages <span class="faint">${(p.manuals || []).length}</span><span class="spacer"></span><button class="btn sm" data-a="findman">Find in manual…</button></div>
      ${(p.manuals || []).map(x => `<div class="pj-row"><span class="grow" data-page="${esc(x.m)}:${+x.p}">${ic('page')}${esc(x.title || 'Manual page')} ${mBadge(x.m)}</span><span class="small">${esc(manual.pageTitle[x.m + ':' + x.p]?.split(' › ').slice(-2, -1)[0] || '')}</span><button class="hbtn" data-unman="${esc(x.m)}:${+x.p}" title="Take it off this project">✕</button></div>`).join('') || '<div class="empty">No manual pages yet. On any manual page, use “+ Add to project”.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.checklists} Checklists <span class="faint">${L.checklists.length}</span><span class="spacer"></span>${linkSel('checklists', 'checklist')}<button class="btn sm" data-a="newck">+ New checklist</button><button class="btn sm" data-a="newdg" title="A troubleshooting flowchart for this project">+ Troubleshoot</button></div>
      ${L.checklists.map(c => { const s = ckSum(c); return `<div class="pj-row">${expBtn('ck:' + c.id)}<span class="grow" data-open="ck:${esc(c.id)}">${ic(isDiag(c) ? 'diag' : 'checklists')}${esc(c.title)}</span><span class="small" title="${esc(s.text)}">${esc(s.short)}</span><div class="progress"><div style="width:${s.pct * 100}%"></div></div>${unl('checklists', c.id)}</div>${expBody('ck:' + c.id)}`; }).join('') || '<div class="empty">No checklists yet: the steps to get there.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.shopping} Parts &amp; tools to get <span class="faint">${L.shopping.length}</span><span class="spacer"></span>${linkSel('shopping', 'item')}<button class="btn sm" data-a="shop">Shopping list</button></div>
      ${L.shopping.map(x => `<div class="pj-row"><span class="grow" data-open="shop:">${ic('shopping')}${esc(x.name || '(unnamed)')}${(+x.qty || 1) > 1 ? ` ×${esc(x.qty)}` : ''}</span><span class="small">${esc(x.price || '')}</span><select class="field" data-shopst="${esc(x.id)}">${[['need', 'To buy'], ['ordered', 'Ordered'], ['have', 'Have it']].map(([k, v]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${carPeople().length && x.status !== 'need' ? buyerSel(x.buyer || '', `class="field" data-shopbuy="${esc(x.id)}" title="Who bought it"`) : ''}${unl('shopping', x.id)}</div>`).join('')}
      <form class="ck-add" id="pjshop" autocomplete="off"><input class="field" name="name" placeholder="Add a part or tool to get, e.g. 3/16 in. brake line, 25 ft"><select class="field" name="kind" style="width:auto"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select><input class="field" name="price" placeholder="$ price" style="width:90px"><button class="btn sm primary">Add</button></form></div>
    <div class="pj-sec"><div class="pj-sec-h">${I.toolbox} Tools <span class="faint">${(p.tools || []).length + L.shopping.filter(x => x.kind === 'tool').length}</span><span class="spacer"></span>${toolSel(p, L)}<button class="btn sm" data-a="toolbox">Toolbox</button></div>
      ${(p.tools || []).map(r => { const x = toolbox.tool(r.id); const forThis = !x?.owner && x?.from?.project === p.id && x?.from?.car === car.id; const whose = x?.owner || (r.owner && r.owner !== me.user ? r.owner : '');
        return `<div class="pj-row"><span class="grow" data-tool="${esc(r.id)}">${ic('toolbox')}${esc(x?.name || r.name)}${whose ? ` <span class="owner-tag">${x?.co ? 'co-owned with ' + esc(whose) : esc(whose) + "'s"}</span>` : ''}</span><span class="small">${!x ? (whose ? `in ${esc(whose)}'s toolbox · $0 here` : 'not in your toolbox') : forThis ? `bought for this project${x.price ? ' · ' + esc(x.price) : ''}` : x.co ? 'co-owned · $0 here' : x.owner ? 'shared with you · $0 here' : 'owned · $0 here'}</span><button class="hbtn" data-untool="${esc(r.id)}" title="Take it off this project">✕</button></div>`; }).join('')}
      ${L.shopping.filter(x => x.kind === 'tool').map(x => `<div class="pj-row"><span class="grow" data-open="shop:">${ic('shopping')}${esc(x.name || '(unnamed)')}</span><span class="small">${x.status === 'need' ? 'to buy' : `bought for this project${x.buyer && carPeople().length ? ' by ' + esc(youOr(x.buyer).replace(/^You$/, 'you')) : ''}`}${x.price ? ' · ' + esc(x.price) : ''}</span></div>`).join('')}
      ${toolHints(p, L)}
      ${(p.tools || []).length || L.shopping.some(x => x.kind === 'tool') ? '' : '<div class="empty">No tools yet. Add the ones you own from your toolbox (they cost this project nothing). Tools you need to buy go under Parts &amp; tools to get as type Tool; they count in the spending and join your toolbox once bought.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.notes} Notes <span class="faint">${L.notes.length}</span><span class="spacer"></span>${linkSel('notes', 'note')}<button class="btn sm" data-a="newnote">+ New note</button></div>
      ${L.notes.map(n => `<div class="pj-row">${expBtn('note:' + n.id)}<span class="grow" data-open="note:${esc(n.id)}">${ic('notes')}${esc(n.title)}</span><span class="small">${timeAgo(n.updated)}</span>${unl('notes', n.id)}</div>${expBody('note:' + n.id)}`).join('') || '<div class="empty">No notes yet.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">${I.history} Work logged <span class="faint">${L.history.length}</span><span class="spacer"></span>${linkSel('history', 'entry')}<button class="btn sm" data-a="log">+ Log a job</button></div>
      ${L.history.map(e => `<div class="pj-row"><span class="grow" data-open="hist:${esc(e.id)}">${esc(e.title || '(untitled job)')}</span><span class="small">${esc(fmtDate(e.date))}${e.cost ? ' · ' + esc(costText(e.cost)) : ''}${e.status !== 'done' ? ' · ' + esc(STATUS[e.status] || e.status) : ''}</span>${unl('history', e.id)}</div>`).join('') || '<div class="empty">Nothing logged yet. Jobs logged here also go in the service history.</div>'}</div>
    <div class="pj-sec"><div class="pj-sec-h">Progress log</div>
      <div class="tl-actions" style="margin:0 0 6px"><input class="field" id="pjlog" placeholder="What happened? e.g. Front lines done; rears need a flaring tool"><button class="btn sm" data-a="addlog">Add update</button></div>
      <div class="tl-log" style="border:none;padding:0">${[...(p.log || [])].reverse().map(l => `<div><span class="faint">${esc(fmtStamp(l.at))}</span> ${esc(l.text)}</div>`).join('') || '<span class="faint">No updates yet.</span>'}</div></div>
  </div>`;
  const rerender = () => renderProject(el, t);
  const saveTitle = (e) => { if (e.target.value !== p.title) { ws.updateProject(p.id, { title: e.target.value }); renderTabs(); } };
  $('.pj-title', el).oninput = debounce(saveTitle, 300);
  $('.pj-title', el).onchange = saveTitle;
  $('.pj-title', el).onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  $$('[data-f]', el).forEach(inp => inp.onchange = () => {
    const k = inp.dataset.f, v = inp.value.trim();
    if (k === 'status') setProjectStatus(p, v); else ws.updateProject(p.id, { [k]: v });
    if (k !== 'goal') rerender();
  });
  const pc = $('#pjparts', el);
  (p.parts || []).forEach(pid => {
    const x = h(`<span class="chip-x part" title="Show it on the car">${esc(pname(pid))}<button type="button" title="Remove">✕</button></span>`);
    x.onclick = (e) => { if (e.target.tagName === 'BUTTON') return; showTab('garage'); selectPart(pid, { focus: true }); };
    $('button', x).onclick = () => { ws.updateProject(p.id, { parts: p.parts.filter(z => z !== pid) }); rerender(); };
    pc.append(x);
  });
  pc.append(partPicker({ adder: true, placeholder: '+ part', exclude: p.parts || [], onChange: (id) => { ws.updateProject(p.id, { parts: [...(p.parts || []), id] }); rerender(); } }));
  const act = (a, fn) => { const b = $(`[data-a=${a}]`, el); if (b) b.onclick = fn; };
  act('done', () => finishProject(p, el, t));
  act('print', () => jobSheetDialog(projectSheet(p)));
  act('reopen', () => { setProjectStatus(p, colOf({ status: 'active' })); rerender(); });
  act('board', openProjects);
  act('del', () => {
    if (!confirm(`Delete the project “${p.title}”? Its checklists, notes, shopping items and logged work are kept, just no longer grouped; its photos go with it. You can put it back from Garage › Trash.`)) return;
    ws.deleteProject(p.id);
    closeTab(t.id);
    trashed(p.id, `Project “${p.title}”`);
  });
  act('newck', () => openChecklist(ws.addChecklist({ title: p.title + ' – steps', part: p.parts?.[0] || null, project: p.id }).id));
  act('newdg', () => newTroubleshooting({ title: p.title + ' – troubleshooting', part: p.parts?.[0] || null, project: p.id, symptom: p.goal || '' }));
  act('shop', () => openShopping());
  act('newnote', () => openNote(ws.addNote({ title: p.title + ' – notes', parts: [...(p.parts || [])], project: p.id }).id, true));
  act('log', () => openHistory({ draft: { title: p.title, parts: [...(p.parts || [])], by: 'me', kind: 'project', status: 'in-progress', project: p.id } }));
  const addLog = () => { const v = $('#pjlog', el).value.trim(); if (v) { ws.addProjectLog(p.id, v); rerender(); } };
  act('addlog', addLog);
  $('#pjlog', el).onkeydown = (e) => { if (e.key === 'Enter') addLog(); };
  $('#pjshop', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.name.value.trim()) return;
    const own = f.kind.value === 'tool' && toolbox.owned(f.name.value);
    if (own && confirm(own.co ? `You co-own “${own.name}” with ${own.owner}. Use that on this project instead of buying another?` : own.owner ? `${own.owner} shares “${own.name}” with you. Use that on this project instead of buying another?` : `You already have “${own.name}” in your toolbox. Use that on this project instead of buying another?`)) { addProjectTool(p, own); rerender(); return; }
    ws.addShop({ name: f.name.value.trim(), kind: f.kind.value, price: f.price.value.trim(), part: p.parts?.[0] || null, project: p.id });
    rerender();
    $('#pjshop [name=name]', el)?.focus();
  };
  $$('[data-shopst]', el).forEach(x => x.onchange = () => { ws.updateShop(x.dataset.shopst, { status: x.value }); rerender(); });
  $$('[data-shopbuy]', el).forEach(x => x.onchange = () => { ws.updateShop(x.dataset.shopbuy, { buyer: x.value }); rerender(); });
  $$('.pj-link', el).forEach(x => x.onchange = () => { if (x.value) { ws.setProject(x.dataset.k, x.value, p.id); rerender(); } });
  $$('[data-unlink]', el).forEach(b => b.onclick = () => { const [k, id] = b.dataset.unlink.split(':'); ws.setProject(k, id, null); rerender(); });
  $$('[data-page]', el).forEach(r => r.onclick = () => { const [m, pg] = r.dataset.page.split(':'); openPage(m, +pg, r.textContent.trim()); });
  $$('[data-unman]', el).forEach(b => b.onclick = () => { const [m, pg] = b.dataset.unman.split(':'); ws.toggleProjectManual(p.id, { m, p: +pg }); rerender(); });
  act('toolbox', () => openToolbox());
  $$('.pj-toolsel', el).forEach(x => x.onchange = () => { const tl = toolbox.tool(x.value); if (tl) { addProjectTool(p, tl); rerender(); } });
  $$('[data-addtool]', el).forEach(b => b.onclick = () => { const tl = toolbox.tool(b.dataset.addtool); if (tl) { addProjectTool(p, tl); rerender(); } });
  $$('[data-untool]', el).forEach(b => b.onclick = () => { ws.updateProject(p.id, { tools: (p.tools || []).filter(r => r.id !== b.dataset.untool) }); rerender(); });
  $$('[data-tool]', el).forEach(r => r.onclick = () => openToolbox({ focus: r.dataset.tool }));
  const phs = $('#pjphotos', el), phSt = $('.ph-status', phs);
  const grid = photoGrid({ project: p.id }, { empty: 'No photos yet. Add some, drop them here or paste one (Ctrl+V).', onChange: (n) => { $('[data-n]', phs).textContent = n; } });
  phs.append(grid.box);
  addToOpen = (files) => { phs.scrollIntoView({ block: 'nearest' }); grid.add(files, (m) => { phSt.textContent = m; }); };
  if (canEdit()) photoDrop(phs, addToOpen);
  act('photo', () => pickImages(addToOpen));
  act('findman', () => { setLeft('search'); if (isPhone()) setPane('left'); toast('Search the manual, open a page, then “+ Add to project”'); });
  $$('[data-exp]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.exp;
    exp.has(k) ? exp.delete(k) : exp.add(k);
    store.set('pjExp', [...exp].slice(-200));
    rerender();
  });
  $$('[data-detail]', el).forEach(box => {
    const [k, id] = box.dataset.detail.split(':');
    if (k === 'ck') {
      const c = ws.checklist(id);
      if (!c) return;
      if (isDiag(c)) {
        const S = suspects(c);
        box.innerHTML = (c.symptom ? `<div class="small" style="margin-bottom:3px">${esc(c.symptom)}</div>` : '') + (S.length ? S.map(s => `<div class="dg-s st-${esc(s.st || 'open')}" data-open="ck:${esc(c.id)}"><span class="dg-dot"></span><span class="grow">${esc(s.n.text)}<small>${esc(s.st ? DSTATUS[s.st] : 'Untested')}${s.n.parent ? ' · ' + esc(pathText(c, s.n).split(' › ').pop()) : ''}</small></span></div>`).join('') : '<div class="empty">No possible causes yet. Open it to build the flowchart.</div>');
        return;
      }
      box.innerHTML = c.items.length ? c.items.map(i => `<label class="pj-step${i.done ? ' done' : ''}"><input type="checkbox" data-step="${esc(i.id)}" ${i.done ? 'checked' : ''}><span>${esc(i.text)}</span></label>`).join('') : '<div class="empty">No steps yet. Open the checklist to add some.</div>';
      $$('[data-step]', box).forEach(cb => cb.onchange = () => {
        const it = c.items.find(i => i.id === cb.dataset.step);
        if (it) { it.done = cb.checked; ws.updateChecklist(c.id, {}); rerender(); }
      });
    } else {
      const n = ws.note(id);
      if (!n) return;
      box.innerHTML = `<div class="md pj-md">${n.body.trim() ? renderMarkdown(n.body) : '<span class="faint">Empty note.</span>'}</div>`;
      bindWikiLinks(box);
      $$('input[type=checkbox]', box).forEach(x => { x.disabled = !canEdit(); });
      // ticking a "- [ ]" box in the note updates its text, like the note's own Read view
      box.addEventListener('change', e => {
        if (e.target.type !== 'checkbox') return;
        const idx = $$('input[type=checkbox]', box).indexOf(e.target);
        let i = -1;
        ws.updateNote(n.id, { body: n.body.replace(/^(\s*[-*] )\[( |x|X)\]/gm, (all, pre) => (++i === idx ? `${pre}[${e.target.checked ? 'x' : ' '}]` : all)) });
      });
    }
  });
  $$('[data-open]', el).forEach(r => r.onclick = () => {
    const [k, id] = r.dataset.open.split(':');
    if (k === 'ck') openChecklist(id); else if (k === 'note') openNote(id); else if (k === 'hist') openHistory({ focus: id }); else openShopping();
  });
}
// ---- project tools: refs to a toolbox tool ({ id, name, owner }; name + owner are kept for people the car is shared with)
function addProjectTool(p, tl) {
  if ((p.tools || []).some(r => r.id === tl.id)) return;
  ws.updateProject(p.id, { tools: [...(p.tools || []), { id: tl.id, name: tl.name, owner: tl.owner || me.user }] });
}
/** toolbox tools already on the project: added from the toolbox, or bought on its own shopping items */
const projectToolIds = (p, L) => new Set([...(p.tools || []).map(r => r.id), ...L.shopping.map(x => Toolbox.shopId(car.id, x.id))]);
function toolSel(p, L) {
  const on = projectToolIds(p, L);
  const xs = toolbox.all.filter(x => !on.has(x.id)).sort((a, b) => !!a.owner - !!b.owner || a.name.localeCompare(b.name));
  return xs.length ? `<select class="field pj-link pj-toolsel"><option value="">Add from toolbox…</option>${xs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}${x.brand ? ' (' + esc(x.brand) + ')' : ''}${x.owner ? ` · ${esc(toolWhose(x))}` : ''}</option>`).join('')}</select>` : '';
}
/** tools the project's parts call for that are already in the toolbox: one click to add */
function toolHints(p, L) {
  const have = projectToolIds(p, L), seen = new Set();
  const hits = (p.parts || []).flatMap(pid => PART_BY_ID[pid]?.tools || []).map(n => toolbox.owned(n)).filter(x => x && !have.has(x.id) && !seen.has(x.id) && seen.add(x.id));
  return hits.length ? `<div class="small" style="margin-top:4px">From your toolbox for these parts: ${hits.map(x => `<button class="btn sm" data-addtool="${esc(x.id)}">+ ${esc(x.name)}${x.owner ? ` (${esc(toolWhose(x))})` : ''}</button>`).join(' ')}</div>` : '';
}
function finishProject(p, el, t) {
  setProjectStatus(p, 'done');
  if (!confirm(`“${p.title}” is done. Add it to the service history as a finished job too?`)) return renderProject(el, t);
  const s = ws.projectStats(p.id), L = ws.linked(p.id);
  const steps = L.checklists.flatMap(c => isDiag(c) ? suspects(c).filter(s => s.st === 'found').map(s => '- Found: ' + s.n.text) : c.items.filter(i => i.done).map(i => '- ' + i.text));
  const got = L.shopping.filter(x => x.status !== 'need').map(x => `- ${x.name}${x.price ? ' (' + x.price + ')' : ''}`);
  openHistory({ draft: {
    title: p.title, parts: [...(p.parts || [])], by: 'me', kind: 'project', status: 'done', cost: s.spent ? fmtMoney(s.spent) : '', project: p.id, refs: { projectSummary: true },
    notes: [p.goal, steps.length ? 'Done:\n' + steps.join('\n') : '', got.length ? 'Parts:\n' + got.join('\n') : ''].filter(Boolean).join('\n\n'),
  } });
}
