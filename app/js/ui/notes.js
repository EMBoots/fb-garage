// notes: split out of main.js (owner request 38); shared helpers and state come from main.js
import { $, $$, I, canEdit, carParts, closeTab, debounce, esc, h, ic, manual, openTab, pname, selectPart, setLeft, state, timeAgo, togglePanel, ws } from '../main.js';
import { hydrateEmbeds, mdHtml, noteEditor, playVideo } from './noteeditor.js';
import { openNoteHistory } from './notehistory.js';
import { fill, templates, titleFor } from './templates.js';
import { openPage } from './pages.js';
import { partPicker } from './shopping.js';
import { photoStrip } from './photos.js';
import { trashed } from './trash.js';

// ================================================================ notes
export function openNote(id, edit = false) { openTab({ id: 'note:' + id, type: 'note', nid: id, mode: edit ? 'edit' : undefined }); }
/** a note's Markdown as HTML for the read-only places (project pages, the job sheet); the note page itself edits in place */
export function renderMarkdown(src) { return mdHtml(src, false); }
export function bindWikiLinks(root) {
  hydrateEmbeds(root);
  root.addEventListener('click', e => {
    const v = e.target.closest('.nb-video');
    if (v && !v.classList.contains('on')) { e.preventDefault(); playVideo(v); return; }
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.part) { e.preventDefault(); selectPart(a.dataset.part, { focus: true }); }
    else if (a.dataset.page) { e.preventDefault(); const [m, p] = a.dataset.page.split(':'); openPage(m, +p, a.textContent); }
    else if (a.dataset.note) { e.preventDefault(); openNote(a.dataset.note); }
    else if (a.dataset.newnote) { e.preventDefault(); openNote(ws.addNote({ title: a.dataset.newnote }).id, true); }
    else if (a.dataset.tag) { e.preventDefault(); filterTag(a.dataset.tag); }
    else if (a.href) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  });
}
function filterTag(tag) {
  if (document.body.classList.contains('left-off')) togglePanel('left');
  setLeft('notes');
  const q = $('#leftpanel .lp-q');
  q.value = '#' + tag;
  q.dispatchEvent(new Event('input'));
}
const NAV = {
  part: (id) => selectPart(id, { focus: true }),
  page: (m, p, label) => openPage(m, p, label),
  note: (id) => openNote(id),
  newNote: (name) => openNote(ws.addNote({ title: name }).id, true),
};
// The note page (owner request 53): title, tags / parts, then the page that is read and written in the same place
// (ui/noteeditor.js). "Markdown" swaps it for the raw text for anyone who wants it (t.src).
export function renderNote(el, t) {
  const n = ws.note(t.nid);
  if (!n) { el.innerHTML = '<div class="doc"><h1>Note deleted</h1></div>'; return; }
  const ro = !canEdit();
  const proj = n.project && ws.project(n.project);
  const hasStrip = ws.photos.some(p => p.note === n.id);
  el.innerHTML = `<div class="nb-page">
    <div class="nb-top"><span class="nb-crumb">${ic('notes')}Notes${proj ? ` <span class="faint">›</span> ${esc(proj.title)}` : ''}</span><span class="spacer"></span>
      <span class="nb-when" title="${esc(new Date(n.updated || n.created || Date.now()).toLocaleString())}">${n.updated ? 'Edited ' + esc(timeAgo(n.updated)) : ''}</span>
      <button class="hbtn" id="nhist" title="History: earlier versions of this note">${I.history}</button>
      ${ro ? '<span class="badge">View only</span>' : `<button class="hbtn${t.src ? ' on' : ''}" id="nsrc" title="${t.src ? 'Back to the page' : 'Edit as Markdown text'}">${I.md}</button>
      <button class="hbtn${n.pinned ? ' on' : ''}" id="npin" title="${n.pinned ? 'Unpin' : 'Pin to top'}">${I.pin}</button>
      <button class="hbtn" id="ndel" title="Delete note">${I.trash}</button>`}</div>
    <input class="nb-title" value="${esc(n.title)}" placeholder="Untitled" ${ro ? 'readonly' : ''} maxlength="200">
    <div class="chips nb-chips" id="nchips"></div>
    ${hasStrip ? '<div id="nphotos" class="nb-strip"></div>' : ''}
    <div id="ntpl"></div>
    <div id="nedit" class="nb-edit"></div>
    <div id="nback"></div>
  </div>`;
  const title = $('.nb-title', el), box = $('#nedit', el);
  const back = () => { $('#nback', el).innerHTML = backlinksHtml(n); };
  back();
  bindWikiLinks($('#nback', el));
  title.oninput = debounce(() => { ws.updateNote(n.id, { title: title.value }); }, 300);
  let ed = null;
  if (t.src) {
    box.innerHTML = `<textarea id="nbody" class="nb-src" spellcheck="true" placeholder="Markdown: # heading, - list, - [ ] to-do, **bold**, [[ to link a part, manual page or note, <https://…> on its own line for a card">${esc(n.body)}</textarea>`;
    const ta = $('#nbody', box);
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.max(320, ta.scrollHeight + 4) + 'px'; };
    fit();
    ta.addEventListener('input', debounce(() => ws.updateNote(n.id, { body: ta.value }), 250));
    ta.addEventListener('input', fit);
    ta.addEventListener('input', () => wikiAutocomplete(ta));
    ta.addEventListener('keydown', e => acKeys(e, ta));
    ta.addEventListener('blur', () => setTimeout(closeAc, 150));
  } else {
    ed = noteEditor(box, { body: n.body, editable: !ro, nav: NAV, onChange: (md) => { ws.updateNote(n.id, { body: md }); if (md.trim()) $('#ntpl', el).innerHTML = ''; } });
  }
  if (!ro && !t.src && !String(n.body || '').trim()) drawTemplates($('#ntpl', el), n, () => { t.mode = 'edit'; renderNote(el, t); });
  title.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === 'ArrowDown') && !e.isComposing) { e.preventDefault(); if (ed) ed.focus(false); else $('#nbody', box)?.focus(); }
  });
  $('#nhist', el).onclick = () => { ed?.flush(); openNoteHistory(n, () => renderNote(el, t)); };
  if (!ro) {
    $('#nsrc', el).onclick = () => { ed?.flush(); t.src = !t.src; renderNote(el, t); };
    $('#npin', el).onclick = () => { ed?.flush(); ws.updateNote(n.id, { pinned: !n.pinned }); renderNote(el, t); };
    $('#ndel', el).onclick = () => { ed?.flush(); ws.deleteNote(n.id); closeTab(t.id); trashed(n.id, `Note “${n.title}”`); };
  }
  drawNoteChips(n, $('#nchips', el), ro);
  if (hasStrip) $('#nphotos', el).append(photoStrip({ note: n.id }, { compact: true }));
  if (t.mode === 'edit') {
    t.mode = undefined;
    setTimeout(() => { if (/^(Untitled note|)$/.test(n.title)) { title.focus(); title.select(); } else if (ed) ed.focus(true); else $('#nbody', box)?.focus(); }, 0);
  }
}
// an empty note offers the templates (request 54): built-in ones and your notes tagged #template
function drawTemplates(box, n, after) {
  const list = templates().filter(tp => tp.id !== n.id);
  box.innerHTML = `<div class="nb-tpl"><span class="faint small">Start from a template</span>
    ${list.map((tp, i) => `<button class="btn sm" data-tpl="${i}" title="${tp.own ? 'Your note tagged #template' : 'A ready-made page'}">${esc(tp.name)}</button>`).join('')}
    <span class="faint small nb-tpl-tip">Tag a note #template to add your own</span></div>`;
  $$('[data-tpl]', box).forEach(b => b.onclick = () => {
    const tp = list[+b.dataset.tpl];
    const fields = { body: fill(tp.body) };
    if (/^(Untitled note|)$/.test(n.title)) fields.title = titleFor(tp);
    ws.updateNote(n.id, fields);
    after();
  });
}
function backlinksHtml(n) {
  const refs = ws.notes.filter(o => o.id !== n.id && (o.body || '').toLowerCase().includes('[[' + n.title.toLowerCase()));
  if (!refs.length) return '';
  return `<hr><div class="small">Linked from: ${refs.map(r => `<a class="wl" data-note="${esc(r.id)}" href="#">${esc(r.title)}</a>`).join(', ')}</div>`;
}
function drawNoteChips(n, box, ro = false) {
  box.innerHTML = '';
  if (ro) {
    box.innerHTML = [...(n.parts || []).map(pid => `<span class="chip-x part" data-part="${esc(pid)}">${esc(pname(pid) || pid)}</span>`), ...n.tags.map(tg => `<span class="chip-x tag">#${esc(tg)}</span>`)].join('');
    box.querySelectorAll('[data-part]').forEach(c => { c.onclick = () => selectPart(c.dataset.part, { focus: true }); });
    return;
  }
  (n.parts || []).forEach(pid => {
    const c = h(`<span class="chip-x part">${esc(pname(pid) || pid)}<button title="Unlink">✕</button></span>`);
    c.onclick = () => selectPart(pid, { focus: true });
    $('button', c).onclick = (e) => { e.stopPropagation(); ws.updateNote(n.id, { parts: n.parts.filter(x => x !== pid) }); drawNoteChips(n, box); };
    box.append(c);
  });
  n.tags.forEach(tg => {
    const c = h(`<span class="chip-x tag">#${esc(tg)}<button title="Remove the tag">✕</button></span>`);
    $('button', c).onclick = () => { ws.updateNote(n.id, { tags: n.tags.filter(x => x !== tg) }); drawNoteChips(n, box); };
    box.append(c);
  });
  const ti = h(`<input class="chip-input" placeholder="+ tag">`);
  ti.onkeydown = (e) => { if (e.key === 'Enter' && ti.value.trim()) { ws.updateNote(n.id, { tags: [...new Set([...n.tags, ti.value.trim().replace(/^#/, '')])] }); drawNoteChips(n, box); box.querySelector('.chip-input')?.focus(); } };
  box.append(ti);
  box.append(partPicker({ adder: true, placeholder: '+ link part', exclude: n.parts || [],
    onChange: (id) => { ws.updateNote(n.id, { parts: [...new Set([...(n.parts || []), id])] }); drawNoteChips(n, box); } }));
}
let ac = null;
function closeAc() { ac?.el.remove(); ac = null; }
function wikiAutocomplete(ta) {
  const before = ta.value.slice(0, ta.selectionStart);
  const m = before.match(/\[\[([^\]\n]*)$/);
  if (!m) return closeAc();
  const q = m[1].toLowerCase();
  const opts = [
    ...carParts().filter(p => pname(p.id).toLowerCase().includes(q)).slice(0, 8).map(p => ({ icon: 'part', label: pname(p.id), ins: `[[part:${p.id}|${pname(p.id)}]]` })),
    ...ws.notes.filter(n => n.title.toLowerCase().includes(q)).slice(0, 4).map(n => ({ icon: 'notes', label: n.title, ins: `[[${n.title}]]` })),
    ...state.recentPages.filter(r => manual.keys.includes(r.m) && (r.title || '').toLowerCase().includes(q)).slice(0, 5).map(r => ({ icon: 'page', label: r.title, ins: `[[page:${r.m}:${r.p}|${r.title}]]` })),
  ];
  if (!opts.length) return closeAc();
  closeAc();
  const r = ta.getBoundingClientRect();
  const lines = before.split('\n').length;
  const el = h(`<div class="ac"></div>`);
  el.style.left = (r.left + 24) + 'px';
  el.style.top = Math.min(window.innerHeight - 280, r.top + 18 + lines * 21 - ta.scrollTop) + 'px';
  ac = { el, opts, i: 0, start: before.length - m[0].length, ta };
  opts.forEach((o, i) => {
    const it = h(`<div class="dd-item ${i === 0 ? 'kb' : ''}">${o.icon ? ic(o.icon) : ''}${esc(o.label)}</div>`);
    it.onmousedown = (e) => { e.preventDefault(); ac.i = i; acPick(); };
    el.append(it);
  });
  document.body.append(el);
}
function acKeys(e) {
  if (!ac) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + ac.opts.length) % ac.opts.length;
    $$('.dd-item', ac.el).forEach((x, i) => x.classList.toggle('kb', i === ac.i));
  } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acPick(); }
  else if (e.key === 'Escape') closeAc();
}
function acPick() {
  const { ta, start, opts, i } = ac;
  const after = ta.value.slice(ta.selectionStart).replace(/^[^\]\n]*\]\]/, '');
  ta.value = ta.value.slice(0, start) + opts[i].ins + after;
  const pos = start + opts[i].ins.length;
  ta.setSelectionRange(pos, pos);
  closeAc();
  ta.dispatchEvent(new Event('input'));
}
