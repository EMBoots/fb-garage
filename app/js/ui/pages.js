// pages: split out of main.js (owner request 38); shared helpers and state come from main.js
import { Manual, extractSteps } from '../manual.js';
import { $, $$, I, canEdit, car, cleanHtml, closeModal, esc, garage, h, mBadge, manual, openModal, openNode, openTab, pname, renderTabs, showTab, state, store, timeAgo, toast, treeNode, viewer, ws } from '../main.js';
import { openChecklist } from './checklists.js';
import { openNote } from './notes.js';
import { PSTATUS, newProject, pjSort } from './projects.js';

// ================================================================ manual pages
export function openPage(m, p, title) {
  if (p == null) return;
  state.recentPages = [{ m, p, title }, ...state.recentPages.filter(r => !(r.m === m && r.p === p))].slice(0, 30);
  store.set('recentPages', state.recentPages);
  openTab({ id: `page:${m}:${p}`, type: 'page', m, p, title: title || 'Manual page' });
}
// breadcrumbs above a manual page / section: each level opens that section (or its page)
function crumbNode(m, path) {
  if (path.length === 1) return manual.data.manuals[m]?.roots.find(r => r.t === path[0]);
  const key = path.join('\u0000');
  return manual.flat.find(f => f.m === m && f.path.length === path.length && f.path.join('\u0000') === key)?.node;
}
const crumbBar = (m, path) => `<div class="doc-crumbs">${mBadge(m)} ${path.map((c, i) => `<a href="#" data-ci="${i}" title="Open ${esc(c)}">${esc(c)}</a>`).join('')}</div>`;
function bindCrumbs(el, m, path, pages = []) {
  $$('.doc-crumbs [data-ci]', el).forEach(a => a.onclick = (e) => {
    e.preventDefault();
    const i = +a.dataset.ci, sub = path.slice(0, i + 1), node = crumbNode(m, sub);
    if (node) return openNode(m, node, sub);
    if (pages[i] != null) return openPage(m, pages[i], path[i]);
    toast(`“${path[i]}” isn't in this car's manual browser`);
  });
}
export function renderSection(el, t) {
  const node = t.node || manual.flat.find(f => f.m === t.m && f.path.join('/') === t.path.join('/'))?.node;
  el.innerHTML = `<div class="doc">${crumbBar(t.m, t.path.slice(0, -1))}<h1>${esc(t.title)}</h1><div class="tree" id="sectree"></div></div>`;
  bindCrumbs(el, t.m, t.path);
  if (!node) return;
  const tr = $('#sectree', el);
  manual.children(t.m, node).forEach(k => tr.append(treeNode(t.m, k, [...t.path, k.t])));
  $$('#sectree > div > .tn.folder', el).slice(0, 6).forEach(r => r.click());
}
export async function renderPage(el, t) {
  el.innerHTML = `<div class="doc"><span class="spinner"></span></div>`;
  let pg;
  try { pg = await manual.page(t.m, t.p); } catch { el.innerHTML = '<div class="doc"><h1>Page not found</h1></div>'; return; }
  if (state.active !== t.id) return;
  t.title = pg.title; renderTabs();
  el.innerHTML = `<div class="doc">
    ${crumbBar(t.m, pg.crumbs.slice(0, -1))}
    <h1>${esc(pg.title)}</h1>
    <div class="doc-actions">
      <button class="btn" id="pa-note">+ Add to note</button>
      <button class="btn" id="pa-pj"></button>
      <button class="btn" id="pa-ck">Make checklist from steps</button>
      ${state.part ? `<button class="btn" id="pa-part">↩ ${esc(pname(state.part))}</button>` : ''}
      <span class="spacer"></span>
      <button class="btn" id="pa-print">Print</button>
      <a class="btn" href="/m/${t.m}/pages/${t.p}.html" target="_blank" rel="noopener">Original ↗</a>
    </div>
    <div class="manual-body" id="mbody">${cleanHtml(pg.html)}</div></div>`;
  bindCrumbs(el, t.m, pg.crumbs, pg.crumbPages || []);
  const body = $('#mbody', el);
  body.addEventListener('click', e => {
    const a = e.target.closest('a[data-page]');
    if (a) { e.preventDefault(); const [m, p] = a.dataset.page.split(':'); openPage(m, +p, a.textContent.trim()); return; }
    if (e.target.closest('a[data-dead]')) { e.preventDefault(); return; }
    const img = e.target.closest('img.big-img');
    if (img) { const lb = h(`<div class="lightbox"><img src="${img.src}"></div>`); lb.onclick = () => lb.remove(); document.body.append(lb); }
  });
  $('#pa-note', el).onclick = () => pickNote(`[[page:${t.m}:${t.p}|${pg.title}]]`);
  const pjBtn = $('#pa-pj', el);
  const pjLabel = () => { const n = ws.projectsWithPage(t.m, t.p).length; pjBtn.innerHTML = n ? `${I.projects} In ${n} project${n > 1 ? 's' : ''}` : '+ Add to project'; pjBtn.classList.toggle('primary', !!n); };
  pjLabel();
  pjBtn.onclick = () => pickProject({ m: t.m, p: t.p, title: pg.title }, pjLabel);
  $('#pa-ck', el).onclick = () => {
    const steps = extractSteps(body);
    const c = ws.addChecklist({ title: pg.title, part: state.part, items: steps.length ? steps : [`Read: ${pg.title}`], src: { m: t.m, p: t.p } });
    toast(steps.length ? `Checklist created with ${steps.length} steps` : 'No numbered steps found; created an empty checklist');
    openChecklist(c.id);
  };
  const back = $('#pa-part', el);
  if (back) back.onclick = () => { showTab('garage'); viewer.focusPart(state.part); };
  $('#pa-print', el).onclick = () => {
    const w = window.open('', '_blank');
    w.document.write(`<title>${esc(pg.title)}</title><style>body{font-family:sans-serif;max-width:800px;margin:20px auto}img{max-width:100%}td{border:1px solid #999;padding:4px}table{border-collapse:collapse}</style><h2>${esc(pg.title)}</h2><p style="color:#666">${esc(car.name)} · ${esc(pg.crumbs.join(' › '))}</p>${body.innerHTML}`);
    w.document.close(); setTimeout(() => w.print(), 400);
  };
}
// keep a manual page on one or more projects (tick / untick), or start a new project with it
function pickProject(ref, onChange) {
  if (!canEdit()) return toast(`View only: you can't change projects on ${car.name}`);
  openModal('Add this page to a project', `<div class="small" style="margin-bottom:6px">“${esc(ref.title)}” · tick the projects it belongs to.</div><div class="mlist" id="pjp"></div>`, true);
  const box = $('#pjp');
  const draw = () => {
    box.innerHTML = '';
    const nn = h(`<div class="mi"><b>+ New project with this page</b><small>Starts a project; name it on the next screen</small></div>`);
    nn.onclick = () => { closeModal(); const np = newProject({ title: ref.title, manuals: [{ m: ref.m, p: +ref.p, title: ref.title, added: new Date().toISOString() }] }); if (np) onChange?.(); };
    box.append(nn);
    const list = [...ws.projects].sort((a, b) => (a.status === 'done') - (b.status === 'done') || pjSort(a, b));
    for (const pj of list) {
      const on = (pj.manuals || []).some(x => x.m === ref.m && +x.p === +ref.p);
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''}><span style="flex:1">${esc(pj.title || '(untitled)')}<small>${esc(PSTATUS[pj.status] || pj.status)}${(pj.manuals || []).length ? ` · ${pj.manuals.length} manual page${pj.manuals.length > 1 ? 's' : ''}` : ''}</small></span></label>`);
      $('input', r).onchange = () => {
        const added = ws.toggleProjectManual(pj.id, ref);
        toast(added ? `Added to “${pj.title}”` : `Removed from “${pj.title}”`);
        onChange?.();
        draw();
      };
      box.append(r);
    }
  };
  draw();
}
function pickNote(linkText) {
  openModal('Add to note', `<div class="mlist" id="pn"></div>`, true);
  const box = $('#pn');
  const nn = h(`<div class="mi"><b>+ New note</b><small>Creates a note with this link</small></div>`);
  nn.onclick = () => { const n = ws.addNote({ title: linkText.replace(/^\[\[[^|]*\||\]\]$/g, ''), body: `- ${linkText}\n`, parts: state.part ? [state.part] : [] }); closeModal(); openNote(n.id); };
  box.append(nn);
  ws.notes.forEach(n => {
    const r = h(`<div class="mi">${esc(n.title)}<small>${timeAgo(n.updated)}</small></div>`);
    r.onclick = () => { ws.updateNote(n.id, { body: (n.body.trimEnd() + `\n- ${linkText}\n`) }); closeModal(); toast('Link added to “' + n.title + '”'); };
    box.append(r);
  });
}
