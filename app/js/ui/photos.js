// photos: split out of main.js (owner request 38); shared helpers and state come from main.js
import { $, $$, I, canEdit, car, esc, h, me, pname, toast, ws } from '../main.js';
import { addPhotos, fileUrl, fmtStamp } from './history.js';

// ---------------------------------------------------------------- Photos on parts, notes and checklist steps (owner request 37)
// ws.photos = [{ id, file, thumb, view, name, caption, part | note | checklist + step, by, created }]. The files sit in the car's
// files folder like service-report photos. A deleted photo goes to the trash; its files are deleted when it leaves the trash.
export const photoSrc = (x, big = false) => fileUrl(big ? (x.view || x.file) : (x.thumb || x.view || x.file));
export function pickImages(onFiles) {
  const inp = h('<input type="file" accept="image/*" multiple hidden>');
  inp.onchange = () => { const f = [...inp.files]; inp.remove(); if (f.length) onFiles(f); };
  document.body.append(inp);
  inp.click();
}
export async function addPhotosTo(where, files, status = () => {}) {
  if (!canEdit()) { toast(`View only: you can't add photos to ${car.name}`); return 0; }
  try {
    const docs = await addPhotos(files, status);
    docs.forEach(d => ws.addPhoto({ file: d.id, thumb: d.thumb, view: d.view, name: d.name, ...where, by: me.user }));
    const notes = docs.map(d => d.note).filter(Boolean);
    toast(notes.length ? notes[0] : `${docs.length} photo${docs.length === 1 ? '' : 's'} added`);
    return docs.length;
  } catch (e) { toast(e.message || String(e)); return 0; }
  finally { status(''); }
}
/** thumbnails of the photos at `where` plus an Add photo button; onChange() after an add / delete */
export function photoStrip(where, { compact = false, onChange = () => {} } = {}) {
  const box = h(`<div class="ph-strip${compact ? ' compact' : ''}"></div>`);
  const draw = () => {
    const list = ws.photosFor(where);
    box.innerHTML = list.map((x, i) => `<button type="button" class="ph-th" data-i="${i}" title="${esc(x.caption || x.name || 'Photo')}"><img src="${esc(photoSrc(x))}" alt="" loading="lazy"></button>`).join('')
      + (canEdit() ? `<button type="button" class="ph-add" title="Take or add photos">${I.camera}${compact ? '' : '<span>Add photo</span>'}</button><span class="small ph-status"></span>` : (list.length ? '' : '<span class="small faint">No photos.</span>'));
    $$('.ph-th', box).forEach(b => b.onclick = () => photoViewer(list, +b.dataset.i, () => { draw(); onChange(); }));
    const add = $('.ph-add', box);
    if (add) add.onclick = () => pickImages(async (files) => {
      add.disabled = true;
      await addPhotosTo(where, files, (m) => { const st = $('.ph-status', box); if (st) st.textContent = m; });
      draw(); onChange();
    });
  };
  draw();
  return box;
}
export function photoWhere(x) {
  if (x.part) return pname(x.part);
  if (x.note) return ws.note(x.note) ? 'Note: ' + ws.note(x.note).title : 'a deleted note';
  if (x.checklist) {
    const c = ws.checklist(x.checklist), st = c?.items?.find(i => i.id === x.step);
    return c ? `${c.title}${st ? ' › ' + st.text.slice(0, 60) : ''}` : 'a deleted checklist';
  }
  if (x.glove) return ws.glove(x.glove) ? 'Glovebox: ' + ws.glove(x.glove).title : 'a deleted glovebox entry';
  return '';
}
export function photoViewer(list, i, onChange = () => {}) {
  const ro = !canEdit();
  const lb = h(`<div class="lightbox ph-view"><div class="ph-box"><img alt="">
    <div class="ph-bar"><button class="btn sm" data-a="prev" title="Previous (Left arrow)">‹</button><span class="small ph-n"></span><button class="btn sm" data-a="next" title="Next (Right arrow)">›</button>
      <input class="field" data-a="cap" placeholder="${ro ? '' : 'Caption…'}" ${ro ? 'disabled' : ''}><a class="btn sm" data-a="orig" target="_blank" rel="noopener">Original ↗</a>
      ${ro ? '' : '<button class="btn sm danger" data-a="del" title="Delete (it goes to the trash)">Delete</button>'}<button class="btn sm" data-a="x" title="Close (Esc)">✕</button></div>
    <div class="small ph-meta"></div></div></div>`);
  const b = (a) => $(`[data-a=${a}]`, lb);
  const close = () => { lb.remove(); document.removeEventListener('keydown', key, true); };
  const show = () => {
    const x = list[i];
    $('img', lb).src = photoSrc(x, true);
    $('.ph-n', lb).textContent = `${i + 1} of ${list.length}`;
    b('prev').disabled = i === 0; b('next').disabled = i === list.length - 1;
    b('cap').value = x.caption || '';
    b('orig').href = fileUrl(x.file);
    $('.ph-meta', lb).textContent = [photoWhere(x), x.name, x.by && 'added by ' + x.by, x.created && fmtStamp(x.created)].filter(Boolean).join(' · ');
  };
  const go = (d) => { if (list[i + d]) { i += d; show(); } };
  const key = (e) => {
    if (e.target.matches?.('input')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
  };
  document.addEventListener('keydown', key, true);
  lb.onclick = (e) => { if (e.target === lb) close(); };
  b('prev').onclick = () => go(-1);
  b('next').onclick = () => go(1);
  b('x').onclick = close;
  b('cap').onchange = () => { ws.updatePhoto(list[i].id, { caption: b('cap').value.trim() }); onChange(); };
  if (b('del')) b('del').onclick = () => {
    ws.deletePhoto(list[i].id);
    list.splice(i, 1);
    const gone = ws.trash[0]?.rec?.id;
    toast('Photo moved to the trash', { label: 'Undo', go: () => { if (ws.restore('t-' + gone)) { toast('Put back'); onChange(); } } });
    onChange();
    if (!list.length) return close();
    i = Math.min(i, list.length - 1);
    show();
  };
  document.body.append(lb);
  show();
}