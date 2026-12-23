// shopping: the shopping list page, the part picker every part list uses, pasted links and the clipper (split out of main.js, owner request 38)
import { openStoreRun } from './storerun.js';
import { $, $$, api, buyerSel, canEdit, car, carParts, carPeople, carQuery, chip, esc, extLink, fmtMoney, garage, h, I, ic, me, money, openModal, openTab, pname, renderDoc, selectPart, spentSplit, state, store, toast, toolbox, ws, youOr } from '../main.js';
import { shelfNote, shelfWarn } from './shelf.js';
import { LAYER_BY_ID, LAYERS, rankParts } from '../parts.js';
import { Toolbox } from '../toolbox.js';
import { amazonUrl, cleanUrl, harborFreightUrl, sourceOf, summitUrl } from '../workspace.js';
import { openFinder } from './finder.js';
import { showPhoneHelp } from './fun.js';
import { openProject, stName } from './projects.js';
import { openToolbox, placeName } from './toolbox.js';
import { trashed } from './trash.js';
import { openHistory } from './history.js';
import { onTheWay, renderOrders, setOpen } from './orders.js';
import { coresOwed, coresSum, renderCores } from './cores.js';
import { dupPairs, openDups } from './match.js';
import { bindCover, careNote, openCare, warrantyOf, warrantyWarn } from './warranty.js';
import { openReceipt } from './receipts.js';
import { fileUrl } from './history.js';

// ================================================================ shopping
function clipperCode() {
  const origin = location.origin;
  const js = `(()=>{const q=s=>document.querySelector(s),m=n=>(q('meta[property="'+n+'"]')||q('meta[name="'+n+'"]')||{}).content;let d={};try{for(const s of document.querySelectorAll('script[type="application/ld+json"]')){const j=JSON.parse(s.textContent);for(const o of [].concat(j['@graph']||j)){if(o&&/Product/i.test([].concat(o['@type']).join())){d.name=o.name;const f=[].concat(o.offers||[])[0]||{};d.price=f.price||f.lowPrice||'';const im=[].concat(o.image||[])[0];d.img=im&&(im.url||im);d.pn=o.sku||o.mpn||''}}}}catch(e){}const t=q('#productTitle');d.name=(t&&t.innerText.trim())||d.name||m('og:title')||document.title;const p=q('#corePrice_feature_div .a-offscreen,.a-price .a-offscreen,#priceblock_ourprice,[data-testid=price]');d.price=(p&&p.innerText.trim())||d.price||m('product:price:amount')||'';if(d.price&&/^[0-9.]+$/.test(d.price))d.price='$'+d.price;const li=q('#landingImage');d.img=(li&&li.src)||d.img||m('og:image')||'';d.url=location.href;window.open('${origin}/clip.html#'+encodeURIComponent(JSON.stringify(d)),'garageclip','width=460,height=660')})()`;
  return 'javascript:' + encodeURIComponent(js);
}
export function clipperBlock() {
  return `<div><a class="bookmarklet" href="${clipperCode()}">＋ Send to Peeg</a></div>
    <ol class="small" style="margin:8px 0 0;padding-left:18px;line-height:1.6">
      <li>Drag the yellow button to your browser's bookmarks bar (Ctrl+Shift+B shows the bar).</li>
      <li>On any Amazon, Harbor Freight, AutoZone… product page, click the bookmark.</li>
      <li>Pick the car and part in the little window; the item lands on that car's shopping list with its name, price, picture and link.</li></ol>`;
}
/** Order more (owner request 51): the same thing again as a new item to buy, with its own status; who has the first one, where it's
 *  kept and when it was bought stay with the first one. `more` = the item it was copied from. */
export function orderMore(s) {
  const keep = ['name', 'kind', 'part', 'url', 'source', 'pn', 'price', 'qty', 'img', 'notes', 'project'];
  const n = ws.addShop({ ...Object.fromEntries(keep.filter(k => s[k] != null && s[k] !== '').map(k => [k, s[k]])), status: 'need', more: s.id });
  toast(`Added “${s.name || 'it'}” to buy again`);
  return n;
}

/** opts.view: 'list' | 'orders' (RockAuto orders, request 52); without it the tab keeps the view it had */
export function openShopping(opts = {}) {
  const was = state.tabs.find(x => x.id === 'shopping');
  if (was && opts.view && (was.view || 'list') !== opts.view) was.view = opts.view;
  // flash = show that row (whatever is filtered now), order = open that order's card
  const show = { ...(opts.flash ? { flash: opts.flash, filter: 'all', pjs: [], q: '' } : {}), ...(opts.order ? { ordFocus: opts.order, ordF: 'all', ordQ: '' } : {}) };
  if (opts.order) setOpen(opts.order, true);
  if (was) Object.assign(was, show);
  openTab({ id: 'shopping', type: 'shopping', title: 'Shopping list', ...(opts.view ? { view: opts.view } : {}), ...(was ? {} : show) });
  if (opts.prefill) setTimeout(() => {
    const t = state.tabs.find(x => x.id === 'shopping');
    if (t) { t.draftPart = opts.prefill.part || ''; if (state.active === 'shopping') renderDoc(t); }
    const f = $('#shopadd');
    if (!f) return;
    $('.shop-list')?.classList.add('show-add');
    f.name.value = opts.prefill.name || '';
    f.name.focus();
  }, 30);
}

