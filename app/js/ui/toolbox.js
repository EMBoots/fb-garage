// toolbox: the Toolbox page (owner request 40). Sharing goes by location: tools and spare parts are kept in a location (your garage,
// a shared shop, a storage unit…) and a bin in it; everyone in a location sees and uses what's kept there. The page is a strip of
// location cards over a board with one column per bin; a click puts a tool / part in the Properties panel (Details tab).
// Tools live in their owner's toolbox.json (`loc`, `bin`); spare parts stay on their car's shopping list (`place`, `bin`, `fits`).
import { Toolbox } from '../toolbox.js';
import { cleanUrl, fittedOn, sourceOf } from '../workspace.js';
import { $, $$, I, api, canEdit, car, closeModal, debounce, esc, extLink, fmtMoney, garage, h, ic, inspect, inspector, me, money, openModal, openTab, panel, renderDoc, renderLeft, state, toast, toolbox, ws, youOr } from '../main.js';
import { fmtDate, openHistory } from './history.js';
import { isLink, linkFields, lookupLink, partPicker } from './shopping.js';
import { openProject } from './projects.js';
import { trashed } from './trash.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KIND_ICON = { home: 'home', shop: 'people', storage: 'wh', other: 'box' };
const KINDS = [['home', 'Garage'], ['shop', 'Shared shop'], ['storage', 'Storage'], ['other', 'Other']];
const ELSE = 'else';   // the pseudo-location for things you can see that are kept somewhere you're not in
let USERS = null;      // account names, for the people pickers (loaded once)
const users = async () => (USERS ||= (await api('/api/users').catch(() => [])).map(u => u.user));

/** where a tool came from, in a few words */
export const toolFrom = (x) => x.from ? `bought for ${x.from.projectTitle || x.from.carName || 'a car'}` : (x.source || '');
/** whose a tool is, for a tool from toolbox.all: '' (yours), "co-owned with bob" or "bob's" */
export const toolWhose = (x) => !x.owner ? ((x.coowners || []).length ? `co-owned with ${x.coowners.join(', ')}` : '') : x.co ? `co-owned with ${x.owner}` : `${x.owner}'s`;
/** a location's name ('' when it isn't one of yours) */
export const locName = (id) => toolbox.loc(id)?.name || '';
/** "Shop › Drawer 2" for a location + bin */
export function placeName(loc, bin) {
  const l = toolbox.loc(loc);
  if (!l) return '';
  const b = l.bins.find(x => x.id === bin);
  return b ? `${l.name} › ${b.name}` : l.name;
}
const carName = (id) => (garage?.cars || []).find(c => c.id === id)?.name || id;
const shareName = (u) => u.startsWith('group:') ? `${toolbox.group(u.slice(6))?.name || 'a'} group` : youOr(u);
const people = (l) => l.members.length === 1 && l.members[0] === me.user ? 'just you' : l.members.map(u => (u === me.user ? 'you' : u)).join(', ');

// ---------------------------------------------------------------- items (tools + spare parts, one shape for the board)
/** spare parts you can see: the server's list for every car, with the open car's from its workspace (so edits show at once) */
function spares() {
  const srv = toolbox.spares;
  if (!ws) return srv;
  const mine = new Map(srv.filter(p => p.car === car.id).map(p => [p.id, p]));
  const edit = canEdit(), cutoff = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const out = srv.filter(p => p.car !== car.id);
  for (const s of ws.shopping) {
    if (s.status !== 'have' || s.kind === 'tool') continue;
    const sv = mine.get(s.id);
    const fitted = fittedOn(s, ws.history);
    const st = fitted ? (fitted >= cutoff ? 'fitted' : null) : (s.place || s.shelf || s.loc) ? 'spare' : edit ? 'loose' : null;
    if (!st || (!edit && !sv)) continue;
    const fits = (s.fits || []).filter(c => c !== car.id && (garage?.cars || []).some(g => g.id === c));
    out.push({ ...s, fitted, car: car.id, carName: car.name, carOwner: car.owner, state: st, can: edit ? 'edit' : sv?.can || 'view', fitsIds: fits,
      alsoFits: [...fits.map(c => ({ car: c, name: carName(c), why: 'marked' })), ...(sv?.alsoFits || []).filter(f => f.why !== 'marked' && !fits.includes(f.car))] });
  }
  return out;
}
function items() {
  const out = [];
  for (const x of toolbox.tools) out.push({ key: `t::${x.id}`, type: 'tool', x, name: x.name, loc: toolbox.locOf(x) || null, bin: x.bin || '', can: 'edit' });
  for (const x of toolbox.shared) {
    if (x.kind === 'part') continue;
    const loc = x.at || (toolbox.loc(x.loc) ? x.loc : null);
    out.push({ key: `t:${x.owner}:${x.id}`, type: 'tool', x, name: x.name, loc, bin: x.bin || '', can: x.co ? 'edit' : x.at ? 'bin' : 'view' });
  }
  for (const p of spares()) {
    if (p.state !== 'spare') continue;
    // no place yet (the old shelf flag) = it's in the car owner's garage: yours when you own the car
    const loc = toolbox.loc(p.place) ? p.place : !p.place && garage.cars?.find(c => c.id === p.car)?.role === 'owner' ? toolbox.home?.id || null : null;
    out.push({ key: `p:${p.car}:${p.id}`, type: 'part', x: p, name: p.name, loc, bin: p.bin || '', can: p.can });
  }
  return out;
}
const findItem = (key) => items().find(i => i.key === key);
const price = (it) => money(it.x.price) * (it.type === 'part' ? (parseFloat(it.x.qty) || 1) : 1);

/** move a tool / part to a location (and bin); `bin` only = another bin in the same location */
function move(it, fields) {
  if (it.type === 'tool') {
    if (!it.x.owner) toolbox.update(it.x.id, fields);
    else toolbox.placeTool(it.x, fields);
    return;
  }
  const f = {};
  if ('loc' in fields) f.place = fields.loc;
  if ('bin' in fields) f.bin = fields.bin;
  patchPart(it.x, f);
}
/** change a spare part: through the open car's workspace when you can edit it (shows at once), else on the server */
function patchPart(p, f) {
  if (ws && p.car === car.id && canEdit()) {
    const extra = 'place' in f ? { shelf: true, loc: '', ...('bin' in f ? {} : { bin: '' }) } : {};
    ws.updateShop(p.id, { ...f, ...extra });
  } else toolbox.patchSpare(p, f);
}

