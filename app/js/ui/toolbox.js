// toolbox: split out of main.js (owner request 38); shared helpers and state come from main.js
import { Toolbox } from '../toolbox.js';
import { cleanUrl, sourceOf } from '../workspace.js';
import { $, $$, I, api, car, debounce, esc, extLink, fmtMoney, garage, h, ic, me, money, openModal, openTab, renderDoc, state, store, toast, toolbox, ws, youOr } from '../main.js';
import { fmtDate } from './history.js';
import { isLink, linkFields, lookupLink } from './shopping.js';
import { openProject } from './projects.js';
import { renderShelf, shelfItems } from './shelf.js';

// ================================================================ toolbox
export function openToolbox(opts = {}) {
  openTab({ id: 'toolbox', type: 'toolbox', title: 'Toolbox' });
  if (opts.focus) setTimeout(() => { const r = $(`#view-doc [data-tool="${opts.focus}"]`); if (r) { r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); } }, 30);
  // the spare parts section (opts.shelf = true, or a shopping item id to point at)
  if (opts.shelf) setTimeout(() => {
    const r = (typeof opts.shelf === 'string' && $(`#view-doc #tbshelf tr[data-id="${opts.shelf}"]`)) || $('#view-doc #tbshelf');
    if (r) { r.scrollIntoView({ block: r.tagName === 'TR' ? 'center' : 'start' }); if (r.tagName === 'TR') r.classList.add('flash'); }
  }, 30);
}
/** a toolbox table's From cell: the project / car shopping list it was bought on (or "added by hand"), then the store link */
const fromCell = (x) => `<td class="small">${x.from ? `${x.from.car === car?.id && x.from.project && ws?.project(x.from.project) ? `<a href="#" data-pj="${esc(x.from.project)}">${esc(x.from.projectTitle || 'project')}</a>` : esc(x.from.projectTitle || '')}${x.from.projectTitle ? '<br>' : ''}<span class="faint">${esc(x.from.carName || '')} shopping list</span>` : '<span class="faint">added by hand</span>'}
  ${x.url ? `<br><a href="${extLink(x.url)}" target="_blank" rel="noopener">${esc(x.source || 'link')} ↗</a>` : ''}</td>`;