// ---------------------------------------------------------------- part picker: type to search, grouped by layer
const partHay = (p) => (pname(p.id) + ' ' + p.terms.join(' ') + ' ' + p.kw.join(' ') + ' ' + (p.ra || '') + ' ' + (LAYER_BY_ID[p.layer]?.name || '')).toLowerCase();
/** `adder: true` = an "+ part" field for lists: it empties again after each pick and hides `exclude` (the parts already listed). */
export function partPicker({ value = '', suggest = [], placeholder = 'For part… type to search', onChange, adder = false, exclude = [] } = {}) {
  const el = h(`<div class="ppick${adder ? ' adder' : ''}"><input class="ppick-in" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"><button type="button" class="ppick-x" title="No part" tabindex="-1">✕</button></div>`);
  const inp = $('input', el), dd = h('<div class="ppick-dd"></div>');
  let cur = value || '', sug = suggest, items = [], kb = 0, typed = false;
  const label = () => { inp.value = cur ? pname(cur) : ''; inp.title = inp.value; el.classList.toggle('set', !!cur); typed = false; };
  const isOpen = () => dd.isConnected;
  const onScroll = (e) => { if (!dd.contains(e.target)) place(); };
  const close = () => { dd.remove(); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  const set = (id, fire = true) => {
    if (adder) { cur = ''; label(); close(); if (fire && id) onChange?.(id); return; }
    const changed = (id || '') !== cur; cur = id || ''; label(); close(); if (fire && changed) onChange?.(cur);
  };
  const place = () => {
    const r = inp.getBoundingClientRect(), w = Math.max(r.width, 280), below = innerHeight - r.bottom - 8;
    dd.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 6)) + 'px';
    dd.style.width = w + 'px';
    const up = below < 240 && r.top > below;
    dd.style.top = up ? '' : r.bottom + 2 + 'px';
    dd.style.bottom = up ? innerHeight - r.top + 2 + 'px' : '';
    dd.style.maxHeight = Math.min(380, up ? r.top - 8 : below) + 'px';
  };
  const mark = () => {
    $$('.ppick-it', dd).forEach(r => r.classList.toggle('kb', +r.dataset.i === kb));
    $('.ppick-it.kb', dd)?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    const words = typed ? inp.value.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const hit = (p) => words.every(w => partHay(p).includes(w));
    const parts = carParts().filter(p => !exclude.includes(p.id));
    items = [];
    dd.innerHTML = '';
    const add = (id, html) => {
      const row = h(`<div class="ppick-it ${id === cur ? 'cur' : ''}" data-i="${items.length}">${html}</div>`);
      items.push(id);
      row.onmousedown = (e) => { e.preventDefault(); set(id); };
      dd.append(row);
    };
    const addPart = (p) => add(p.id, `<span class="sw" style="background:${LAYER_BY_ID[p.layer]?.color || '#888'}"></span>${esc(pname(p.id))}`);
    if (!words.length && !adder) add('', '<span class="faint">— no part —</span>');
    const sg = sug.map(id => parts.find(p => p.id === id)).filter(p => p && hit(p));
    if (sg.length) { dd.append(h('<div class="ppick-g">Suggested</div>')); sg.forEach(addPart); }
    for (const L of LAYERS) {
      const ps = parts.filter(p => p.layer === L.id && hit(p));
      if (!ps.length) continue;
      dd.append(h(`<div class="ppick-g">${esc(L.name)}</div>`));
      ps.forEach(addPart);
    }
    if (!items.length) dd.append(h('<div class="ppick-g">No part matches</div>'));
    kb = words.length ? 0 : Math.max(0, items.indexOf(cur));
    mark();
  };
  const open = () => {
    if (!isOpen()) { document.body.append(dd); window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onScroll); }
    place();
    draw();
  };
  inp.onfocus = () => { inp.select(); open(); };
  inp.onmousedown = () => { if (document.activeElement === inp && !isOpen()) open(); };
  inp.oninput = () => { typed = true; open(); };
  inp.onblur = () => setTimeout(() => { if (document.activeElement !== inp) { close(); label(); } }, 100);
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) return open();
      if (items.length) { kb = (kb + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; mark(); }
    } else if (e.key === 'Enter' && isOpen() && items.length) { e.preventDefault(); set(items[kb]); }
    else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); label(); }
  };
  $('.ppick-x', el).onclick = () => set('');
  label();
  Object.defineProperty(el, 'value', { get: () => cur, set: (id) => set(id, false) });
  el.setSuggest = (ids) => { sug = ids || []; if (isOpen()) draw(); };
  return el;
}

// which of this car's parts a store listing is for, best first (rankParts in parts.js)
export const suggestParts = (q, limit = 3) => rankParts(carParts(), q, pname, limit);

