// Note history (request 54): earlier versions of a note, kept by the server on every save (store.record_note_versions; one version
// per person per sitting), with a preview and Restore. Restoring is an ordinary edit, so it becomes a version too and can be undone
// the same way.
import { $, $$, canEdit, car, closeModal, esc, openModal, timeAgo, toast, ws, youOr } from '../main.js';
import { hydrateEmbeds, mdHtml } from './noteeditor.js';

const whenOf = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }); };
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

/** the history dialog of note `n`; onRestore() redraws the note page after a restore */
export async function openNoteHistory(n, onRestore) {
  openModal(`History: ${n.title || 'Untitled note'}`, '<p class="small faint">Loading the earlier versions…</p>');
  $('.modal-card').classList.add('nh-wide');
  let list;
  try {
    const r = await fetch(`/api/cars/${encodeURIComponent(car.id)}/notes/${encodeURIComponent(n.id)}/history`);
    list = (await r.json()).versions || [];
  } catch {
    $('#modal-body').innerHTML = '<p class="small">Couldn\'t load the history (no connection?). Try again in a moment.</p>';
    return;
  }
  const now = { id: 'now', at: n.updated || n.created, user: '', title: n.title, words: words(n.body), now: true };
  const body = { now: n.body };
  // the newest saved version is usually what's on screen already
  const vers = [now, ...list.filter((v, i) => !(i === 0 && v.title === n.title && v.chars === String(n.body || '').length))];
  vers.forEach((v, i) => { const older = vers[i + 1]; v.delta = older ? v.words - older.words : null; });
  const edit = canEdit();
  $('#modal-body').innerHTML = `<div class="nh">
    <div class="nh-list">${vers.map(v => `<button class="nh-row" data-v="${esc(v.id)}">
        <span class="nh-when">${v.now ? 'Now' : esc(whenOf(v.at))}</span>
        <span class="nh-who faint">${v.now ? 'what the note says' : v.user ? esc(youOr(v.user)) : 'before history was kept'}${v.now || !v.at ? '' : ` · ${esc(timeAgo(v.at))}`}</span>
        <span class="nh-size faint">${v.words} word${v.words === 1 ? '' : 's'}${v.delta ? ` <b class="${v.delta > 0 ? 'nh-up' : 'nh-down'}">${v.delta > 0 ? '+' : ''}${v.delta}</b>` : ''}</span>
      </button>`).join('')}
      ${vers.length < 2 ? '<p class="small faint nh-none">No earlier versions yet. Peeg keeps one each time someone works on this note (up to 40).</p>' : ''}</div>
    <div class="nh-view"><div class="nh-head"><span class="nh-vt"></span><span class="spacer"></span>
      <button class="btn" id="nhcopy">Copy text</button>${edit ? '<button class="btn primary" id="nhrestore">Restore this version</button>' : ''}</div>
      <div class="nh-body md"></div></div>
  </div>`;
  let cur = null;
  const show = async (id) => {
    cur = vers.find(v => v.id === id);
    $$('.nh-row').forEach(b => b.classList.toggle('on', b.dataset.v === id));
    const view = $('.nh-body');
    $('.nh-vt').textContent = cur.now ? 'Now' : `${whenOf(cur.at)}${cur.title !== n.title ? ` · titled “${cur.title}”` : ''}`;
    if (!(id in body)) {
      view.innerHTML = '<p class="small faint">Loading…</p>';
      try {
        const r = await fetch(`/api/cars/${encodeURIComponent(car.id)}/notes/${encodeURIComponent(n.id)}/history/${encodeURIComponent(id)}`);
        if (!r.ok) throw new Error();
        body[id] = (await r.json()).body || '';
      } catch { view.innerHTML = '<p class="small">Couldn\'t load that version.</p>'; return; }
    }
    if (cur !== vers.find(v => v.id === id)) return;
    view.innerHTML = body[id].trim() ? mdHtml(body[id], false) : '<p class="small faint">(empty)</p>';
    hydrateEmbeds(view);
    const rb = $('#nhrestore');
    if (rb) { rb.disabled = !!cur.now; rb.title = cur.now ? 'This is what the note says now' : ''; }
  };
  $('.nh-list').onclick = (e) => { const b = e.target.closest('.nh-row'); if (b) show(b.dataset.v); };
  $('#nhcopy').onclick = async () => {
    if (!cur || !(cur.id in body)) return;
    try { await navigator.clipboard.writeText(body[cur.id]); toast('Copied the text of this version'); } catch { toast('Couldn\'t copy here'); }
  };
  const rb = $('#nhrestore');
  if (rb) rb.onclick = () => {
    if (!cur || cur.now || !(cur.id in body)) return;
    ws.updateNote(n.id, { title: cur.title || n.title, body: body[cur.id] });
    closeModal();
    onRestore?.();
    toast(`Restored the version from ${whenOf(cur.at) || 'before'}. The one you replaced is in History too.`);
  };
  show(vers[1]?.id || 'now');
}