// ---------------------------------------------------------------- the page
export function openToolbox(opts = {}) {
  openTab({ id: 'toolbox', type: 'toolbox', title: 'Toolbox' });
  const t = state.tabs.find(x => x.id === 'toolbox');
  let key = opts.key || (opts.focus ? items().find(i => i.type === 'tool' && i.x.id === opts.focus)?.key : null);
  if (!key && typeof opts.shelf === 'string') key = `p:${car?.id}:${opts.shelf}`;
  const it = key && findItem(key);
  if (it) { t.loc = it.loc || ELSE; t.sel = key; t.kind = 'all'; t.q = ''; }
  if (opts.loc) t.loc = opts.loc;
  if (it || opts.loc) renderDoc(t);
  if (it) { inspectItem(it.key); setTimeout(() => { const c = $(`#view-doc [data-key="${CSS.escape(it.key)}"]`); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } }, 30); }
  if (opts.bin) setTimeout(() => { const c = $(`#view-doc [data-bin="${CSS.escape(opts.bin)}"]`); if (c) { c.scrollIntoView({ block: 'nearest', inline: 'center' }); c.classList.add('flash'); } }, 30);
  if (opts.shelf === true) setTimeout(() => $('#view-doc #tbloose')?.scrollIntoView({ block: 'start' }), 30);
}

const usedIn = (id) => !ws ? [] : ws.projects.filter(p => (p.tools || []).some(r => r.id === id) || ws.linked(p.id).shopping.some(x => Toolbox.shopId(car.id, x.id) === id));

function cardHtml(it, sel) {
  const x = it.x, part = it.type === 'part';
  const sub = part ? [x.pn ? '#' + x.pn : '', x.price, x.buyer && x.buyer !== me.user ? `${x.buyer}'s` : ''] : [x.brand, x.price, x.owner ? (x.co ? '' : `${x.owner}'s`) : ''];
  const badges = part
    ? [`<span class="badge">${esc(x.carName)}</span>`, ...(x.alsoFits || []).map(f => `<span class="badge fits" title="${f.why === 'marked' ? 'Marked as fitting' : 'Same part number on that car'}">also fits ${esc(f.name)}</span>`)]
    : [toolWhose(x) && (x.coowners || []).length + (x.co ? 1 : 0) ? `<span class="owner-tag">${esc(toolWhose(x))}</span>` : '', x.from?.projectTitle ? `<span class="owner-tag">bought for ${esc(x.from.projectTitle)}</span>` : ''];
  const b = badges.filter(Boolean).join(' ');
  return `<div class="pj-card tbc${part ? ' part' : ''}${sel ? ' sel' : ''}" data-key="${esc(it.key)}" ${it.can !== 'view' ? 'draggable="true"' : ''}>
    <div class="tb-card"><div class="tb-pic">${x.img ? `<img src="${esc(x.img)}" referrerpolicy="no-referrer" alt="">` : I[part ? 'box' : 'toolbox']}</div>
    <div style="min-width:0"><div class="t">${esc(x.name || '(unnamed)')}${part && +x.qty > 1 ? ` <span class="faint">× ${esc(String(x.qty))}</span>` : ''}</div>
      ${sub.filter(Boolean).length ? `<div class="m">${sub.filter(Boolean).map(esc).join(' · ')}</div>` : ''}${b ? `<div class="m">${b}</div>` : ''}</div></div></div>`;
}