// read a pasted product link on the server (RockAuto, PartsGeek, other stores' product metadata)
export const lookupLink = (url) => fetch(`/api/link?car=${encodeURIComponent(car.id)}&url=${encodeURIComponent(url)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
export const isLink = (v) => /^https?:\/\/\S+$/i.test(String(v).trim());
// one listing (a whole product page, or one row picked from a catalog page) → shopping fields
export function linkFields(r, it) {
  const d = it || r;
  const typeName = r.type?.name || '';
  const mp = [d.mfr, d.pn].filter(Boolean).join(' ');
  return {
    name: it ? `${typeName || r.name || 'Part'} – ${mp}`.trim() : (r.name || mp),
    price: d.price || '', pn: d.pn || '', img: d.img || '', source: r.source || sourceOf(r.url) || '',
    notes: [it ? it.desc : '', d.notes].filter(Boolean).join(' · ').slice(0, 300),
    url: (it && it.info) || r.url, kind: r.kind || 'part',
    parts: suggestParts({ type: typeName, text: [r.type?.cat, d.desc, d.notes, d.name, it ? '' : r.name].join(' ') }),
  };
}
async function fillShopFromLink(s, url) {
  const r = await lookupLink(url);
  if (r.error || r.blocked || r.note) { toast(r.error ? 'Link: ' + r.error : r.note); return; }
  const f = linkFields(r, r.choices?.length === 1 ? r.choices[0] : null);
  const patch = {};
  if (!s.price && f.price) patch.price = f.price;
  for (const k of ['pn', 'img', 'notes']) if (!s[k] && f[k]) patch[k] = f[k];
  if (f.source) patch.source = f.source;
  if (!s.part && f.parts[0]) patch.part = f.parts[0];
  if (Object.keys(patch).length) { ws.updateShop(s.id, patch); toast('Filled in from the link'); }
}

/** a shopping row for a tool: "in your toolbox" once bought, or a warning that you already own one before buying */
function toolNote(s, pad) {
  if (s.kind !== 'tool') return '';
  const mine = car && toolbox.fromShop(car.id, s.id);
  if (mine) return `<div class="small tb-note" style="padding-left:${pad}px">${ic('toolbox')}In your toolbox</div>`;
  const co = car && toolbox.tool(Toolbox.shopId(car.id, s.id));   // bought by someone else, co-owned with you
  if (co?.co) return `<div class="small tb-note" style="padding-left:${pad}px">${ic('toolbox')}In your toolbox (co-owned with ${esc(co.owner)})</div>`;
  const o = s.status === 'need' && toolbox.owned(s.name);
  return !o ? '' : o.co ? `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}You co-own “${esc(o.name)}” with ${esc(o.owner)}</div>`
    : o.owner ? `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}${esc(o.owner)} shares “${esc(o.name)}” with you</div>`
    : `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('toolbox')}You already have “${esc(o.name)}” in your toolbox</div>`;
}
/** where a shopping item is kept: its toolbox entry's location once it's a bought tool (it can be moved there), else the item's `place` */
const shopPlace = (s) => {
  const x = s.kind === 'tool' && toolbox.tool(Toolbox.shopId(car.id, s.id));
  return x ? { loc: x.owner ? x.at || x.loc : toolbox.locOf(x), bin: x.bin || '' } : { loc: s.place || '', bin: s.bin || '' };
};
/** a shopping row's "owned together" line: who owns it with the buyer and where it's kept */
/** a service-history job this item went into: its money is counted there once, not twice (request 52 follow-up) */
function jobNote(s, pad) {
  const e = ws.history.find(x => (x.shop || []).includes(s.id));
  return e ? `<div class="small" style="padding-left:${pad}px"><a href="#" data-openh="${esc(e.id)}" title="Counted once with this job in the totals">${ic('history')}Used in: ${esc(e.title || 'a job')}</a></div>` : '';
}
function ownNote(s, pad) {
  const buyer = s.buyer || car.owner, o = (s.owners || []).filter(u => u !== buyer), p = shopPlace(s), w = s.status !== 'need' || s.place ? placeName(p.loc, p.bin) : '';
  if (!o.length && !w) return '';
  return `<div class="small tb-note" style="padding-left:${pad}px">${ic('people')}${o.length ? `Owned together: ${[buyer, ...o].map(youOr).map(esc).join(', ')}` : ''}${w ? `${o.length ? ' · ' : ''}<a href="#" data-where="${esc(s.id)}">in ${esc(w)}</a>` : ''}${o.length && s.status === 'need' && s.kind === 'tool' ? ' <span class="faint">(in their toolboxes once it\'s bought)</span>' : ''}</div>`;
}
/** who owns a shopping item together with its buyer, and which location it's kept in (owner request 40: locations, not "kept at") */
async function shareShopItem(s, done) {
  const users = (await api('/api/users').catch(() => [])).map(u => u.user);
  const buyer = s.buyer || car.owner;
  const owners = new Set((s.owners || []).filter(u => u !== buyer && users.includes(u)));
  const p = shopPlace(s);
  openModal(`Owned together · ${s.name}`, `<div class="small" style="margin-bottom:6px">Tick who owns this together with <b>${esc(buyer === me.user ? 'you' : buyer)}</b> (${s.status === 'need' ? 'who buys it' : 'who bought it'}).
    ${s.kind === 'tool' ? 'Once it\'s <b>Ordered</b> or <b>Have it</b> it\'s in each of your toolboxes, even if the car isn\'t shared with them.' : 'Co-owners can move it and see it wherever it\'s kept.'}</div>
    <div class="mlist" id="ssh"></div>
    <div class="row" style="margin-top:8px;gap:8px"><span>Kept in</span><select class="field" id="ssk" style="width:auto"><option value="">–</option>${toolbox.locs.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select>
      <span class="small faint">Everyone in that location sees it.</span></div>`, true);
  const save = (f) => { ws.updateShop(s.id, f); done(); };
  const sel = $('#ssk');
  sel.value = toolbox.loc(p.loc) ? p.loc : '';
  sel.onchange = () => {
    const x = s.kind === 'tool' && toolbox.tool(Toolbox.shopId(car.id, s.id));
    if (x) toolbox.placeTool(x, { loc: sel.value, bin: '' });   // a bought tool lives in the toolbox: move it there
    save({ place: sel.value, bin: '', ...(s.kind === 'tool' ? {} : sel.value ? { shelf: true, loc: '' } : {}) });
  };
  const draw = () => {
    const box = $('#ssh');
    const others = users.filter(u => u !== buyer);
    box.innerHTML = others.length ? '' : '<div class="empty">No other accounts yet. An admin can add them under Accounts.</div>';
    for (const u of others) {
      const r = h(`<label class="mi row" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" ${owners.has(u) ? 'checked' : ''}><span style="flex:1">${esc(youOr(u))}</span></label>`);
      $('input', r).onchange = (e) => { if (e.target.checked) owners.add(u); else owners.delete(u); save({ owners: [...owners] }); draw(); };
      box.append(r);
    }
  };
  draw();
}
/** the shopping tab's views: the list, RockAuto orders (request 52) and core charges (request 55) */
const shopViews = (t) => {
  const way = ws.orders.filter(onTheWay).length;
  return `<div class="grp shop-views">${[['list', I.shopping, 'List', ws.shopping.filter(s => s.status === 'need').length + ' to buy'],
    ['orders', I.box, 'RockAuto orders', way ? way + ' on the way' : ws.orders.length || ''],
    ['cores', I.repeat, 'Cores', coresOwed().length ? fmtMoney(coresSum()) + ' owed' : '']].map(([k, icon, n, c]) =>
    `<button type="button" data-view="${k}" class="${(t.view || 'list') === k ? 'on' : ''}">${icon}${n}${c !== '' ? ` <span class="sv-n">${esc(c)}</span>` : ''}</button>`).join('')}</div>`;
};
export function renderShopping(el, t) {
  if (t.view === 'orders' || t.view === 'cores') {
    (t.view === 'orders' ? renderOrders : renderCores)(el, t, `<h1>Shopping list<span class="h-car"> · ${esc(car.name)}</span></h1>${shopViews(t)}`, () => renderShopping(el, t));
    $$('.shop-views [data-view]', el).forEach(b => b.onclick = () => { t.view = b.dataset.view; renderShopping(el, t); });
    return;
  }
  const filter = t.filter || 'all';
  // project filter: t.pjs = project ids (and 'none' = not on a project) to show; empty = every item. The totals and the
  // "to buy" copy follow it, so picking one project shows what that project still needs and what it has cost.
  const pjOf = (s) => (s.project && ws.project(s.project) ? s.project : 'none');
  const pjCount = {};
  for (const x of ws.shopping) pjCount[pjOf(x)] = (pjCount[pjOf(x)] || 0) + 1;
  t.pjs = (t.pjs || []).filter(id => pjCount[id]);   // forget projects that no longer have items
  const pjOn = new Set(t.pjs);
  const base = pjOn.size ? ws.shopping.filter(x => pjOn.has(pjOf(x))) : ws.shopping;
  const items = base.filter(s => filter === 'all' || s.status === filter || s.kind === filter);
  const need = base.filter(s => s.status === 'need');
  const sum = (a) => a.reduce((x, s) => x + money(s.price) * (s.qty || 1), 0);
  const bought = base.filter(s => s.status !== 'need');
  const shared = carPeople().length > 0;
  const pjChips = ws.projects.filter(p => pjCount[p.id]).sort((a, b) => a.title.localeCompare(b.title));
  const dups = canEdit() ? dupPairs().length : 0;
  const pjNames = [...pjOn].map(id => (id === 'none' ? 'not on a project' : ws.project(id)?.title || '')).filter(Boolean);
  el.innerHTML = `<div class="shop shop-list${t.show ? ' show-' + t.show : ''}">
    <h1>Shopping list<span class="h-car"> · ${esc(car.name)}</span>${pjNames.length ? `<span class="shop-pjh"> · ${pjNames.map(esc).join(', ')}</span>` : ''}</h1>
    ${shopViews(t)}
    <div class="shop-summary">
      <div class="stat"><b>${need.length}</b><span>to buy</span></div>
      <div class="stat"><b>${fmtMoney(sum(need))}</b><span>est. to buy</span></div>
      <div class="stat"><b>${base.filter(s => s.status === 'ordered').length}</b><span>ordered</span></div>
      <div class="stat total"><b>${fmtMoney(sum(bought))}</b><span>spent / ordered</span>${spentSplit(bought.map(s => [s.buyer, money(s.price) * (s.qty || 1)]))}</div>
    </div>
    <div class="shop-ph"><button class="btn${t.show === 'add' ? ' primary' : ''}" data-show="add">${I.plus}Add an item</button><button class="btn${t.show === 'find' ? ' primary' : ''}" data-show="find">${I.search}Find parts</button><button class="btn" data-a="run">${I.shopping}Store run</button></div>
    <div class="shop-tools">
      <div><h4>Find parts & tools</h4>
        <div class="row"><input class="field" id="fq" placeholder="e.g. brake caliper, torque wrench, or paste a product link" style="flex:1"></div>
        <div class="btnrow" style="margin-top:5px"><button class="btn primary" id="f-ra">Compare prices</button><button class="btn" id="f-az">Amazon ↗</button><button class="btn" id="f-hf">Harbor Freight ↗</button><button class="btn" id="f-sm">Summit ↗</button></div>
        <div class="small" style="margin-top:5px">Compare puts RockAuto and PartsGeek listings for this car side by side. Paste a RockAuto or PartsGeek link (or most store links) to fill in the item below. Amazon, Harbor Freight and Summit open in a new tab; clip items back with the bookmark on the right.</div></div>
      <div class="desk-only"><h4>Clip from any store</h4>${clipperBlock()}</div>
      <div class="phone-only"><h4>Add from your phone's browser</h4><div class="small">Share a product page to Peeg from the Share menu. <a href="#" id="sh-phone">How to set it up</a></div></div>
    </div>
    <form class="shop-add" id="shopadd" autocomplete="off">
      <input name="name" placeholder="Item (e.g. front brake pads)" required>
      <select name="kind"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply / fluid</option></select>
      <input name="url" placeholder="Paste a link: fills in the rest">
      <input name="price" placeholder="Price">
      <input name="qty" type="number" min="1" value="1">
      <span id="sa-part"></span>
      <button class="btn primary">Add</button>
      <div class="shop-look hidden" id="sa-look"></div>
    </form>
    <div class="filters"><input class="field shop-q" id="shopq" type="search" placeholder="Find on this list…" value="${esc(t.q || '')}"><span class="small faint" id="shopqn"></span><div class="f-chips">${['all', 'need', 'ordered', 'have', 'part', 'tool', 'supply'].map(f => `<button class="btn sm ${filter === f ? 'primary' : ''}" data-f="${f}">${{ all: 'All', need: 'To buy', ordered: 'Ordered', have: 'Have', part: 'Parts', tool: 'Tools', supply: 'Supplies' }[f]}</button>`).join('')}</div>
      <span class="spacer"></span><button class="btn sm desk-only${t.show === 'find' ? ' primary' : ''}" data-show="find" title="Compare RockAuto and PartsGeek, search Amazon / Harbor Freight / Summit, and the clipper bookmark">${I.search} Find in stores</button><button class="btn sm desk-only" data-a="run" title="Everything to buy across your cars, by store, with big checkboxes: made for a phone">${I.shopping} Store run</button>${canEdit() ? `<button class="btn sm" id="screceipt" title="A photo, PDF or the text of a store receipt → Have it items with prices">${I.receipt} Scan a receipt</button>` : ''}${dups ? `<button class="btn sm" id="dups" title="Things that look like they're on the list twice">${I.copy} Merge duplicates <span class="badge">${dups}</span></button>` : ''}<button class="btn sm" id="copylist">Copy “to buy” list</button></div>
    ${pjChips.length ? `<div class="filters shop-pjf"><span class="small" title="Show only the items for these projects (pick one or more)">Projects:</span>
      <button class="btn sm ${pjOn.size ? '' : 'primary'}" data-pjf="">All</button>
      ${pjChips.map(p => `<button class="btn sm ${pjOn.has(p.id) ? 'primary' : ''}" data-pjf="${esc(p.id)}" title="${esc(stName(p.status))} · click to show / hide its items">${I.projects} ${esc(p.title)} <span class="faint">${pjCount[p.id]}</span></button>`).join('')}
      ${pjCount.none ? `<button class="btn sm ${pjOn.has('none') ? 'primary' : ''}" data-pjf="none">No project <span class="faint">${pjCount.none}</span></button>` : ''}
      ${pjOn.size === 1 && !pjOn.has('none') ? `<span class="small faint">Items you add now go on ${esc(ws.project(t.pjs[0]).title)}.</span>` : ''}</div>` : ''}
    <div class="tbl-wrap"><table class="stable shop-table"><thead><tr><th>Item</th><th>Type</th><th>For</th><th>Source</th><th>Price</th><th>Qty</th><th>Status${shared ? ' / bought by' : ''}</th><th></th></tr></thead><tbody id="sbody"></tbody></table></div>
    ${items.length ? '' : '<div class="empty">Nothing here yet.</div>'}</div>`;
  $$('.shop-views [data-view]', el).forEach(b => b.onclick = () => { t.view = b.dataset.view; renderShopping(el, t); });
  // phones: the add form and the store search open from a button, so the list itself comes first
  const reveal = (what) => { t.show = what; const box = $('.shop-list', el); if (!box) return; box.classList.remove('show-add', 'show-find'); if (what) box.classList.add('show-' + what); $$('[data-show]', box).forEach(b => b.classList.toggle('primary', b.dataset.show === what)); };
  $$('[data-a=run]', el).forEach(b => (b.onclick = () => openStoreRun()));
  $$('[data-show]', el).forEach(b => b.onclick = () => { reveal(t.show === b.dataset.show ? '' : b.dataset.show); if (t.show) $(t.show === 'add' ? '#shopadd [name=name]' : '#fq', el).focus(); });
  const fq = () => $('#fq', el).value.trim();
  const form = $('#shopadd', el), look = $('#sa-look', el);
  const picker = partPicker({ value: t.draftPart || '', onChange: (id) => { t.draftPart = id; } });
  $('#sa-part', el).replaceWith(picker);
  // details read from a pasted link; `auto` remembers what we filled so a user's own edits are never overwritten
  let extra = null, seq = 0;
  const auto = {};
  const put = (k, v) => { const inp = form[k]; if (v && (!inp.value || inp.value === auto[k])) { inp.value = v; auto[k] = v; } };
  const apply = (f) => {
    put('name', f.name);
    put('price', f.price);
    if (form.kind.value === (auto.kind || 'part')) { form.kind.value = f.kind; auto.kind = f.kind; }
    picker.setSuggest(f.parts);
    if (f.parts[0] && picker.value === (auto.part || '')) { picker.value = f.parts[0]; auto.part = f.parts[0]; t.draftPart = f.parts[0]; }
    extra = { pn: f.pn, img: f.img, notes: f.notes, source: f.source, url: f.url, from: form.url.value.trim() };
    form.url.value = f.url; extra.from = f.url;
    const chips = f.parts.map(id => `<button type="button" class="btn sm ${id === picker.value ? 'primary' : ''}" data-pp="${esc(id)}">${esc(pname(id))}</button>`).join('');
    $('#sa-parts', look) && ($('#sa-parts', look).innerHTML = chips ? `<span class="faint">For part:</span> ${chips}` : '');
    $$('[data-pp]', look).forEach(b => b.onclick = () => { picker.value = b.dataset.pp; t.draftPart = b.dataset.pp; apply(f); });
  };
  const lookup = async (url) => {
    const my = ++seq;
    look.classList.remove('hidden');
    look.innerHTML = '<span class="spinner"></span> <span class="small">Reading the link… (RockAuto may need ~20 s the first time to learn a car\'s part types)</span>';
    const r = await lookupLink(url);
    if (my !== seq || !look.isConnected) return;
    if (r.error || r.blocked || r.note) {
      look.innerHTML = `<span class="small">${esc(r.error ? "Couldn't read that link: " + r.error : r.note)}</span>`;
      extra = { source: sourceOf(url), url, from: url };
      return;
    }
    const n = r.choices?.length || 0;
    const one = !r.choices ? linkFields(r) : n === 1 ? linkFields(r, r.choices[0]) : null;
    look.innerHTML = `${one?.img ? `<img src="${esc(one.img)}" referrerpolicy="no-referrer" alt="">` : ''}
      <div class="shop-look-b">
        ${one ? `<div><span class="src ${esc((one.source || '').split(' ')[0])}">${esc(one.source || 'link')}</span> <b>${esc(one.name)}</b>${one.price ? ` · <b style="color:var(--orange-t)">${esc(one.price)}</b>` : ''}${one.pn ? ` · <span class="mono">#${esc(one.pn)}</span>` : ''}</div>
          ${one.notes ? `<div class="small">${esc(one.notes)}</div>` : ''}`
        : `<div><span class="src ${esc(r.source)}">${esc(r.source)}</span> <b>${esc(r.name || 'Catalog page')}</b> · ${n ? `${n} listings on this page. Pick yours:` : 'no listings found on this page'}</div>
          ${n ? `<select class="field" id="sa-choice" style="max-width:100%"><option value="">Pick a listing…</option>${r.choices.map((it, i) => `<option value="${i}">${esc([it.mfr, it.pn].filter(Boolean).join(' '))}${it.price ? ' – ' + esc(it.price) : ''}${it.desc ? ' – ' + esc(it.desc.slice(0, 70)) : ''}${it.notes ? ' (' + esc(it.notes.slice(0, 50)) + ')' : ''}</option>`).join('')}</select>` : ''}`}
        <div class="row" id="sa-parts" style="gap:4px;margin-top:3px"></div>
      </div>`;
    if (one) apply(one);
    else {
      apply(linkFields(r));
      const sel = $('#sa-choice', look);
      if (sel) sel.onchange = () => { if (sel.value === '') return; const f = linkFields(r, r.choices[+sel.value]); apply(f); };
    }
  };
  form.url.addEventListener('paste', () => setTimeout(() => isLink(form.url.value) && lookup(form.url.value.trim())));
  form.url.addEventListener('change', () => { if (isLink(form.url.value) && form.url.value.trim() !== extra?.from) lookup(form.url.value.trim()); });
  const linkFromFind = () => { reveal('add'); form.url.value = fq(); $('#fq', el).value = ''; lookup(form.url.value); form.name.focus(); };
  $('#fq', el).addEventListener('paste', () => setTimeout(() => isLink(fq()) && linkFromFind()));
  $('#f-ra', el).onclick = () => (isLink(fq()) ? linkFromFind() : openFinder({ q: fq() }));
  $('#f-az', el).onclick = () => window.open(amazonUrl(fq() ? carQuery(fq()) : carQuery('parts')), '_blank', 'noopener');
  $('#f-hf', el).onclick = () => window.open(harborFreightUrl(fq() || 'automotive tools'), '_blank', 'noopener');
  $('#f-sm', el).onclick = () => window.open(summitUrl(carQuery(fq() || 'parts')), '_blank', 'noopener');
  $('#sh-phone', el).onclick = (e) => { e.preventDefault(); showPhoneHelp(); };
  $('#fq', el).onkeydown = (e) => { if (e.key === 'Enter') $('#f-ra', el).click(); };
  $$('.filters [data-f]', el).forEach(b => b.onclick = () => { t.filter = b.dataset.f; renderShopping(el, t); });
  // each project chip toggles (pick one or several); All clears them
  $$('[data-pjf]', el).forEach(b => b.onclick = () => {
    const id = b.dataset.pjf;
    t.pjs = !id ? [] : pjOn.has(id) ? t.pjs.filter(x => x !== id) : [...t.pjs, id];
    renderShopping(el, t);
  });
  if ($('#screceipt', el)) $('#screceipt', el).onclick = openReceipt;
  if ($('#dups', el)) $('#dups', el).onclick = () => openDups(() => renderShopping(el, t));
  $('#copylist', el).onclick = () => {
    const txt = need.map(s => `- ${s.name}${s.pn ? ' [' + s.pn + ']' : ''}${s.qty > 1 ? ' x' + s.qty : ''}${s.price ? ' – ' + s.price : ''}${s.url ? ' ' + s.url : ''}`).join('\n');
    navigator.clipboard.writeText(txt).then(() => toast('Copied'));
  };
  $('#shopadd', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    const url = f.url.value.trim();
    const x = extra && extra.from === url ? { pn: extra.pn || '', img: extra.img || '', notes: extra.notes || '', source: extra.source || '' } : {};
    const pj = pjOn.size === 1 && !pjOn.has('none') ? [...pjOn][0] : null;
    t.q = '';   // or a find would hide what was just added
    const added = ws.addShop({ name: f.name.value.trim(), kind: f.kind.value, url: url ? cleanUrl(url) : '', price: f.price.value.trim(), qty: +f.qty.value || 1, part: picker.value || null, ...(pj ? { project: pj } : {}), ...x });
    if (!warrantyWarn(added)) shelfWarn(added);
    t.draftPart = '';
    renderShopping(el, t);
  };
  const tb = $('#sbody', el);
  for (const s of items) {
    const tr = h(`<tr class="${esc(s.status)}${t.openRows?.includes(s.id) ? ' open' : ''}" data-id="${esc(s.id)}">
      <td class="name"><div>${s.img ? `<img src="${esc(s.img)}" referrerpolicy="no-referrer" alt="">` : ''}<input value="${esc(s.name)}"><button type="button" class="hbtn row-more" title="More about it: type, car part, link, store search…">${I.chev}</button></div>${s.pn ? `<div class="small mono" style="padding-left:${s.img ? 42 : 6}px">#${esc(s.pn)}</div>` : ''}${s.notes ? `<div class="small" style="padding-left:${s.img ? 42 : 6}px">${esc(s.notes)}</div>` : ''}${toolNote(s, s.img ? 42 : 6)}${shelfNote(s, s.img ? 42 : 6)}${ownNote(s, s.img ? 42 : 6)}${jobNote(s, s.img ? 42 : 6)}${careNote(s, s.img ? 42 : 6)}${s.receipt?.id ? `<div class="small" style="padding-left:${s.img ? 42 : 6}px"><a href="${esc(fileUrl(s.receipt.view || s.receipt.id))}" target="_blank" rel="noopener">${ic('receipt')}Receipt${s.store || s.source ? ' · ' + esc(s.store || s.source) : ''}${s.bought ? ' · ' + esc(s.bought) : ''}</a></div>` : ''}${s.more && s.status === 'need' ? `<div class="small faint" style="padding-left:${s.img ? 42 : 6}px">${ic('repeat')}More of one you already have</div>` : ''}${s.project && ws.project(s.project) ? `<div class="small" style="padding-left:${s.img ? 42 : 6}px"><a href="#" data-openpj="${esc(s.project)}">${ic('projects')}${esc(ws.project(s.project).title)}</a></div>` : ''}</td>
      <td class="xt" data-l="Type"><select data-k="kind"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select></td>
      <td class="for xt" data-l="For part"><span class="pp-slot"></span>${s.part ? `<button class="hbtn" data-part="${esc(s.part)}" title="Show on the car">${I.target}</button>` : ''}</td>
      <td class="xt" data-l="Link">${s.url ? `<a href="${extLink(s.url)}" target="_blank" rel="noopener" class="src ${esc((s.source || '').split(' ')[0])}">${esc(s.source || sourceOf(s.url) || 'link')} ↗</a>` : `<input data-k="url" placeholder="paste link" style="width:120px">`}</td>
      <td data-l="Price"><input data-k="price" value="${esc(s.price)}" style="width:76px"></td>
      <td data-l="Qty"><input data-k="qty" type="number" min="1" value="${esc(s.qty || 1)}" style="width:50px"></td>
      <td data-l="Status"><select data-k="status"><option value="need">To buy</option><option value="ordered">Ordered</option><option value="have">Have it</option></select>${shared && s.status !== 'need' ? `<div class="buyer">${buyerSel(s.buyer || '', 'data-k="buyer" title="Who bought it"')}</div>` : ''}</td>
      <td class="xt acts" style="white-space:nowrap">
        ${s.kind === 'tool' ? `<a class="btn sm" href="${harborFreightUrl(s.name)}" target="_blank" rel="noopener" title="Search Harbor Freight">HF ↗</a>` : `<button class="btn sm" data-a="ra" title="Look up on RockAuto">RA</button>`}
        <a class="btn sm" href="${amazonUrl(s.kind === 'tool' ? s.name : carQuery(s.name))}" target="_blank" rel="noopener" title="Search Amazon">AZ ↗</a>
        ${s.status !== 'need' ? `<button class="btn sm" data-a="more" title="Need more of it: adds it again as a new item to buy (its own status, qty and price)">${I.repeat}Order more</button>` : ''}
        ${s.status !== 'need' ? `<button class="hbtn${warrantyOf(s)?.on ? ' on' : ''}" data-a="care" title="Warranty and core charge">${I.shield}</button>` : ''}
        <button class="hbtn${(s.owners || []).length ? ' on' : ''}" data-a="own" title="Owned together with someone / whose garage it's kept in">${I.people}</button>
        ${s.url ? `<button class="hbtn" data-a="unlink" title="Change link">${I.pencil}</button>` : ''}
        <button class="hbtn" data-a="del" title="Remove">✕</button></td></tr>`);
    $('.row-more', tr).onclick = () => { t.openRows = tr.classList.toggle('open') ? [...(t.openRows || []), s.id] : (t.openRows || []).filter(x => x !== s.id); };
    $('[data-k=kind]', tr).value = s.kind;
    $('[data-k=status]', tr).value = s.status;
    $('td.name input', tr).onchange = (e) => ws.updateShop(s.id, { name: e.target.value });
    $('.pp-slot', tr).replaceWith(partPicker({ value: s.part || '', placeholder: '—', onChange: (id) => { ws.updateShop(s.id, { part: id || null }); renderShopping(el, t); } }));
    $$('[data-k]', tr).forEach(inp => inp.onchange = async () => {
      const k = inp.dataset.k, v = k === 'qty' ? +inp.value : k === 'url' ? cleanUrl(inp.value) : inp.value;
      ws.updateShop(s.id, k === 'url' ? { url: v, source: sourceOf(v) } : { [k]: v });
      if (k === 'url' && isLink(v)) await fillShopFromLink(ws.shopping.find(x => x.id === s.id) || s, v);
      if (['status', 'url', 'kind', 'buyer'].includes(k)) renderShopping(el, t);
    });
    const pl = $('[data-part]', tr);
    if (pl) pl.onclick = (e) => { e.preventDefault(); selectPart(s.part, { focus: true }); };
    const ra = $('[data-a=ra]', tr);
    if (ra) ra.onclick = () => openFinder(s.pn && s.source !== 'Amazon' ? { partnum: s.pn, part: s.part, replace: s.id } : { q: s.name, part: s.part, replace: s.id });
    const ul = $('[data-a=unlink]', tr);
    if (ul) ul.onclick = async () => {
      const v = prompt('Product link', s.url);
      if (v === null) return;
      const url = v.trim() ? cleanUrl(v) : '';
      ws.updateShop(s.id, { url, source: url ? sourceOf(url) : '' });
      if (isLink(url)) await fillShopFromLink(ws.shopping.find(x => x.id === s.id) || s, url);
      renderShopping(el, t);
    };
    $('[data-a=own]', tr).onclick = () => shareShopItem(s, () => renderShopping(el, t));
    const care = $('[data-a=care]', tr);
    if (care) care.onclick = () => openCare(s.id, () => renderShopping(el, t));
    bindCover(tr);
    const cl = $('[data-cores]', tr);
    if (cl) cl.onclick = (e) => { e.preventDefault(); t.view = 'cores'; renderShopping(el, t); };
    const more = $('[data-a=more]', tr);
    if (more) more.onclick = () => { orderMore(s); renderShopping(el, t); };
    const wh = $('[data-where]', tr);
    if (wh) wh.onclick = (e) => { e.preventDefault(); openToolbox({ key: s.kind === 'tool' ? `t::${Toolbox.shopId(car.id, s.id)}` : `p:${car.id}:${s.id}` }); };
    const op = $('[data-openpj]', tr);
    if (op) op.onclick = (e) => { e.preventDefault(); openProject(op.dataset.openpj); };
    const oh = $('[data-openh]', tr);
    if (oh) oh.onclick = (e) => { e.preventDefault(); openHistory({ focus: oh.dataset.openh }); };
    $('[data-a=del]', tr).onclick = () => { ws.deleteShop(s.id); renderShopping(el, t); trashed(s.id, `“${s.name || 'Item'}”`); };
    tb.append(tr);
  }
  // Find on this list: hides the rows that don't match as you type (nothing is redrawn, so the box keeps the cursor)
  const sq = $('#shopq', el);
  const sift = () => {
    t.q = sq.value;
    const words = t.q.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    $$('tr', tb).forEach((tr, i) => {
      const s = items[i], hay = [s.name, s.pn, s.notes, s.source, s.store, s.part && pname(s.part), s.project && ws.project(s.project)?.title].filter(Boolean).join(' ').toLowerCase();
      tr.hidden = !words.every(w => hay.includes(w));
      if (!tr.hidden) n++;
    });
    $('#shopqn', el).textContent = words.length ? `${n} of ${items.length}` : '';
  };
  sq.oninput = sift;
  sq.onkeydown = (e) => { if (e.key === 'Escape' && sq.value) { e.stopPropagation(); sq.value = ''; sift(); } };
  if (t.q) sift();
  if (t.flash) {   // came from an order's "On your list" link: show that row
    const row = $(`tr[data-id="${CSS.escape(t.flash)}"]`, tb);
    t.flash = null;
    if (row) { row.classList.add('flash'); setTimeout(() => row.scrollIntoView({ block: 'center' })); }
  }
}
