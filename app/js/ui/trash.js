// trash: split out of main.js (owner request 38); shared helpers and state come from main.js
import { TRASHABLE, TRASH_DAYS } from '../workspace.js';
import { $, $$, canEdit, car, closeModal, esc, openModal, timeAgo, toast, ws } from '../main.js';
import { dropFiles } from './history.js';
import { odoRestored } from './odo.js';
import { photoWhere } from './photos.js';

// ---------------------------------------------------------------- Trash (owner request 37)
// Deleted notes, checklists, shopping items, history entries, projects, maintenance items and photos stay in ws.trash for
// TRASH_DAYS days (Garage › Trash). Files (history attachments, photos, photos of a note / checklist) are deleted only when
// the entry leaves the trash: Delete forever, Empty trash, or the purge of old entries when a car is opened.
const trashTitle = (x) => x.rec?.title || x.rec?.name || x.rec?.caption || (x.kind === 'photos' ? photoWhere(x.rec) : '')
  || (x.kind === 'fuel' ? `${x.rec.date || ''} · ${x.rec.gallons || '?'} gal at ${x.rec.mileage || '?'} mi` : '') || '(untitled)';
export function dropTrashFiles(entries) {
  for (const x of entries || []) {
    const r = x.rec || {};
    if (x.kind === 'history') dropFiles(r.docs);
    if (x.kind === 'photos') dropFiles([{ id: r.file, thumb: r.thumb, view: r.view }]);
    if (x.kind === 'notes') {
      dropFiles(ws.dropPhotos(p => p.note === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
      dropFiles(noteFiles(r.body).filter(id => !stillUsed(id, r.id)).map(id => ({ id })));
    }
    if (x.kind === 'checklists') dropFiles(ws.dropPhotos(p => p.checklist === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
    if (x.kind === 'shopping' && r.receipt?.id) {   // a scanned receipt (request 54) goes with the last item that used it
      const f = r.receipt;
      if (![f.id, f.thumb, f.view].some(id => id && stillUsed(id, r.id))) dropFiles([f]);
    }
    if (x.kind === 'projects') dropFiles(ws.dropPhotos(p => p.project === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
    if (x.kind === 'glovebox') dropFiles(ws.dropPhotos(p => p.glove === r.id).map(p => ({ id: p.file, thumb: p.thumb, view: p.view })));
  }
}
/** files of this car a note's text points at (pictures / PDFs pasted into it, request 53) */
export const noteFiles = (body) => [...String(body || '').matchAll(/\/api\/cars\/[^/\s)]+\/files\/([\w.-]+)/g)].map(m => m[1]);
/** is a file still used by another note, a trashed note, a job or a photo? */
function stillUsed(id, but) {
  if (ws.notes.some(n => n.id !== but && noteFiles(n.body).includes(id))) return true;
  if (ws.trash.some(x => x.kind === 'notes' && x.rec?.id !== but && noteFiles(x.rec?.body).includes(id))) return true;
  if (ws.history.some(e => (e.docs || []).some(d => [d.id, d.thumb, d.view].includes(id)))) return true;
  const rc = (s) => s?.id !== but && s?.receipt && [s.receipt.id, s.receipt.thumb, s.receipt.view].includes(id);
  if (ws.shopping.some(rc) || ws.trash.some(x => x.kind === 'shopping' && rc(x.rec))) return true;
  return ws.photos.some(p => [p.file, p.thumb, p.view].includes(id));
}
/** after a delete: "Moved to the trash" with Undo. odo = what the odometer went back to, when the entry had raised it */
export function trashed(id, label, odo = null) {
  toast(`${label} moved to the trash${odo != null ? `, odometer back to ${odo.toLocaleString()} mi` : ''}`, { label: 'Undo', go: () => { const r = ws.restore('t-' + id); if (r) { odoRestored(r); toast('Put back'); } } });
}
export function openTrash() {
  const ro = !canEdit();
  openModal('Trash', '<div id="tr-box"></div>');
  const box = $('#tr-box');
  const draw = () => {
    const list = [...ws.trash].sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    const left = (x) => Math.max(0, Math.ceil((Date.parse(x.at) + TRASH_DAYS * 864e5 - Date.now()) / 864e5));
    box.innerHTML = `<div class="small" style="margin-bottom:8px">Deleted things stay here for ${TRASH_DAYS} days, then they're gone for good (with their photos and files). Everyone who can edit ${esc(car.name)} sees the same trash.</div>
      ${list.length ? `<table class="stable tr-table"><thead><tr><th>What</th><th>Deleted</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-id="${esc(x.id)}">
        <td><span class="badge">${esc(TRASHABLE[x.kind] || x.kind)}</span> ${esc(trashTitle(x))}</td>
        <td class="small">${x.at ? esc(timeAgo(x.at)) : ''}${x.by ? ' · ' + esc(x.by) : ''}<div class="faint">${left(x)} day${left(x) === 1 ? '' : 's'} left</div></td>
        <td style="text-align:right;white-space:nowrap">${ro ? '' : '<button class="btn sm primary" data-a="restore">Restore</button> <button class="btn sm" data-a="forget" title="Delete for good">Delete forever</button>'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">The trash is empty.</p>'}
      <div class="row" style="margin-top:10px"><span class="spacer"></span>${list.length && !ro ? '<button class="btn sm danger" id="tr-empty">Empty trash</button>' : ''}<button class="btn sm" id="tr-close">Close</button></div>`;
    $$('tr[data-id]', box).forEach(tr => {
      const id = tr.dataset.id;
      const b = (a) => $(`[data-a=${a}]`, tr);
      if (b('restore')) b('restore').onclick = () => { const r = ws.restore(id); odoRestored(r); if (r) toast(`Put back: ${r.title || r.name || r.caption || 'item'}`); draw(); };
      if (b('forget')) b('forget').onclick = () => {
        const x = ws.trash.find(y => y.id === id);
        if (!confirm(`Delete “${trashTitle(x)}” for good? This can't be undone.`)) return;
        dropTrashFiles([ws.forget(id)]);
        draw();
      };
    });
    const empty = $('#tr-empty', box);
    if (empty) empty.onclick = () => {
      if (!confirm(`Delete all ${list.length} item${list.length === 1 ? '' : 's'} in the trash for good? This can't be undone.`)) return;
      dropTrashFiles(list.map(x => ws.forget(x.id)));
      draw();
    };
    $('#tr-close', box).onclick = closeModal;
  };
  draw();
}
