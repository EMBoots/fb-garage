// activity: split out of main.js (owner request 38); shared helpers and state come from main.js
import { $, $$, api, car, closeModal, esc, ic, openModal, timeAgo, ws, youOr } from '../main.js';
import { openFuel } from './fuel.js';
import { openGlovebox } from './glovebox.js';
import { openQuotes } from './quotes.js';
import { openChecklist } from './checklists.js';
import { openHistory } from './history.js';
import { openMaint } from './maint.js';
import { openNote } from './notes.js';
import { photoViewer } from './photos.js';
import { openProject } from './projects.js';
import { openShopping } from './shopping.js';
import { openTrash } from './trash.js';
import { openWear } from './wear.js';

// ---------------------------------------------------------------- Activity on a car (owner request 37)
// The server works out who added / changed / deleted what from each save (GET /api/cars/<id>/activity, newest first).
const ACT_KIND = { notes: ['notes', 'note'], checklists: ['checklists', 'checklist'], shopping: ['shopping', 'shopping item'], history: ['history', 'history entry'],
  projects: ['projects', 'project'], schedule: ['maint', 'maintenance item'], photos: ['camera', 'photo'], fuel: ['fuel', 'fill-up'],
  glovebox: ['glovebox', 'glovebox entry'], quotes: ['bs', 'quote check'], orders: ['box', 'RockAuto order'], wear: ['ruler', 'wear measurement'] };
const ACT_VERB = { added: 'added', changed: 'changed', deleted: 'deleted', restored: 'put back' };
export function actOpen(e) {
  if (e.action === 'deleted') return openTrash();
  if (e.kind === 'notes' && ws.note(e.id)) return openNote(e.id);
  if (e.kind === 'checklists' && ws.checklist(e.id)) return openChecklist(e.id);
  if (e.kind === 'history') return openHistory({ focus: e.id });
  if (e.kind === 'projects' && ws.project(e.id)) return openProject(e.id);
  if (e.kind === 'shopping') return openShopping({ view: 'list' });
  if (e.kind === 'orders') return openShopping({ view: 'orders' });
  if (e.kind === 'schedule') return openMaint();
  if (e.kind === 'fuel') return openFuel();
  if (e.kind === 'wear') return openWear();
  if (e.kind === 'glovebox') return openGlovebox();
  if (e.kind === 'quotes') return openQuotes(ws.quote(e.id) ? e.id : null);
  if (e.kind === 'photos') { const x = ws.photos.find(y => y.id === e.id); if (x) photoViewer([x], 0); }
}
export function actRows(list) {
  return list.map((e, i) => {
    const [icon, kindWord] = ACT_KIND[e.kind] || ['page', e.kind];
    let title = e.title || '', what = kindWord;
    // a title that already starts with the kind ("Fill-up 12 gal at …") doesn't need it twice
    if (title.toLowerCase().startsWith(kindWord.toLowerCase())) { what = ''; title = title[0].toLowerCase() + title.slice(1); }
    return `<div class="li li-col act-row" data-i="${i}"><span>${ic(icon)}<b style="font-weight:500">${esc(youOr(e.user))}</b> ${esc(ACT_VERB[e.action] || e.action)}${what ? ' ' + esc(what) : ''} <span class="act-t">${esc(title)}</span>${e.detail ? ` <span class="faint">(${esc(e.detail)})</span>` : ''}</span>
      <span class="sub">${esc(timeAgo(e.at))}${e.n > 1 ? ` · ${e.n} saves` : ''}</span></div>`;
  }).join('');
}
export async function openActivity() {
  openModal(`Activity · ${esc(car.name)}`, '<div id="act-box"><span class="spinner"></span></div>');
  const box = $('#act-box');
  let list;
  try { list = await api(`/api/cars/${encodeURIComponent(car.id)}/activity?limit=300`); } catch (e) { box.innerHTML = `<p class="small">${esc(e.message)}</p>`; return; }
  const people = [...new Set(list.map(e => e.user))];
  let who = '';
  const draw = () => {
    const rows = list.filter(e => !who || e.user === who);
    box.innerHTML = `<div class="small" style="margin-bottom:6px">Who added, changed or deleted what on ${esc(car.name)} (the last ${list.length} changes; quick edits to the same thing are counted as one).</div>
      ${people.length > 1 ? `<div class="filters" style="margin-bottom:6px"><button class="btn sm ${who ? '' : 'primary'}" data-u="">Everyone</button>${people.map(u => `<button class="btn sm ${who === u ? 'primary' : ''}" data-u="${esc(u)}">${esc(youOr(u))}</button>`).join('')}</div>` : ''}
      <div class="mlist act-list">${rows.length ? actRows(rows) : '<div class="empty">Nothing yet. Changes show up here as people save them.</div>'}</div>`;
    $$('[data-u]', box).forEach(b => b.onclick = () => { who = b.dataset.u; draw(); });
    $$('.act-row', box).forEach(r => r.onclick = () => { closeModal(); actOpen(rows[+r.dataset.i]); });
  };
  draw();
}