export function renderToolbox(el, t) {
  const all = items();
  const home = toolbox.home;
  if (!t.loc || (t.loc !== ELSE && !toolbox.loc(t.loc))) t.loc = home?.id || ELSE;
  t.kind ||= 'all';
  const L = t.loc === ELSE ? null : toolbox.loc(t.loc);
  const elsewhere = all.filter(i => !i.loc);
  const q = (t.q || '').toLowerCase();
  const hit = (i) => (t.kind === 'all' || (t.kind === 'tools') === (i.type === 'tool')) && (!t.car || (i.type === 'part' && i.x.car === t.car))
    && (!q || `${i.x.name} ${i.x.brand || ''} ${i.x.pn || ''} ${i.x.notes || ''} ${i.x.owner || ''} ${i.x.carName || ''}`.toLowerCase().includes(q));
  const here = all.filter(i => (L ? i.loc === L.id : !i.loc));
  const shown = here.filter(hit).sort((a, b) => a.type.localeCompare(b.type) * -1 || a.name.localeCompare(b.name));
  const sp = spares(), loose = sp.filter(p => p.state === 'loose' && p.can === 'edit'), fitted = sp.filter(p => p.state === 'fitted' && p.can === 'edit').sort((a, b) => b.fitted.localeCompare(a.fitted));
  const cars = [...new Map(sp.filter(p => p.state === 'spare').map(p => [p.car, p.carName])).entries()];
  const count = (lid, type) => all.filter(i => i.loc === lid && i.type === type).length;
  const meta = (l) => [l.owner ? (l.owner === me.user ? '' : `${l.owner}'s`) : 'no owner', people(l), `${count(l.id, 'tool')} tool${count(l.id, 'tool') === 1 ? '' : 's'}`, count(l.id, 'part') ? `${count(l.id, 'part')} part${count(l.id, 'part') === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
  const cols = L ? [...L.bins.map(b => ({ id: b.id, name: b.name })), { id: '', name: 'Not in a bin yet', loose: true }] : [{ id: '', name: 'Kept where you aren’t a member', loose: true }];
  const inCol = (c) => shown.filter(i => (L ? (c.id ? i.bin === c.id : !L.bins.some(b => b.id === i.bin)) : true));
  const worth = here.reduce((n, i) => n + price(i), 0);
  el.innerHTML = `<div class="shop tbx">
    <h1>Toolbox</h1>
    <div class="loc-strip">
      ${toolbox.locs.map(l => `<div class="loc${l.id === t.loc ? ' on' : ''}" data-loc="${esc(l.id)}" title="Drop a card here to move it to ${esc(l.name)}"><b>${I[KIND_ICON[l.kind] || 'box']}${esc(l.name)}</b><div class="m">${esc(meta(l))}</div></div>`).join('')}
      ${elsewhere.length ? `<div class="loc${t.loc === ELSE ? ' on' : ''}" data-loc="${ELSE}"><b>${I.people}Elsewhere</b><div class="m">${elsewhere.length} thing${elsewhere.length === 1 ? '' : 's'} you can see, kept where you aren’t a member</div></div>` : ''}
      <button class="loc new" id="tbnewloc" ${toolbox.canMakeLoc ? '' : `disabled title="You have ${toolbox.locLimit} locations of your own, the most you can make. Delete one, or ask an admin."`}>${I.plus}New location</button>
    </div>
    <div class="shop-summary">
      <div class="stat"><b>${here.filter(i => i.type === 'tool').length}</b><span>tools here</span></div>
      <div class="stat"><b>${here.filter(i => i.type === 'part').length}</b><span>spare parts here</span></div>
      <div class="stat"><b>${fmtMoney(worth)}</b><span>worth</span></div>
      ${L ? `<div class="stat"><b>${L.members.length}</b><span>${L.members.length === 1 ? 'person' : 'people'} <span class="who">${L.members.map(u => `<span class="owner-tag">${esc(youOr(u))}</span>`).join('')}</span></span></div>` : ''}
      ${loose.length ? `<a href="#" class="stat" id="tblgo"><b>${loose.length}</b><span>bought, not put away</span></a>` : ''}
    </div>
    <div class="filters row" style="gap:6px">
      <div class="grp" id="tbkind">${[['all', 'All'], ['tools', 'Tools'], ['parts', 'Spare parts']].map(([k, n]) => `<button data-k="${k}" class="${t.kind === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${cars.length ? `<select class="field" id="tbcar" style="width:auto"><option value="">Every car</option>${cars.map(([id, n]) => `<option value="${esc(id)}" ${t.car === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
      <input class="field" id="tbq" placeholder="Filter…" value="${esc(t.q || '')}" style="max-width:200px">
      <span class="spacer"></span>
      ${L ? `<button class="btn sm" id="tbbin">${I.plus}New bin</button><button class="btn sm" id="tbset">Location settings…</button>` : ''}
      ${ws && canEdit() ? `<button class="btn sm" id="tbaddp" title="A spare part for ${esc(car.name)}">${I.plus}Add spare part</button>` : ''}
      <button class="btn sm primary" id="tbaddt">${I.plus}Add tool</button>
    </div>
    ${L && L.home === me.user && L.members.length === 1 && !all.some(i => i.x.owner) ? `<div class="small faint" style="margin:-2px 0 6px">Only you can see what's in your garage. Add people in Location settings, or make a shared location (a friend's shop, a storage unit) and move things there.</div>` : ''}
    <div class="pj-board" style="--cols:${cols.length}">
      ${cols.map(c => { const xs = inCol(c), sum = xs.reduce((n, i) => n + price(i), 0); return `<div class="pj-col${c.loose ? ' loose' : ''}" data-bin="${esc(c.id)}">
        <div class="pj-col-h">${c.loose ? '' : ic('box')}<span class="${c.loose ? 'faint' : ''}">${esc(c.name)}</span> <span class="badge">${xs.length}</span><span class="spacer"></span>${sum ? `<span class="small faint">${fmtMoney(sum)}</span>` : ''}</div>
        ${xs.map(i => cardHtml(i, i.key === t.sel)).join('')}
        ${c.loose && L ? `<div class="bin-new">${xs.length || L.bins.length ? 'Drag cards between bins, or onto a location above to move them there' : 'Nothing here yet. Add a tool or a spare part, or drag one here from another location.'}</div>` : ''}</div>`; }).join('')}
    </div>
    ${!shown.length && here.length ? '<div class="empty">Nothing here matches.</div>' : ''}
    ${loose.length ? `<h3 class="tb-h" id="tbloose">${ic('box')}Bought, not put away yet <span class="small faint" style="font-weight:400;margin-left:6px">spare parts on your shopping lists: put them somewhere, or mark them fitted</span></h3>
      <table class="stable sh-table tb-loose"><thead><tr><th>Part</th><th class="hide-phone">Car</th><th class="hide-phone">Qty</th><th></th></tr></thead><tbody>${loose.map(p => `<tr data-lp="${esc(p.car)}:${esc(p.id)}">
        <td class="name"><b style="font-weight:500">${esc(p.name || '(unnamed)')}</b>${p.pn ? `<div class="small mono">#${esc(p.pn)}</div>` : ''}<span class="small faint phone-only">${esc(p.carName)}</span></td><td class="small hide-phone">${esc(p.carName)}</td><td class="small hide-phone">${esc(String(p.qty || 1))}</td>
        <td class="tb-acts">${L ? `<button class="btn sm" data-a="here">Put in ${esc(L.name)}</button> ` : ''}<button class="btn sm" data-a="fit">Fitted</button></td></tr>`).join('')}</tbody></table>` : ''}
    ${fitted.length ? `<details class="sh-more"><summary class="small">Fitted lately (${fitted.length})</summary>
      <table class="stable sh-table"><thead><tr><th>Part</th><th class="hide-phone">Car</th><th>Fitted</th><th></th></tr></thead><tbody>${fitted.map(p => `<tr data-lp="${esc(p.car)}:${esc(p.id)}">
        <td class="name">${esc(p.name || '(unnamed)')}</td><td class="small hide-phone">${esc(p.carName)}</td><td class="small">${esc(fmtDate(p.fitted) || p.fitted)}</td>
        <td style="text-align:right"><button class="btn sm" data-a="back" title="Not fitted after all">Back in the toolbox</button></td></tr>`).join('')}</tbody></table></details>` : ''}
  </div>`;
  const redraw = () => renderToolbox(el, t);

  $$('.loc[data-loc]', el).forEach(c => {
    c.onclick = () => { t.loc = c.dataset.loc; t.sel = null; redraw(); if (state.left === 'toolbox') renderLeft(); };
    if (c.dataset.loc === ELSE) return;
    c.ondragover = (e) => { if (drag?.can === 'edit') { e.preventDefault(); c.classList.add('over'); } };
    c.ondragleave = () => c.classList.remove('over');
    c.ondrop = (e) => { e.preventDefault(); c.classList.remove('over'); if (drag && drag.loc !== c.dataset.loc) { move(drag, { loc: c.dataset.loc, bin: '' }); toast(`Moved “${drag.name}” to ${locName(c.dataset.loc)}`); } };
  });
  $('#tbnewloc', el).onclick = () => locSettings(null, (l) => { t.loc = l.id; redraw(); });
  $$('#tbkind button', el).forEach(b => b.onclick = () => { t.kind = b.dataset.k; redraw(); });
  const cs = $('#tbcar', el);
  if (cs) cs.onchange = () => { t.car = cs.value; redraw(); };
  $('#tbq', el).oninput = debounce((e) => { t.q = e.target.value; redraw(); $('#tbq', el).focus(); $('#tbq', el).setSelectionRange(99, 99); }, 250);
  if (L) {
    $('#tbbin', el).onclick = () => newBin(L);
    $('#tbset', el).onclick = () => locSettings(L, null);
  }
  $('#tbaddt', el).onclick = () => addTool(L);
  if ($('#tbaddp', el)) $('#tbaddp', el).onclick = () => addSpare(L);
  if ($('#tblgo', el)) $('#tblgo', el).onclick = (e) => { e.preventDefault(); $('#tbloose', el).scrollIntoView({ block: 'start', behavior: 'smooth' }); };

  // cards: click → Properties; drag between bins / onto a location
  let drag = null;
  $$('.tbc', el).forEach(c => {
    const it = shown.find(i => i.key === c.dataset.key);
    c.onclick = () => { t.sel = it.key; $$('.tbc.sel', el).forEach(x => x.classList.remove('sel')); c.classList.add('sel'); inspectItem(it.key); };
    c.ondragstart = (e) => { drag = it; e.dataTransfer.setData('text/x-tool', it.key); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
    c.ondragend = () => { drag = null; c.classList.remove('dragging'); $$('.over', el).forEach(x => x.classList.remove('over')); };
  });
  if (L) $$('.pj-col', el).forEach(col => {
    col.ondragover = (e) => { if (drag && drag.can !== 'view') { e.preventDefault(); col.classList.add('over'); } };
    col.ondragleave = (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = (e) => { e.preventDefault(); col.classList.remove('over'); if (drag && drag.bin !== col.dataset.bin) move(drag, { bin: col.dataset.bin }); };
  });

  // bought-but-not-put-away and fitted lists
  $$('tr[data-lp]', el).forEach(tr => {
    const p = sp.find(x => `${x.car}:${x.id}` === tr.dataset.lp);
    const b = (a) => $(`[data-a=${a}]`, tr);
    if (b('here')) b('here').onclick = () => { patchPart(p, { place: L.id }); toast(`“${p.name}” is in ${L.name}`); };
    if (b('fit')) b('fit').onclick = () => fitPart(p);
    if (b('back')) b('back').onclick = () => patchPart(p, { fitted: '' });
  });
  // the inspector follows redraws (e.g. after a move)
  if (state.prop === 'inspect' && inspector.key?.startsWith('tb:') && !document.activeElement?.closest?.('#props')) inspectItem(inspector.key.slice(3), false);
}

function fitPart(p) {
  patchPart(p, { fitted: today() });
  const go = ws && p.car === car.id ? () => openHistory({ draft: { title: `Fitted ${p.name}`, parts: p.part ? [p.part] : [], by: 'me', kind: 'repair', mileage: car.mileage || '', notes: p.pn ? `Part #${p.pn}` : '' } }) : null;
  toast(`“${p.name}” marked fitted`, go ? { label: 'Log in history', go } : undefined);
}

// ---------------------------------------------------------------- left panel: a tree of locations and bins
export function leftToolboxTree(el, keepQ = '') {
  const all = items();
  const nTools = all.filter(i => i.type === 'tool').length, nParts = all.filter(i => i.type === 'part').length;
  el.innerHTML = `<div class="lp-head"><div class="lp-row"><input class="field lp-q" placeholder="Filter tools and parts…" value="${esc(keepQ)}"><button class="btn primary sm" id="tb-open">Open</button></div>
      <div class="small" style="margin-top:4px">${toolbox.locs.length} location${toolbox.locs.length === 1 ? '' : 's'} · ${nTools} tool${nTools === 1 ? '' : 's'} · ${nParts} spare part${nParts === 1 ? '' : 's'}</div></div>
    <div class="lp-body" id="tblist"></div>`;
  $('#tb-open', el).onclick = () => openToolbox();
  const cur = state.tabs.find(x => x.id === 'toolbox');
  const draw = () => {
    const q = $('.lp-q', el).value.toLowerCase().trim();
    const list = $('#tblist', el);
    list.innerHTML = '';
    if (q) {   // filtering: the matching things, each under where it is
      const xs = all.filter(i => `${i.x.name} ${i.x.brand || ''} ${i.x.pn || ''} ${i.x.notes || ''} ${i.x.owner || ''}`.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
      if (!xs.length) list.innerHTML = '<div class="empty">Nothing matches.</div>';
      for (const i of xs) {
        const row = h(`<div class="li li-col"><span>${i.type === 'part' ? '<span class="faint">part · </span>' : ''}${esc(i.name || '(unnamed)')}</span><span class="sub">${esc([i.loc ? placeName(i.loc, i.bin) : 'Elsewhere', i.type === 'part' ? i.x.carName : toolWhose(i.x)].filter(Boolean).join(' · '))}</span></div>`);
        row.onclick = () => openToolbox({ key: i.key });
        list.append(row);
      }
      return;
    }
    list.append(h('<div class="grp-h">Locations</div>'));
    for (const l of toolbox.locs) {
      const n = all.filter(i => i.loc === l.id);
      const row = h(`<div class="li${cur?.loc === l.id && state.active === 'toolbox' ? ' active' : ''}">${ic(KIND_ICON[l.kind] || 'box')}${esc(l.name)}<span class="meta">${n.length}</span></div>`);
      row.onclick = () => openToolbox({ loc: l.id });
      list.append(row);
      for (const b of l.bins) {
        const r = h(`<div class="li lv1">${esc(b.name)}<span class="meta">${n.filter(i => i.bin === b.id).length}</span></div>`);
        r.onclick = () => openToolbox({ loc: l.id, bin: b.id });
        list.append(r);
      }
      const rest = n.filter(i => !l.bins.some(b => b.id === i.bin)).length;
      if (l.bins.length && rest) { const r = h(`<div class="li lv1 faint">Not in a bin yet<span class="meta">${rest}</span></div>`); r.onclick = () => openToolbox({ loc: l.id, bin: '' }); list.append(r); }
    }
    const els = all.filter(i => !i.loc).length;
    if (els) { const r = h(`<div class="li">${ic('people')}Elsewhere<span class="meta">${els}</span></div>`); r.onclick = () => openToolbox({ loc: ELSE }); list.append(r); }
    const loose = spares().filter(p => p.state === 'loose' && p.can === 'edit').length;
    if (loose) { const r = h(`<div class="li faint">${ic('box')}Bought, not put away<span class="meta">${loose}</span></div>`); r.onclick = () => openToolbox({ shelf: true }); list.append(r); }
    if (toolbox.canMakeLoc) { const r = h(`<div class="li faint">${ic('plus')}New location…</div>`); r.onclick = () => locSettings(null, (l) => openToolbox({ loc: l.id })); list.append(r); }
  };
  $('.lp-q', el).oninput = draw;
  draw();
}

// ---------------------------------------------------------------- Properties panel (Details tab)
export function inspectItem(key, reveal = true) {
  inspect('tb:' + key, (sc) => drawItem(sc, key), reveal);
}
function drawItem(sc, key) {
  const it = findItem(key);
  if (!it) { sc.innerHTML = '<div class="insp-empty"><h3>Not here any more</h3><p>It was moved somewhere you can\'t see, or deleted.</p></div>'; return; }
  const x = it.x, part = it.type === 'part', mine = !part && !x.owner, edit = it.can === 'edit';
  const where = it.loc ? toolbox.loc(it.loc) : null;
  sc.append(h(`<div class="pp-title"><h2>${I[part ? 'box' : 'toolbox']}<span>${esc(x.name || '(unnamed)')}</span></h2><div class="small faint">${part ? `Spare part · ${esc(x.carName)}` : `Tool${x.brand ? ' · ' + esc(x.brand) : ''}${x.pn ? ' ' + esc(x.pn) : ''}`}</div></div>`));

  // where it is
  const pw = panel(sc, 'tb-where', 'Where it is');
  const locOpts = (cur) => toolbox.locs.map(l => `<option value="${esc(l.id)}" ${l.id === cur ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  const binOpts = (l, cur) => `<option value="">Not in a bin</option>${(l?.bins || []).map(b => `<option value="${esc(b.id)}" ${b.id === cur ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}`;
  pw.innerHTML = `<div class="form-grid tbi-grid">
      <label class="small">Location</label>${edit ? `<select class="field" id="tbi-loc">${where ? '' : '<option value="" selected>– somewhere you aren’t in –</option>'}${locOpts(it.loc)}</select>` : `<span>${esc(where?.name || 'somewhere you aren’t a member')}</span>`}
      <label class="small">Bin</label>${where && it.can !== 'view' ? `<select class="field" id="tbi-bin">${binOpts(where, it.bin)}</select>` : `<span class="faint">${esc(where?.bins.find(b => b.id === it.bin)?.name || '–')}</span>`}
    </div><div class="small faint" style="margin-top:5px">${where ? `Everyone in ${esc(where.name)} (${esc(people(where))}) can see and use it.` : 'It’s kept in a location you aren’t in; you see it because you can open its car, co-own it, or it was shared with you.'}</div>`;
  const ls = $('#tbi-loc', pw), bs = $('#tbi-bin', pw);
  if (ls) ls.onchange = () => { if (ls.value) move(it, { loc: ls.value, bin: '' }); };
  if (bs) bs.onchange = () => move(it, { bin: bs.value });

  // owned by
  const po = panel(sc, 'tb-own', 'Owned by');
  if (part) {
    const own = [x.buyer || x.carOwner, ...(x.owners || [])].filter((u, i, a) => u && a.indexOf(u) === i);
    po.innerHTML = `${own.map(u => `<span class="owner-tag">${esc(youOr(u))}</span>`).join(' ')}<div class="small faint" style="margin-top:5px">${own.length > 1 ? 'Bought together. ' : ''}Change who owns it with the ${ic('people')} button on the ${esc(x.carName)} shopping list.</div>`;
  } else if (mine) {
    const co = x.coowners || [], also = (x.shares || []);
    po.innerHTML = `<span class="owner-tag">you</span> ${co.map(u => `<span class="owner-tag">${esc(u)} <a href="#" data-unco="${esc(u)}" title="Not a co-owner any more">✕</a></span>`).join(' ')}
      <select class="field sm-sel" id="tbi-co" style="width:auto;margin-left:4px"><option value="">+ co-owner…</option></select>
      <div class="small faint" style="margin-top:5px">Co-owners can change its details, move it to any location they're in, and always see it.</div>
      ${also.length ? `<div class="small" style="margin-top:6px">Also shared with: ${also.map(u => `<span class="owner-tag">${esc(shareName(u))} <a href="#" data-unshare="${esc(u)}" title="Stop sharing it with them">✕</a></span>`).join(' ')}</div>` : ''}`;
    users().then(us => { const s = $('#tbi-co', po); if (s) s.innerHTML += us.filter(u => u !== me.user && !co.includes(u)).map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join(''); });
    $('#tbi-co', po).onchange = (e) => { if (e.target.value) toolbox.update(x.id, { coowners: [...co, e.target.value] }); };
    $$('[data-unco]', po).forEach(a => a.onclick = (e) => { e.preventDefault(); toolbox.update(x.id, { coowners: co.filter(u => u !== a.dataset.unco) }); });
    $$('[data-unshare]', po).forEach(a => a.onclick = (e) => { e.preventDefault(); toolbox.update(x.id, { shares: also.filter(u => u !== a.dataset.unshare) }); });
  } else {
    po.innerHTML = `<span class="owner-tag">${esc(x.owner)}</span> ${(x.coowners || []).map(u => `<span class="owner-tag">${esc(youOr(u))}</span>`).join(' ')}
      ${x.co ? `<div class="row" style="margin-top:6px;gap:6px"><button class="btn sm" id="tbi-leave">Stop co-owning</button><span class="small faint">It stays in ${esc(x.owner)}'s toolbox.</span></div>` : ''}`;
    if (x.co) $('#tbi-leave', po).onclick = () => { if (confirm(`Stop co-owning “${x.name}”? It stays in ${x.owner}'s toolbox.`)) toolbox.coUpdate(x.owner, x.id, null, true); };
  }

  // details
  const pd = panel(sc, 'tb-det', 'Details');
  if (!part && (mine || x.co)) {
    const fld = (k, label, type = 'text') => `<label class="small">${label}</label><input class="field" data-k="${k}" type="${type}" value="${esc(x[k] || '')}">`;
    pd.innerHTML = `<div class="form-grid tbi-grid">${fld('name', 'Name')}${fld('brand', 'Brand')}${fld('pn', 'Part #')}${fld('price', 'Paid')}${fld('acquired', 'Got it', 'date')}${fld('url', 'Link')}
      <label class="small">Notes</label><textarea class="field" data-k="notes" rows="2" placeholder="size, condition…">${esc(x.notes || '')}</textarea></div>
      ${x.url ? `<div class="small" style="margin-top:4px"><a href="${extLink(x.url)}" target="_blank" rel="noopener">${esc(x.source || 'Open the link')} ↗</a></div>` : ''}
      <div class="small faint" style="margin-top:4px">${x.from ? `Bought on the ${esc(x.from.carName || '')} shopping list${x.from.projectTitle ? ` for ${esc(x.from.projectTitle)}` : ''}.` : 'Added by hand.'}${x.updatedBy && x.updatedBy !== me.user ? ` Last changed by ${esc(x.updatedBy)}.` : ''}</div>`;
    $$('[data-k]', pd).forEach(inp => inp.onchange = () => {
      const v = inp.value.trim(), f = { [inp.dataset.k]: inp.dataset.k === 'url' && v ? cleanUrl(v) : v };
      if (mine) toolbox.update(x.id, f); else toolbox.coUpdate(x.owner, x.id, f);
    });
  } else {
    const row = (label, v) => v ? `<label class="small">${label}</label><span>${v}</span>` : '';
    pd.innerHTML = `<div class="form-grid tbi-grid">${part ? row('Part #', x.pn ? `<span class="mono">${esc(x.pn)}</span>` : '') + row('Qty', esc(String(x.qty || 1))) + row('Paid', esc(x.price || ''))
      : row('Brand', esc(x.brand || '')) + row('Part #', esc(x.pn || '')) + row('Paid', esc(x.price || '')) + row('Got it', esc(fmtDate(x.acquired) || ''))}
      ${row('Notes', esc(x.notes || ''))}${x.url ? row('Link', `<a href="${extLink(x.url)}" target="_blank" rel="noopener">${esc(x.source || 'open')} ↗</a>`) : ''}</div>`;
    if (part && ws && x.car === car.id) pd.append(h(`<div class="small" style="margin-top:4px"><a href="#" id="tbi-shop">${ic('shopping')}On the ${esc(x.carName)} shopping list</a></div>`));
    const sl = $('#tbi-shop', pd);
    if (sl) sl.onclick = (e) => { e.preventDefault(); import('./shopping.js').then(m => m.openShopping()); };
  }

  if (part) {   // which other cars it fits
    const pf = panel(sc, 'tb-fits', 'Also fits', (x.alsoFits || []).length || '');
    const others = (garage?.cars || []).filter(c => c.id !== x.car);
    const auto = (x.alsoFits || []).filter(f => f.why !== 'marked');
    pf.innerHTML = `${edit && others.length ? others.map(c => `<label class="rl"><input type="checkbox" value="${esc(c.id)}" ${(x.fitsIds || x.fits || []).includes(c.id) ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('') : ''}
      ${auto.length ? `<div class="small" style="margin-top:4px">${auto.map(f => `<span class="badge fits">${esc(f.name)}</span>`).join(' ')} <span class="faint">same part number on that car</span></div>` : ''}
      ${!others.length && !auto.length ? '<div class="small faint">No other cars in your garage.</div>' : ''}`;
    $$('input[type=checkbox]', pf).forEach(cb => cb.onchange = () => patchPart(x, { fits: $$('input[type=checkbox]:checked', pf).map(c => c.value) }));
    if (edit) {
      const pt = panel(sc, 'tb-fit', 'Fitted');
      pt.innerHTML = `<div class="row" style="gap:6px"><button class="btn sm primary" id="tbi-fit">It's on the car now</button><span class="small faint">Moves it to Fitted lately.</span></div>`;
      $('#tbi-fit', pt).onclick = () => fitPart(x);
    }
  } else {
    const pjs = usedIn(x.id);
    const pp = panel(sc, 'tb-pj', 'Used in projects', pjs.length || '');
    pp.innerHTML = pjs.length ? pjs.map(p => `<div class="li li-col" style="padding:2px 0" data-pj="${esc(p.id)}"><span>${esc(p.title)}</span><span class="sub">${esc(car.name)}</span></div>`).join('')
      : `<div class="small faint">${ws ? `Not on a ${esc(car.name)} project. Add it from a project's Tools section.` : 'Open a car to see its projects.'}</div>`;
    $$('[data-pj]', pp).forEach(r => r.onclick = () => openProject(r.dataset.pj));
  }

  if (mine || (part && ws && x.car === car.id && canEdit())) {
    const pdel = panel(sc, 'tb-del', 'Delete');
    pdel.closest('details').open = false;
    pdel.innerHTML = `<button class="btn sm" id="tbi-del">${part ? 'Delete from the shopping list' : 'Remove from your toolbox'}</button>`;
    $('#tbi-del', pdel).onclick = () => {
      if (part) { ws.deleteShop(x.id); trashed(x.id, `“${x.name}”`); return; }
      if (confirm(`Remove “${x.name}” from your toolbox?${(x.coowners || []).length ? ' It goes from the co-owners\' toolboxes too.' : ''}`)) toolbox.remove(x.id);
    };
  }
}

// ---------------------------------------------------------------- add a tool / a spare part
function placeFields(L) {
  return `<label>Location<select class="field" name="loc">${toolbox.locs.map(l => `<option value="${esc(l.id)}" ${l.id === (L || toolbox.home)?.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
    <label>Bin<select class="field" name="bin"></select></label>`;
}
function bindPlace(f) {
  const fill = () => { const l = toolbox.loc(f.loc.value); f.bin.innerHTML = `<option value="">Not in a bin yet</option>${(l?.bins || []).map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}`; };
  f.loc.onchange = fill;
  fill();
}
function addTool(L) {
  openModal('Add a tool', `<form class="hform" id="tbadd" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">Tool<input class="field" name="name" required placeholder="e.g. 3/8 in. torque wrench"></label>
      <label>Brand<input class="field" name="brand"></label><label>Paid<input class="field" name="price" placeholder="optional"></label>
      <label class="hfull">Link<input class="field" name="url" placeholder="Paste a product link: fills in the rest"></label>
      <label>Got it<input class="field" name="acquired" type="date"></label><span></span>
      ${placeFields(L)}
    </div><div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn primary">Add tool</button></div></form>`, true);
  const f = $('#tbadd');
  bindPlace(f);
  f.acquired.value = today();
  let extra = {};
  f.url.onchange = async () => {
    const url = f.url.value.trim();
    if (!isLink(url) || !car) return;
    const r = await lookupLink(url);
    if (r.error || r.blocked || r.note) { if (r.note || r.blocked) toast(r.note || 'That store blocks lookups: fill it in by hand'); return; }
    const lf = linkFields(r, r.choices?.length === 1 ? r.choices[0] : null);
    if (!f.name.value) f.name.value = lf.name || '';
    if (!f.price.value) f.price.value = lf.price || '';
    extra = { pn: lf.pn, img: lf.img, source: lf.source, notes: lf.notes };
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const url = f.url.value.trim();
    const x = toolbox.add({ name: f.name.value.trim(), brand: f.brand.value.trim(), price: f.price.value.trim(), acquired: f.acquired.value,
      url: url ? cleanUrl(url) : '', source: url ? sourceOf(url) : '', loc: f.loc.value, bin: f.bin.value, ...extra });
    closeModal();
    toast(`“${x.name}” is in ${placeName(x.loc, x.bin)}`);
    openToolbox({ key: `t::${x.id}` });
  };
  f.name.focus();
}
function addSpare(L) {
  openModal(`Add a spare part · ${car.name}`, `<form class="hform" id="tbaddp" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">Part<input class="field" name="name" required placeholder="e.g. AC Delco PF47 oil filter"></label>
      <label>Part number<input class="field" name="pn" placeholder="optional"></label><label>Qty<input class="field" name="qty" type="number" min="1" value="1"></label>
      <label>For (car part)<span id="tbp-part"></span></label><label>Price paid<input class="field" name="price" placeholder="optional"></label>
      ${placeFields(L)}
      <label class="hfull">Notes<input class="field" name="notes" placeholder="optional"></label>
    </div><div class="row" style="margin-top:10px"><span class="small faint">It goes on the ${esc(car.name)} shopping list as bought.</span><span class="spacer"></span><button class="btn primary">Add spare part</button></div></form>`, true);
  const f = $('#tbaddp');
  bindPlace(f);
  const picker = partPicker({ placeholder: '— none — type to search' });
  $('#tbp-part').replaceWith(picker);
  f.onsubmit = (e) => {
    e.preventDefault();
    const s = ws.addShop({ name: f.name.value.trim(), pn: f.pn.value.trim(), qty: +f.qty.value || 1, part: picker.value || null, price: f.price.value.trim(),
      notes: f.notes.value.trim(), status: 'have', kind: 'part', shelf: true, place: f.loc.value, bin: f.bin.value });
    closeModal();
    toast(`“${s.name}” is in ${placeName(s.place, s.bin)}`);
    openToolbox({ key: `p:${car.id}:${s.id}` });
  };
  f.name.focus();
}

// ---------------------------------------------------------------- locations: new / settings / a new bin
function newBin(L) {
  openModal(`New bin in ${L.name}`, `<form id="tbnb" autocomplete="off"><div class="small" style="margin-bottom:6px">A bin is a spot in the location: a drawer, a shelf, the rolling toolbox, the parts tote.</div>
    <div class="lp-row"><input class="field" name="name" required maxlength="60" placeholder="e.g. Top drawer"><button class="btn primary">Add bin</button></div></form>`, true);
  const f = $('#tbnb');
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await toolbox.locSave(L.id, { bins: [...L.bins, { name: f.name.value.trim() }] }); closeModal(); } catch (err) { toast(err.message); }
  };
  f.name.focus();
}

/** a location's settings (L) or a new one (L = null; `made(l)` gets the new location) */
async function locSettings(L, made) {
  const us = await users();
  if (!L) {
    openModal('New location', `<form id="tbnl" autocomplete="off"><div class="small" style="margin-bottom:8px">A location is a place where tools and spare parts are kept: a friend's shop, a storage unit, the crew's trailer.
        Everyone you add sees and can use everything kept there.${toolbox.locLimit != null ? ` You can make up to ${toolbox.locLimit} (${toolbox.locMade} so far; your own garage doesn't count).` : ''}</div>
      <div class="form-grid"><label>Name</label><input class="field" name="name" required maxlength="60" placeholder="e.g. Saturday crew shop">
        <label>Kind</label><select class="field" name="kind">${KINDS.filter(k => k[0] !== 'home').map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
        <label>Owner</label><label class="row small" style="gap:6px;text-align:left"><input type="checkbox" name="owned" checked>It's mine (untick for a place nobody owns, like a shared storage unit)</label>
        <label>People</label><div class="mlist">${us.filter(u => u !== me.user).map(u => `<label class="mi row" style="gap:8px"><input type="checkbox" value="${esc(u)}"><span>${esc(u)}</span></label>`).join('') || '<span class="small faint">No other accounts yet.</span>'}</div>
      </div><div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn primary">Make location</button></div></form>`, true);
    const f = $('#tbnl');
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const l = await toolbox.locSave(null, { name: f.name.value.trim(), kind: f.kind.value, owned: f.owned.checked, members: $$('.mlist input:checked', f).map(c => c.value) });
        closeModal();
        toast(`Made “${l.name}”`);
        made?.(l);
      } catch (err) { toast(err.message); }
    };
    f.name.focus();
    return;
  }
  const id = L.id;
  openModal(`Location · ${L.name}`, '<div id="tbls"></div>', true);
  const run = async (body) => { try { await toolbox.locSave(id, body); } catch (e) { toast(e.message); } draw(); };
  const draw = () => {
    const box = $('#tbls');
    const l = toolbox.loc(id);
    if (!box) return;
    if (!l) { closeModal(); return; }
    const own = l.home === me.user, ownerCan = !l.owner || l.owner === me.user || me.admin;
    box.innerHTML = `<div class="form-grid">
        <label>Name</label><input class="field" id="ls-name" maxlength="60" value="${esc(l.name)}">
        ${l.home ? '' : `<label>Kind</label><select class="field" id="ls-kind" style="width:auto">${KINDS.filter(k => k[0] !== 'home').map(([k, n]) => `<option value="${k}" ${l.kind === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <label>Owner</label><select class="field" id="ls-owner" style="width:auto" ${ownerCan ? '' : 'disabled'}><option value="">– nobody –</option>${l.members.map(u => `<option value="${esc(u)}" ${l.owner === u ? 'selected' : ''}>${esc(youOr(u))}</option>`).join('')}</select>`}
        <label>People</label><div>${l.members.map(u => `<span class="owner-tag">${esc(youOr(u))}${l.canRemove && u !== l.home ? ` <a href="#" data-rm="${esc(u)}" title="Take ${esc(u)} out">✕</a>` : ''}</span>`).join(' ')}
          <select class="field" id="ls-add" style="width:auto;margin-left:4px"><option value="">+ add someone…</option>${us.filter(u => !l.members.includes(u)).map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join('')}</select>
          <div class="small faint" style="margin-top:4px">${l.owner && !l.canRemove ? `Anyone in it can add people; only ${esc(l.owner)} or an admin can take people out.` : 'Everyone in it sees and can use what\'s kept there.'}</div></div>
        <label>Bins</label><div id="ls-bins">${l.bins.map((b, i) => `<div class="lp-row ls-bin" data-i="${i}"><input class="field" value="${esc(b.name)}" maxlength="60">
            <button class="hbtn" data-mv="-1" title="Up" ${i ? '' : 'disabled'}>↑</button><button class="hbtn" data-mv="1" title="Down" ${i < l.bins.length - 1 ? '' : 'disabled'}>↓</button><button class="hbtn" data-del title="Delete the bin (what's in it stays in the location)">✕</button></div>`).join('')}
          <form class="lp-row" id="ls-newbin" autocomplete="off"><input class="field" name="name" maxlength="60" placeholder="New bin…"><button class="btn sm">Add</button></form></div>
      </div>
      <div class="row" style="margin-top:12px;gap:6px">${own ? '<span class="small faint">Your own garage: it stays yours.</span>' : '<button class="btn sm" id="ls-leave">Leave it</button>'}<span class="spacer"></span>${l.canDelete ? '<button class="btn sm" id="ls-del">Delete location</button>' : ''}</div>`;
    $('#ls-name', box).onchange = (e) => run({ name: e.target.value.trim() });
    $('#ls-kind', box)?.addEventListener('change', (e) => run({ kind: e.target.value }));
    $('#ls-owner', box)?.addEventListener('change', (e) => run({ owner: e.target.value || null }));
    $('#ls-add', box).onchange = (e) => { if (e.target.value) run({ members: [...l.members, e.target.value] }); };
    $$('[data-rm]', box).forEach(a => a.onclick = (e) => { e.preventDefault(); if (confirm(`Take ${a.dataset.rm} out of ${l.name}? They stop seeing what's kept there.`)) run({ members: l.members.filter(u => u !== a.dataset.rm) }); });
    $$('.ls-bin', box).forEach(r => {
      const i = +r.dataset.i, bins = l.bins.map(b => ({ ...b }));
      $('input', r).onchange = (e) => { bins[i].name = e.target.value.trim() || bins[i].name; run({ bins }); };
      $$('[data-mv]', r).forEach(b => b.onclick = () => { const j = i + +b.dataset.mv; [bins[i], bins[j]] = [bins[j], bins[i]]; run({ bins }); });
      $('[data-del]', r).onclick = () => { if (confirm(`Delete the bin “${bins[i].name}”? What's in it stays in ${l.name}, under Not in a bin yet.`)) run({ bins: bins.filter((_, k) => k !== i) }); };
    });
    $('#ls-newbin', box).onsubmit = (e) => { e.preventDefault(); const n = e.target.name.value.trim(); if (n) run({ bins: [...l.bins, { name: n }] }); };
    $('#ls-leave', box)?.addEventListener('click', () => { if (confirm(`Leave ${l.name}? You stop seeing what's kept there${l.members.length === 1 ? ', and since nobody else is in it, it\'s deleted' : ''}.`)) run({ leave: true }); });
    $('#ls-del', box)?.addEventListener('click', async () => {
      if (!confirm(`Delete ${l.name}? Nothing in it is deleted: tools go back to their owners' own garages, and spare parts stay on their shopping lists.`)) return;
      try { await toolbox.locDelete(id); closeModal(); } catch (e) { toast(e.message); }
    });
  };
  draw();
}
