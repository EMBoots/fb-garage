// notes: split out of main.js (owner request 38); shared helpers and state come from main.js
import { Manual } from '../manual.js';
import { PARTS } from '../parts.js';
import { $, $$, I, canEdit, carParts, chip, cleanHtml, closeTab, debounce, esc, h, ic, manual, openTab, pname, selectPart, setLeft, state, store, togglePanel, ws } from '../main.js';
import { openPage } from './pages.js';
import { partPicker } from './shopping.js';
import { photoStrip } from './photos.js';
import { trashed } from './trash.js';

// ================================================================ notes
export function openNote(id, edit = false) { openTab({ id: 'note:' + id, type: 'note', nid: id, mode: edit ? 'edit' : undefined }); }
export function renderMarkdown(src) {
  let s = src || '';
  s = s.replace(/\[\[part:([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => `<a class="wl" data-part="${id}" href="#">${esc(label || pname(id) || id)}</a>`);
  s = s.replace(/\[\[page:([a-z0-9_-]+):(\d+)(?:\|([^\]]+))?\]\]/g, (_, m, p, label) => `<a class="wl page" data-page="${m}:${p}" href="#">${esc(label || 'Manual page ' + p)}</a>`);
  s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, name, label) => {
    const part = PARTS.find(p => pname(p.id).toLowerCase() === name.toLowerCase().trim());
    if (part) return `<a class="wl" data-part="${part.id}" href="#">${esc(label || pname(part.id))}</a>`;
    const note = ws.notes.find(n => n.title.toLowerCase() === name.toLowerCase().trim());
    if (note) return `<a class="wl" data-note="${esc(note.id)}" href="#">${esc(label || note.title)}</a>`;
    return `<a class="wl" data-newnote="${esc(name)}" href="#" style="opacity:.6">${esc(label || name)}</a>`;
  });
  s = s.replace(/(^|\s)#([A-Za-z][\w-]*)/g, (_, pre, tag) => `${pre}<a class="tag" data-tag="${tag}" href="#">#${tag}</a>`);
  const html = window.marked ? window.marked.parse(s, { gfm: true, breaks: true }) : esc(s).replace(/\n/g, '<br>');
  return cleanHtml(html);
}
export function bindWikiLinks(root) {
  root.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.part) { e.preventDefault(); selectPart(a.dataset.part, { focus: true }); }
    else if (a.dataset.page) { e.preventDefault(); const [m, p] = a.dataset.page.split(':'); openPage(m, +p, a.textContent); }
    else if (a.dataset.note) { e.preventDefault(); openNote(a.dataset.note); }
    else if (a.dataset.newnote) { e.preventDefault(); openNote(ws.addNote({ title: a.dataset.newnote }).id, true); }
    else if (a.dataset.tag) { e.preventDefault(); if (document.body.classList.contains('left-off')) togglePanel('left'); setLeft('notes'); const q = $('#leftpanel .lp-q'); q.value = '#' + a.dataset.tag; q.dispatchEvent(new Event('input')); }
    else if (a.href) { a.target = '_blank'; a.rel = 'noopener'; }
  });
}
export function renderNote(el, t) {
  const n = ws.note(t.nid);
  if (!n) { el.innerHTML = '<div class="doc"><h1>Note deleted</h1></div>'; return; }
  const mode = t.mode || store.get('noteMode', 'split');
  el.innerHTML = `<div class="editor">
    <div class="editor-head">
      <div class="row" style="flex-wrap:wrap;row-gap:6px"><input class="title" value="${esc(n.title)}" placeholder="Title">
        <div class="grp" id="nmode"><button data-m="edit">Edit</button><button data-m="split">Split</button><button data-m="read">Read</button></div>
        <button class="hbtn${n.pinned ? ' on' : ''}" id="npin" title="${n.pinned ? 'Unpin' : 'Pin to top'}">${I.pin}</button>
        <button class="hbtn" id="ndel" title="Delete note">${I.trash}</button></div>
      <div class="chips" id="nchips"></div>
      <div id="nphotos"></div>
    </div>
    <div class="editor-split mode-${mode}">
      <textarea id="nbody" spellcheck="true" placeholder="Write anything… Markdown works. Type [[ to link a part, manual page or note. - [ ] makes a checkbox.">${esc(n.body)}</textarea>
      <div class="md" id="nprev"></div>
    </div></div>`;
  const ta = $('#nbody', el), prev = $('#nprev', el);
  // marked renders "- [ ]" task boxes disabled; switch them on so they can be ticked (the change handler below writes it back)
  const draw = () => { prev.innerHTML = renderMarkdown(ta.value) + backlinksHtml(n); $$('input[type=checkbox]', prev).forEach(x => { x.disabled = !canEdit(); }); };
  draw();
  bindWikiLinks(prev);
  prev.addEventListener('change', e => {
    if (e.target.type !== 'checkbox') return;
    const idx = $$('input[type=checkbox]', prev).indexOf(e.target);
    let k = -1;
    ta.value = ta.value.replace(/^(\s*[-*] )\[( |x|X)\]/gm, (all, pre) => (++k === idx ? `${pre}[${e.target.checked ? 'x' : ' '}]` : all));
    ws.updateNote(n.id, { body: ta.value });
  });
  $$('#nmode button', el).forEach(b => {
    b.classList.toggle('on', b.dataset.m === mode);
    b.onclick = () => { t.mode = b.dataset.m; store.set('noteMode', b.dataset.m); renderNote(el, t); };
  });
  $('.title', el).oninput = debounce(e => { ws.updateNote(n.id, { title: e.target.value }); }, 300);
  ta.addEventListener('input', debounce(() => { ws.updateNote(n.id, { body: ta.value }); draw(); }, 250));
  ta.addEventListener('input', () => wikiAutocomplete(ta));
  ta.addEventListener('keydown', e => acKeys(e, ta));
  ta.addEventListener('blur', () => setTimeout(closeAc, 150));
  $('#npin', el).onclick = () => { ws.updateNote(n.id, { pinned: !n.pinned }); renderNote(el, t); };
  $('#ndel', el).onclick = () => { ws.deleteNote(n.id); closeTab(t.id); trashed(n.id, `Note “${n.title}”`); };
  drawNoteChips(n, $('#nchips', el));
  $('#nphotos', el).append(photoStrip({ note: n.id }, { compact: true }));
  if (t.mode === 'edit') setTimeout(() => ta.focus(), 0);
}
function backlinksHtml(n) {
  const refs = ws.notes.filter(o => o.id !== n.id && (o.body || '').toLowerCase().includes('[[' + n.title.toLowerCase()));
  if (!refs.length) return '';
  return `<hr><div class="small">Linked from: ${refs.map(r => `<a class="wl" data-note="${esc(r.id)}" href="#">${esc(r.title)}</a>`).join(', ')}</div>`;
}
function drawNoteChips(n, box) {
  box.innerHTML = '';
  (n.parts || []).forEach(pid => {
    const c = h(`<span class="chip-x part">${esc(pname(pid) || pid)}<button title="Unlink">✕</button></span>`);
    c.onclick = () => selectPart(pid, { focus: true });
    $('button', c).onclick = (e) => { e.stopPropagation(); ws.updateNote(n.id, { parts: n.parts.filter(x => x !== pid) }); drawNoteChips(n, box); };
    box.append(c);
  });
  n.tags.forEach(tg => {
    const c = h(`<span class="chip-x tag">#${esc(tg)}<button>✕</button></span>`);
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