/** where a tool came from, in a few words */
export const toolFrom = (x) => x.from ? `bought for ${x.from.projectTitle || x.from.carName || 'a car'}` : (x.source || '');
/** whose a tool is, for a tool from toolbox.all: '' (yours), "co-owned with bob" or "bob's" */
export const toolWhose = (x) => !x.owner ? ((x.coowners || []).length ? `co-owned with ${x.coowners.join(', ')}` : '') : x.co ? `co-owned with ${x.owner}` : `${x.owner}'s`;
/** an entry of a share list: an account name, or "group:<id>" → "<name> group" */
const shareName = (u) => u.startsWith('group:') ? `${toolbox.group(u.slice(6))?.name || 'a'} group` : u;
/** a tool's sharing, for its Share button: co-owners first, then who can just see it */
function shareLabel(x) {
  const co = x.coowners || [], see = toolbox.sharedWith(x).filter(u => !co.includes(u)).map(shareName);
  return [co.length ? `co-owned with ${co.join(', ')}` : '', see.length ? `${see.join(', ')} can see` : ''].filter(Boolean).join(' · ') || 'Share…';
}
/** where something owned together is kept: '' | 'floats' | an account */
export const keptLabel = (k) => !k ? '' : k === 'floats' ? 'floats between you' : k === me?.user ? 'kept at your place' : `kept at ${k}'s`;
/** a "kept at" picker for something `people` own together (set its value after creating it) */
const keptSel = (people) => `<select class="kept" data-kept title="Whose garage it's in"><option value="">Kept at: –</option>${people.map(u => `<option value="${esc(u)}">At ${u === me.user ? 'your place' : esc(u) + "'s"}</option>`).join('')}<option value="floats">Floats between you</option></select>`;
export function renderToolbox(el, t) {
  const q = (t.q || '').toLowerCase();
  const xs = toolbox.tools.filter(x => !q || `${x.name} ${x.brand} ${x.pn} ${x.notes} ${x.source}`.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const total = toolbox.tools.reduce((a, x) => a + money(x.price), 0);
  const bought = toolbox.tools.filter(x => x.from).length;
  // projects on the open car that use a tool: added from the toolbox, or bought for that project
  const usedIn = (id) => !ws ? [] : ws.projects.filter(p => (p.tools || []).some(r => r.id === id) || ws.linked(p.id).shopping.some(x => Toolbox.shopId(car.id, x.id) === id));
  const all = toolbox.data.shareAll || [];
  const sq = (x) => !q || `${x.name} ${x.brand} ${x.pn} ${x.notes} ${x.source} ${x.owner}`.toLowerCase().includes(q);
  const byOwner = (a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name);
  const coXs = toolbox.coOwned.filter(sq).sort(byOwner);
  const theirs = toolbox.seeOnly.filter(x => !(x.groups || []).length).filter(sq).sort(byOwner);   // the rest show under their group
  const parts = toolbox.parts.filter(sq).sort((a, b) => a.name.localeCompare(b.name));
  const groups = toolbox.groups;
  el.innerHTML = `<div class="shop tbx">
    <h1>Toolbox</h1>
    <div class="small" style="margin:-4px 0 10px">Your tools, shared by all your cars. Tools marked <b>Ordered</b> or <b>Have it</b> on a shopping list are added to the toolbox of whoever bought them.
      Add a tool to a project from here and it costs that project nothing; a tool bought <i>for</i> a project still counts in that project's spending.
      Share a tool (or your whole toolbox) with a friend and it shows up in their toolbox as yours, so they don't buy it again.
      Make a friend a <b>co-owner</b> of a tool you bought together: it's in both toolboxes and either of you can edit it.
      Put your crew in a <b>group</b> and share tools into it: everyone in it sees them in that group's toolbox.
      Parts you own together with someone (the ${ic('people')} button on a shopping list item) are listed under <b>Parts owned together</b>, with whose garage they're in.
      <b>Spare parts</b> for the open car (bought but not fitted yet) are listed under the tools, by where they're kept.</div>
    <div class="shop-summary">
      <div class="stat"><b>${toolbox.tools.length}</b><span>tools</span></div>
      <div class="stat"><b>${fmtMoney(total)}</b><span>paid for them</span></div>
      <div class="stat"><b>${bought}</b><span>from shopping lists</span></div>
      ${toolbox.coOwned.length ? `<div class="stat"><b>${toolbox.coOwned.length}</b><span>co-owned with others</span></div>` : ''}
      ${toolbox.seeOnly.length ? `<div class="stat"><b>${toolbox.seeOnly.length}</b><span>shared with you</span></div>` : ''}
      ${toolbox.parts.length ? `<div class="stat"><b>${toolbox.parts.length}</b><span>parts owned together</span></div>` : ''}
      ${ws ? `<a href="#" class="stat" id="tbshelfgo"><b>${shelfItems().length}</b><span>spare parts for this car</span></a>` : ''}
    </div>
    <form class="tb-add" id="tbadd" autocomplete="off">
      <input name="name" placeholder="Tool (e.g. 3/8 in. torque wrench)" required>
      <input name="brand" placeholder="Brand">
      <input name="url" placeholder="Paste a link: fills in the rest">
      <input name="price" placeholder="Paid">
      <input name="acquired" type="date" title="When you got it">
      <button class="btn primary">Add</button>
    </form>
    <div class="filters"><input class="field" id="tbq" placeholder="Filter…" value="${esc(t.q || '')}" style="max-width:240px">
      <span class="spacer"></span><span class="small">${all.length ? `Whole toolbox shared with <b>${all.map(shareName).map(esc).join(', ')}</b>` : ''}</span><button class="btn sm" id="tbshare">Share toolbox…</button><button class="btn sm" id="tbgroups" title="Make a group for the people you share tools with">Groups…</button></div>
    <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th><th>Shared with</th><th></th></tr></thead><tbody id="tbbody"></tbody></table>
    ${xs.length ? '' : `<div class="empty">${toolbox.tools.length ? 'No tool matches.' : 'No tools yet. Add the ones you own above.'}</div>`}
    ${ws ? '<div id="tbshelf"></div>' : ''}
    ${parts.length ? `<h3 class="tb-h">Parts owned together</h3>
      <div class="small" style="margin:-4px 0 6px">Parts bought for (or with) someone else: mark them with ${ic('people')} on a shopping list item. They're in each owner's toolbox, even if the car isn't shared.</div>
      <table class="stable"><thead><tr><th>Part</th><th>Owned by</th><th>Kept at</th><th>Paid</th><th>From</th><th></th></tr></thead><tbody id="tbparts"></tbody></table>` : ''}
    ${groups.map(g => { const gx = toolbox.groupTools(g.id).filter(sq); return `<h3 class="tb-h tb-gh">${ic('people')}${esc(g.name)} <span class="small faint">${g.members.map(youOr).map(esc).join(', ')}</span>
      <span class="spacer"></span><button class="btn sm" data-gshare="${esc(g.id)}">Share tools into it…</button></h3>
      ${gx.length ? `<table class="stable"><thead><tr><th>Tool</th><th>Whose</th><th>Brand</th><th>Notes</th><th>Paid</th><th>From</th></tr></thead><tbody data-gbody="${esc(g.id)}"></tbody></table>`
        : `<div class="small faint">${q ? 'No tool matches.' : 'Nothing shared into this group yet. Share your tools into it so the others can see what you have.'}</div>`}`; }).join('')}
    ${coXs.length ? `<h3 class="tb-h">Co-owned with others</h3>
      <div class="small" style="margin:-4px 0 6px">Kept in the other person's toolbox; you own it together, so either of you can change its details.</div>
      <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Co-owner</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th><th></th></tr></thead><tbody id="tbco"></tbody></table>` : ''}
    ${theirs.length ? `<h3 class="tb-h">Shared with you</h3>
      <table class="stable"><thead><tr><th>Tool</th><th>Brand</th><th>Bought by</th><th>Got it</th><th>Paid</th><th>From</th><th>Projects</th></tr></thead><tbody id="tbshared"></tbody></table>` : ''}</div>`;
  $('#tbshare', el).onclick = () => shareTools(null);
  if (ws) {
    renderShelf($('#tbshelf', el), t);
    $('#tbshelfgo', el).onclick = (e) => { e.preventDefault(); $('#tbshelf', el).scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  }
  $('#tbgroups', el).onclick = () => manageGroups();
  $$('[data-gshare]', el).forEach(b => b.onclick = () => shareIntoGroup(b.dataset.gshare));
  const form = $('#tbadd', el);
  form.acquired.value = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  let extra = {};
  form.url.onchange = async () => {
    const url = form.url.value.trim();
    if (!isLink(url) || !car) return;
    const r = await lookupLink(url);
    if (r.error || r.blocked || r.note) { if (r.note || r.blocked) toast(r.note || 'That store blocks lookups: fill it in by hand'); return; }
    const f = linkFields(r, r.choices?.length === 1 ? r.choices[0] : null);
    if (!form.name.value) form.name.value = f.name || '';
    if (!form.price.value) form.price.value = f.price || '';
    extra = { pn: f.pn, img: f.img, source: f.source, notes: f.notes };
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const url = form.url.value.trim();
    toolbox.add({ name: form.name.value.trim(), brand: form.brand.value.trim(), price: form.price.value.trim(), acquired: form.acquired.value,
      url: url ? cleanUrl(url) : '', source: url ? sourceOf(url) : '', ...extra });
    t.q = '';
    renderToolbox(el, t);
    $('#tbadd [name=name]', el)?.focus();
  };
  $('#tbq', el).oninput = debounce((e) => { t.q = e.target.value; renderToolbox(el, t); $('#tbq', el).focus(); $('#tbq', el).setSelectionRange(99, 99); }, 250);
  const tb = $('#tbbody', el);
  for (const x of xs) {
    const pjs = usedIn(x.id);
    const tr = h(`<tr data-tool="${esc(x.id)}">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input data-k="name" value="${esc(x.name)}"></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}
        <div style="padding-left:${x.img ? 36 : 0}px"><input data-k="notes" value="${esc(x.notes || '')}" placeholder="notes (size, where it's kept…)" class="tb-notes"></div></td>
      <td><input data-k="brand" value="${esc(x.brand || '')}" style="width:100px"></td>
      <td><input data-k="acquired" type="date" value="${esc(x.acquired || '')}" style="width:120px"></td>
      <td><input data-k="price" value="${esc(x.price || '')}" style="width:76px"></td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td>
      <td class="small"><button class="btn sm" data-a="share" title="Choose who can see this tool, or co-owns it with you">${esc(shareLabel(x))}</button>${(x.coowners || []).length ? `<div>${keptSel([me.user, ...x.coowners])}</div>` : ''}</td>
      <td><button class="hbtn" data-a="del" title="Remove from the toolbox">✕</button></td></tr>`);
    $('[data-a=share]', tr).onclick = () => shareTools(x);
    const kt = $('[data-kept]', tr);
    if (kt) { kt.value = x.keptAt || ''; kt.onchange = () => toolbox.update(x.id, { keptAt: kt.value }); }
    $$('[data-k]', tr).forEach(inp => inp.onchange = () => toolbox.update(x.id, { [inp.dataset.k]: inp.value.trim() }));
    $('[data-a=del]', tr).onclick = () => { if (confirm(`Remove “${x.name}” from your toolbox?`)) { toolbox.remove(x.id); renderToolbox(el, t); } };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tb.append(tr);
  }
  const tc = $('#tbco', el);
  for (const x of coXs) {
    const pjs = usedIn(x.id);
    const others = (x.coowners || []).filter(u => u !== me.user);
    const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-co">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input data-k="name" value="${esc(x.name)}"></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}
        <div style="padding-left:${x.img ? 36 : 0}px"><input data-k="notes" value="${esc(x.notes || '')}" placeholder="notes (size, where it's kept…)" class="tb-notes"></div></td>
      <td><input data-k="brand" value="${esc(x.brand || '')}" style="width:100px"></td>
      <td><span class="owner-tag">${esc(x.owner)}</span>${others.length ? `<div class="small faint">+ ${others.map(esc).join(', ')}</div>` : ''}${x.updatedBy ? `<div class="small faint">edited by ${esc(youOr(x.updatedBy))}</div>` : ''}<div>${keptSel([x.owner, ...x.coowners])}</div></td>
      <td><input data-k="acquired" type="date" value="${esc(x.acquired || '')}" style="width:120px"></td>
      <td><input data-k="price" value="${esc(x.price || '')}" style="width:76px"></td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td>
      <td><button class="btn sm" data-a="leave" title="Stop co-owning it (it stays in ${esc(x.owner)}'s toolbox)">Leave</button></td></tr>`);
    $$('[data-k]', tr).forEach(inp => inp.onchange = () => toolbox.coUpdate(x.owner, x.id, { [inp.dataset.k]: inp.value.trim() }));
    const kt = $('[data-kept]', tr);
    kt.value = x.keptAt || '';
    kt.onchange = () => toolbox.coUpdate(x.owner, x.id, { keptAt: kt.value });
    $('[data-a=leave]', tr).onclick = () => { if (confirm(`Stop co-owning “${x.name}”? It stays in ${x.owner}'s toolbox.`)) toolbox.coUpdate(x.owner, x.id, null, true); };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tc.append(tr);
  }
  const tp = $('#tbparts', el);
  for (const x of parts) {
    const people = x.owner ? [x.owner, ...(x.coowners || [])] : [me.user, ...(x.coowners || [])];
    const tr = h(`<tr data-tool="${esc(x.id)}">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}${x.notes ? `<div class="small" style="padding-left:${x.img ? 42 : 6}px">${esc(x.notes)}</div>` : ''}</td>
      <td>${people.map(u => `<span class="owner-tag">${esc(youOr(u))}</span>`).join(' ')}${x.owner ? `<div class="small faint">bought by ${esc(x.owner)}</div>` : '<div class="small faint">bought by you</div>'}</td>
      <td>${keptSel(people)}</td>
      <td class="small">${esc(x.price || '')}</td>
      ${fromCell(x)}
      <td>${x.owner ? `<button class="btn sm" data-a="leave" title="Stop co-owning it (it stays in ${esc(x.owner)}'s toolbox)">Leave</button>` : '<button class="hbtn" data-a="del" title="Remove from your toolbox (and theirs)">✕</button>'}</td></tr>`);
    const kt = $('[data-kept]', tr);
    kt.value = x.keptAt || '';
    kt.onchange = () => (x.owner ? toolbox.coUpdate(x.owner, x.id, { keptAt: kt.value }) : toolbox.update(x.id, { keptAt: kt.value }));
    const lv = $('[data-a=leave]', tr);
    if (lv) lv.onclick = () => { if (confirm(`Stop co-owning “${x.name}”? It stays in ${x.owner}'s toolbox.`)) toolbox.coUpdate(x.owner, x.id, null, true); };
    const dl = $('[data-a=del]', tr);
    if (dl) dl.onclick = () => { if (confirm(`Remove “${x.name}” from your toolbox? It goes from the co-owners' toolboxes too.`)) { toolbox.remove(x.id); renderToolbox(el, t); } };
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    tp.append(tr);
  }
  for (const g of groups) {
    const gb = $(`[data-gbody="${g.id}"]`, el);
    if (!gb) continue;
    for (const x of toolbox.groupTools(g.id).filter(sq).sort((a, b) => (a.owner || '').localeCompare(b.owner || '') || a.name.localeCompare(b.name))) {
      const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-theirs">
        <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}</td>
        <td><span class="owner-tag">${esc(x.owner ? x.owner : 'You')}</span>${x.keptAt ? `<div class="small faint">${esc(keptLabel(x.keptAt))}</div>` : ''}</td>
        <td class="small">${esc(x.brand || '')}</td>
        <td class="small">${esc(x.notes || '')}</td>
        <td class="small">${esc(x.price || '')}</td>
        ${fromCell(x)}</tr>`);
      $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
      gb.append(tr);
    }
  }
  const ts = $('#tbshared', el);
  for (const x of theirs) {
    const pjs = usedIn(x.id);
    const tr = h(`<tr data-tool="${esc(x.id)}" class="tb-theirs">
      <td class="name"><div>${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : ''}<span class="tb-n">${esc(x.name || '(unnamed)')}</span></div>${x.pn ? `<div class="small mono" style="padding-left:${x.img ? 42 : 6}px">#${esc(x.pn)}</div>` : ''}${x.notes ? `<div class="small" style="padding-left:${x.img ? 42 : 6}px">${esc(x.notes)}</div>` : ''}</td>
      <td class="small">${esc(x.brand || '')}</td>
      <td><span class="owner-tag">${esc(x.owner)}</span>${x.from?.carName ? `<div class="small faint">for ${esc(x.from.projectTitle || x.from.carName)}</div>` : ''}</td>
      <td class="small">${esc(fmtDate(x.acquired) || '')}</td>
      <td class="small">${esc(x.price || '')}</td>
      ${fromCell(x)}
      <td class="small">${pjs.map(p => `<a href="#" data-pj="${esc(p.id)}">${esc(p.title)}</a>`).join('<br>') || '<span class="faint">–</span>'}</td></tr>`);
    $$('[data-pj]', tr).forEach(a => a.onclick = (e) => { e.preventDefault(); openProject(a.dataset.pj); });
    ts.append(tr);
  }
}
/** choose who can see one of your tools (x) or your whole toolbox (x = null); for one tool, also who co-owns it */
async function shareTools(x) {
  const users = (await api('/api/users').catch(() => [])).filter(u => u.user !== me.user);
  openModal(x ? `Share “${x.name}”` : 'Share your toolbox', `<div class="small" style="margin-bottom:6px">${x
    ? `<b>Can see</b>: it shows up in their toolbox as yours, so they can put it on their projects instead of buying one.<br>
       <b>Co-owner</b>: you own it together (bought it together, or it's shared gear). It's in their toolbox as theirs too, and either of you can edit its details.`
    : 'Tick who can see every tool in your toolbox, including ones you add later. To share just a few, or to make someone a co-owner, use the Share button on each tool.'}</div><div class="mlist" id="tsh"></div>`, true);
  const box = $('#tsh');
  if (!users.length) { box.innerHTML = '<div class="empty">No other accounts yet. An admin can add them under your name › Manage accounts.</div>'; return; }
  const groupRows = () => {
    const all = toolbox.data.shareAll || [];
    const tl = x && toolbox.tool(x.id);
    for (const g of toolbox.groups) {
      const key = 'group:' + g.id, whole = all.includes(key);
      const on = x ? whole || (tl?.shares || []).includes(key) : whole;
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''} ${x && whole ? 'disabled' : ''}><span style="flex:1">${ic('people')}${esc(g.name)}<small>${x && whole ? 'your whole toolbox is shared into it' : `group: ${g.members.filter(u => u !== me.user).map(esc).join(', ') || 'just you'}`}</small></span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x ? tl?.shares || [] : all);
        if (e.target.checked) cur.add(key); else cur.delete(key);
        if (x) toolbox.update(x.id, { shares: [...cur] }); else toolbox.setShareAll([...cur]);
        draw();
        refresh();
      };
      box.append(r);
    }
  };
  const refresh = () => {
    const open = state.tabs.find(z => z.id === state.active);
    if (open?.type === 'toolbox') renderDoc(open);   // even if a toolbox field still has focus
  };
  const draw = () => {
    box.innerHTML = '';
    groupRows();
    const all = toolbox.data.shareAll || [];
    const tl = x && toolbox.tool(x.id);
    if (x) {
      for (const u of users) {
        const whole = all.includes(u.user), co = (tl?.coowners || []).includes(u.user), see = whole || (tl?.shares || []).includes(u.user);
        const r = h(`<div class="mi row" style="flex-wrap:nowrap;gap:8px"><span style="flex:1">${esc(u.user)}${whole ? '<small>sees your whole toolbox</small>' : ''}</span>
          <select class="field" style="width:auto">${whole ? '' : '<option value="">—</option>'}<option value="see">Can see</option><option value="co">Co-owner</option></select></div>`);
        const sel = $('select', r);
        sel.value = co ? 'co' : see ? 'see' : '';
        sel.onchange = () => {
          const shares = new Set(tl?.shares || []), coowners = new Set(tl?.coowners || []);
          shares.delete(u.user); coowners.delete(u.user);
          if (sel.value === 'see') shares.add(u.user);
          if (sel.value === 'co') coowners.add(u.user);
          toolbox.update(x.id, { shares: [...shares], coowners: [...coowners] });
          draw();
          refresh();
        };
        box.append(r);
      }
      return;
    }
    for (const u of users) {
      const whole = all.includes(u.user);
      const on = x ? whole || (tl?.shares || []).includes(u.user) : whole;
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${on ? 'checked' : ''} ${x && whole ? 'disabled' : ''}><span style="flex:1">${esc(u.user)}${x && whole ? '<small>sees your whole toolbox</small>' : ''}</span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x ? tl?.shares || [] : all);
        if (e.target.checked) cur.add(u.user); else cur.delete(u.user);
        if (x) toolbox.update(x.id, { shares: [...cur] }); else toolbox.setShareAll([...cur]);
        draw();
        refresh();
      };
      box.append(r);
    }
  };
  draw();
}

/** your groups: make one, change who's in it, rename, leave, delete */
async function manageGroups() {
  const users = (await api('/api/users').catch(() => [])).map(u => u.user);
  openModal('Groups', `<div class="small" style="margin-bottom:8px">A group is the people you share tools with (the crew that borrows each other's stuff).
    Share tools into a group (Share… on a tool, Share toolbox…, or Share tools into it on the group) and everyone in it sees them in the group's toolbox.
    Anyone in a group can add people; only whoever made it can take people out or delete it.</div>
    <div id="grl"></div>
    <h4 style="margin:12px 0 4px">New group</h4>
    <form id="grnew" autocomplete="off"><input class="field" name="name" placeholder="Group name (e.g. The garage guys)" required maxlength="60" style="width:100%">
      <div class="mlist" id="grnm" style="margin:6px 0"></div><button class="btn primary">Create group</button></form>`, true);
  const people = users.filter(u => u !== me.user);
  const nm = $('#grnm');
  nm.innerHTML = people.length ? people.map(u => `<label class="mi row" style="gap:8px"><input type="checkbox" value="${esc(u)}"><span>${esc(u)}</span></label>`).join('') : '<div class="empty">No other accounts yet.</div>';
  const run = async (fn) => {
    try { await fn(); } catch (e) { toast(e.message); }
    draw();
    const open = state.tabs.find(z => z.id === state.active);
    if (open?.type === 'toolbox') renderDoc(open);   // even if a toolbox field still has focus
  };
  $('#grnew').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    run(async () => { const g = await toolbox.groupSave(null, { name: f.name.value.trim(), members: $$('input:checked', nm).map(c => c.value) }); toast(`Made “${g.name}”`); f.reset(); });
  };
  const draw = () => {
    const box = $('#grl');
    if (!box) return;
    box.innerHTML = toolbox.groups.length ? '' : '<div class="empty">You aren\'t in any group yet.</div>';
    for (const g of toolbox.groups) {
      const boss = g.owner === me.user || me.admin;
      const r = h(`<div class="grp-box"><div class="row" style="gap:6px"><input class="field" value="${esc(g.name)}" maxlength="60" style="flex:1"><span class="small faint">made by ${esc(youOr(g.owner))}</span>
        <button class="btn sm" data-a="leave">Leave</button>${boss ? '<button class="btn sm" data-a="del">Delete</button>' : ''}</div>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:4px">${users.map(u => `<label class="small row" style="gap:4px"><input type="checkbox" value="${esc(u)}" ${g.members.includes(u) ? 'checked' : ''} ${u === g.owner || (!boss && g.members.includes(u)) ? 'disabled' : ''}>${esc(youOr(u))}</label>`).join('')}</div></div>`);
      $('input.field', r).onchange = (e) => run(() => toolbox.groupSave(g.id, { name: e.target.value.trim() }));
      $$('input[type=checkbox]', r).forEach(c => c.onchange = () => run(() => toolbox.groupSave(g.id, { members: $$('input[type=checkbox]:checked', r).map(x => x.value) })));
      $('[data-a=leave]', r).onclick = () => { if (confirm(`Leave “${g.name}”? Your tools shared into it stop showing there.`)) run(() => toolbox.groupSave(g.id, { leave: true })); };
      const del = $('[data-a=del]', r);
      if (del) del.onclick = () => { if (confirm(`Delete the group “${g.name}”? Nobody's tools are deleted; they just stop being shared through it.`)) run(() => toolbox.groupDelete(g.id)); };
      box.append(r);
    }
  };
  draw();
}
/** pick which of your tools go into a group's toolbox (or all of them, including later ones) */
function shareIntoGroup(gid) {
  const g = toolbox.group(gid);
  if (!g) return;
  const key = 'group:' + gid;
  openModal(`Share tools into “${g.name}”`, `<div class="small" style="margin-bottom:6px">Everyone in the group (${g.members.filter(u => u !== me.user).map(esc).join(', ') || 'just you so far'}) sees the tools you tick here.</div>
    <label class="mi row" style="gap:8px"><input type="checkbox" id="gsall"><b>All my tools</b><span class="small faint">including ones I add later</span></label><div class="mlist" id="gsl"></div>`, true);
  const refresh = () => { const open = state.tabs.find(z => z.id === state.active); if (open?.type === 'toolbox') renderDoc(open); };
  const draw = () => {
    const whole = (toolbox.data.shareAll || []).includes(key);
    $('#gsall').checked = whole;
    const box = $('#gsl');
    box.innerHTML = toolbox.tools.length ? '' : '<div class="empty">No tools in your toolbox yet.</div>';
    for (const x of [...toolbox.tools].sort((a, b) => a.name.localeCompare(b.name))) {
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${whole || (x.shares || []).includes(key) ? 'checked' : ''} ${whole ? 'disabled' : ''}><span style="flex:1">${esc(x.name || '(unnamed)')}${x.brand ? `<small>${esc(x.brand)}</small>` : ''}</span></label>`);
      $('input', r).onchange = (e) => {
        const cur = new Set(x.shares || []);
        if (e.target.checked) cur.add(key); else cur.delete(key);
        toolbox.update(x.id, { shares: [...cur] });
        refresh();
      };
      box.append(r);
    }
  };
  $('#gsall').onchange = (e) => {
    const cur = new Set(toolbox.data.shareAll || []);
    if (e.target.checked) cur.add(key); else cur.delete(key);
    toolbox.setShareAll([...cur]);
    draw();
    refresh();
  };
  draw();
}
