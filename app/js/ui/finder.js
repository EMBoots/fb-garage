// finder: split out of main.js (owner request 38); shared helpers and state come from main.js
import { PART_BY_ID } from '../parts.js';
import { amazonUrl, cleanUrl, harborFreightUrl, sourceOf, summitUrl } from '../workspace.js';
import { $, $$, api, car, carQuery, closeModal, debounce, esc, extLink, fmtMoney, h, manual, money, openModal, pname, renderDoc, setProp, state, store, toast, ws } from '../main.js';
import { clipperBlock } from './shopping.js';

// ---------------------------------------------------------------- parts finder (RockAuto live + Amazon / HF)
const STORES = {
  az: { name: 'Amazon', url: amazonUrl, carQ: true, kind: 'part', ph: 'amazon.com/dp/…' },
  hf: { name: 'Harbor Freight', url: harborFreightUrl, carQ: false, kind: 'tool', ph: 'harborfreight.com/…' },
  sm: { name: 'Summit Racing', url: summitUrl, carQ: true, kind: 'part', ph: 'summitracing.com/parts/…' },
};
export function openFinder({ q = '', partnum = '', part = null, replace = null, label = '', source } = {}) {
  const partLabel = part ? pname(part) : '';
  source ||= partnum ? 'ra' : 'cmp';
  openModal(`Find parts · ${car.name}${partLabel ? ' · ' + partLabel : ''}`, `
    <div class="grp srctabs" id="srct"><button data-s="cmp">Compare prices</button><button data-s="ra">RockAuto</button><button data-s="az">Amazon</button><button data-s="hf">Harbor Freight</button><button data-s="sm">Summit Racing</button></div>
    <div id="srcbody"></div>`);
  const body = $('#srcbody');
  const tabs = $$('#srct button');
  const show = (s) => {
    tabs.forEach(b => b.classList.toggle('on', b.dataset.s === s));
    if (s === 'cmp') return comparePane(body, { q: q || label || partLabel, part, replace });
    if (s === 'ra') return raPane(body, { q, partnum, part, replace, label });
    storePane(body, s, { q: q || label || partLabel, part, replace });
  };
  tabs.forEach(b => b.onclick = () => show(b.dataset.s));
  show(source);
}

// side-by-side listings from every store the server can read (RockAuto + PartsGeek)
function comparePane(body, { q, part, replace }) {
  const cmpState = { stores: {}, filter: '', pos: 'all', sort: 'price', show: { RockAuto: true, PartsGeek: true } };
  body.innerHTML = `
    <div class="row"><input class="field" id="cq" value="${esc(q)}" placeholder="Part type, e.g. brake pads, water pump" style="flex:1"><button class="btn primary" id="cgo">Compare prices</button></div>
    <div id="cstores" class="cmp-stores"></div>
    <div id="cfilt" class="row" style="margin:6px 0"></div>
    <div id="cref"></div>
    <div id="cres"></div>
    <div class="small" style="margin-top:10px">RockAuto and PartsGeek are read live for this car (cached 6 h). Amazon, Harbor Freight and Summit Racing block automated lookups, so they aren't in this table; items you save from them (clipper or pasted link) appear under “Saved from other stores”.</div>`;
  const cq = $('#cq', body);
  const run = async () => {
    const v = cq.value.trim();
    if (!v) return;
    $('#cstores', body).innerHTML = '<span class="spinner"></span> <span class="small">Reading RockAuto and PartsGeek… (a car\'s first RockAuto lookup reads its whole catalog, ~20 s)</span>';
    $('#cres', body).innerHTML = '';
    const r = await fetch(`/api/compare?car=${car.id}&q=${encodeURIComponent(v)}`).then(x => x.json()).catch(e => ({ error: String(e) }));
    if (r.error) { $('#cstores', body).innerHTML = `<div class="empty">${esc(r.error)}</div>`; return; }
    cmpState.stores = {
      RockAuto: { ...(r.rockauto || { types: [], items: [], error: car.rockauto ? '' : 'not linked (Car settings › RockAuto catalog)' }), api: 'rockauto' },
      PartsGeek: { ...(r.partsgeek || { types: [], items: [] }), api: 'partsgeek' },
    };
    drawStores();
    draw();
  };
  const drawStores = () => {
    const box = $('#cstores', body);
    box.innerHTML = '';
    for (const [name, st] of Object.entries(cmpState.stores)) {
      const prices = st.items.map(i => money(i.price)).filter(Boolean);
      const el = h(`<div class="cmp-store"><label class="row" style="gap:4px"><input type="checkbox" ${cmpState.show[name] ? 'checked' : ''}> <span class="src ${name}">${name}</span></label>
        ${st.error ? `<span class="small">${esc(st.error)}</span>` : st.types.length ? `<select class="field" style="width:auto;max-width:220px">${st.types.map((t, i) => `<option value="${i}" ${st.chosen && t.url === st.chosen.url ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
        <span class="small">${st.items.length} listings${prices.length ? ` · from <b style="color:var(--orange-t)">${fmtMoney(Math.min(...prices))}</b>` : ''}</span>
        ${st.chosen ? `<a class="hbtn" href="${extLink(st.chosen.url)}" target="_blank" rel="noopener" title="Open on ${name}">↗</a>` : ''}` : '<span class="small">no matching part type</span>'}</div>`);
      $('input', el).onchange = (e) => { cmpState.show[name] = e.target.checked; draw(); };
      const sel = $('select', el);
      if (sel) sel.onchange = async () => {
        const t = st.types[+sel.value];
        $('#cres', body).innerHTML = '<div class="empty"><span class="spinner"></span></div>';
        const lr = await fetch(`/api/${st.api}/list?car=${car.id}&url=${encodeURIComponent(t.url)}`).then(x => x.json()).catch(e => ({ error: String(e), items: [] }));
        st.chosen = t;
        st.items = (lr.items || []).map(it => ({ ...it, src: name, url: it.url || t.url }));
        drawStores(); draw();
      };
      box.append(el);
    }
  };
  const draw = () => {
    const f = $('#cfilt', body);
    if (!f.childElementCount) {
      f.innerHTML = `<input class="field" id="cf" placeholder="Filter brand, part #, notes…" style="width:220px">
        <div class="grp" id="cpos"><button data-p="all" class="on">All</button><button data-p="front">Front</button><button data-p="rear">Rear</button></div>
        <select class="field" id="csort" style="width:auto"><option value="price">Price: low to high</option><option value="-price">Price: high to low</option><option value="brand">Brand</option></select>
        <span class="spacer"></span><span class="small" id="ccount"></span>`;
      $('#cf', f).oninput = debounce(e => { cmpState.filter = e.target.value.toLowerCase(); draw(); }, 150);
      $$('#cpos button', f).forEach(b => b.onclick = () => { cmpState.pos = b.dataset.p; $$('#cpos button', f).forEach(x => x.classList.toggle('on', x === b)); draw(); });
      $('#csort', f).onchange = (e) => { cmpState.sort = e.target.value; draw(); };
    }
    let rows = Object.entries(cmpState.stores).filter(([n]) => cmpState.show[n]).flatMap(([, st]) => st.items);
    const hay = (i) => [i.mfr, i.pn, i.desc, i.notes].join(' ').toLowerCase();
    if (cmpState.filter) rows = rows.filter(i => hay(i).includes(cmpState.filter));
    if (cmpState.pos !== 'all') rows = rows.filter(i => { const t = hay(i); const fr = /\bfront\b/.test(t), re = /\brear\b/.test(t); return cmpState.pos === 'front' ? fr || !re : re || !fr; });
    const pr = (i) => money(i.price) || Infinity;
    rows.sort(cmpState.sort === 'brand' ? (a, b) => a.mfr.localeCompare(b.mfr) || pr(a) - pr(b) : cmpState.sort === '-price' ? (a, b) => (money(b.price) || 0) - (money(a.price) || 0) : (a, b) => pr(a) - pr(b));
    $('#ccount', f).textContent = rows.length + ' listings';
    const res = $('#cres', body);
    res.innerHTML = '';
    const saved = part ? ws.shopping.filter(s => s.part === part && !['RockAuto', 'PartsGeek'].includes(s.source) && s.price) : [];
    if (saved.length) {
      res.append(h(`<div class="grp-h" style="padding-left:0">Saved from other stores</div>`));
      res.append(h(`<table class="stable cmp">${saved.map(s => `<tr><td>${s.img ? `<img src="${esc(s.img)}" referrerpolicy="no-referrer" class="cmp-img">` : ''}</td><td><span class="src ${esc((s.source || '').split(' ')[0])}">${esc(s.source || 'link')}</span></td><td colspan="3">${esc(s.name)}</td><td class="cmp-p">${esc(s.price)}</td><td>${s.url ? `<a class="hbtn" href="${extLink(s.url)}" target="_blank" rel="noopener">↗</a>` : ''}</td></tr>`).join('')}</table>`));
    }
    if (!rows.length) { res.append(h(`<div class="empty">No listings${cmpState.filter || cmpState.pos !== 'all' ? ' match the filters' : ''}.</div>`)); return; }
    const t = h(`<table class="stable cmp"><thead><tr><th></th><th>Store</th><th>Brand</th><th>Part #</th><th>Description</th><th>Price</th><th></th></tr></thead><tbody></tbody></table>`);
    const best = Math.min(...rows.map(pr));
    rows.slice(0, 200).forEach(it => {
      const tr = h(`<tr><td>${it.img ? `<img src="${esc(it.img)}" loading="lazy" referrerpolicy="no-referrer" class="cmp-img">` : ''}</td>
        <td><span class="src ${esc(it.src)}">${esc(it.src)}</span></td><td><b style="font-weight:500">${esc(it.mfr)}</b></td><td class="mono small">${esc(it.pn)}</td>
        <td class="cmp-d">${esc(it.desc)}${it.notes ? `<div class="small">${esc(it.notes)}</div>` : ''}</td>
        <td class="cmp-p ${pr(it) === best ? 'best' : ''}">${esc(it.price || '—')}${it.list && it.list !== it.price ? `<div class="small" style="text-decoration:line-through">${esc(it.list)}</div>` : ''}</td>
        <td style="white-space:nowrap">${it.info ? `<a class="hbtn" href="${extLink(it.info)}" target="_blank" rel="noopener" title="Open listing">↗</a>` : ''}<button class="btn sm primary">${replace ? 'Use' : '+ List'}</button></td></tr>`);
      $('button', tr).onclick = () => {
        const st = cmpState.stores[it.src];
        const fields = { name: `${st.chosen?.name || q} – ${it.mfr} ${it.pn}`.trim(), kind: 'part', part, pn: it.pn, price: it.price, url: it.url, source: it.src, img: it.img, notes: [it.desc, it.notes].filter(Boolean).join(' · ') };
        if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
        toast(replace ? 'Shopping item updated' : 'Added to shopping list');
        refreshShoppingTab();
      };
      $('tbody', t).append(tr);
    });
    res.append(t);
  };
  // OEM reference price from the manual
  if (part && manual.keys.length) {
    const p = PART_BY_ID[part];
    Promise.all((p.terms.length ? p.terms.slice(0, 2) : [p.kw[0] || p.name]).map(x => manual.partsInfo(x))).then(a => {
      const rows = a.flat().filter((o, i, arr) => arr.findIndex(x => x.oem === o.oem) === i).slice(0, 4);
      if (!rows.length || !$('#cref', body)) return;
      $('#cref', body).innerHTML = `<div class="cmp-ref"><b>OEM reference</b> ${rows.map(o => `<span>${esc(o.component)} ${esc(o.part)}: <span class="mono">${esc(o.oem)}</span> ${o.price ? '$' + esc(o.price) : ''}</span>`).join(' · ')} <span class="faint">(old dealer list prices)</span></div>`;
    });
  }
  $('#cgo', body).onclick = run;
  cq.onkeydown = (e) => { if (e.key === 'Enter') run(); };
  if (q) run();
}

function storePane(body, s, { q, part, replace }) {
  const S = STORES[s];
  const name = S.name;
  const url = S.url;
  body.innerHTML = `
    <div class="row"><input class="field" id="sq" value="${esc(S.carQ ? carQuery(q) : q)}" style="flex:1"><button class="btn primary" id="sgo">Search ${name} ↗</button></div>
    <div class="small" style="margin:6px 0 12px">${name} blocks automated lookups, so its search opens in a new tab. Found it? Paste the link below, or click the clipper bookmark on the product page.</div>
    <div class="pp"><div class="pp-b">
      <div class="prop"><label>Product link</label><input class="field" id="sl" placeholder="https://www.${S.ph}"></div>
      <div class="prop"><label>Name</label><input class="field" id="sn" value="${esc(q)}"></div>
      <div class="prop"><label>Price</label><input class="field" id="sp" placeholder="$"></div>
      <div class="prop"><label>Type</label><select class="field" id="sk">${['part', 'tool', 'supply'].map(k => `<option value="${k}" ${S.kind === k ? 'selected' : ''}>${{ part: 'Part', tool: 'Tool', supply: 'Supply / fluid' }[k]}</option>`).join('')}</select></div>
      <div class="row" style="margin-left:98px"><button class="btn primary" id="sadd">${replace ? 'Use for this item' : 'Add to shopping list'}</button></div>
    </div></div>
    <div class="pp" style="margin-top:8px"><div class="pp-b"><b>Clipper</b>${clipperBlock()}</div></div>`;
  $('#sgo', body).onclick = () => window.open(url($('#sq', body).value), '_blank', 'noopener');
  $('#sq', body).onkeydown = (e) => { if (e.key === 'Enter') $('#sgo', body).click(); };
  $('#sadd', body).onclick = () => {
    const link = $('#sl', body).value.trim();
    if (!link && !$('#sn', body).value.trim()) return toast('Paste a link or enter a name');
    const fields = { name: $('#sn', body).value.trim() || link, url: cleanUrl(link), price: $('#sp', body).value.trim(), kind: $('#sk', body).value, part, source: link ? sourceOf(link) : name };
    if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
    toast(replace ? 'Item updated' : 'Added to shopping list');
    closeModal();
    refreshShoppingTab();
  };
}
function refreshShoppingTab() { const t = state.tabs.find(x => x.id === 'shopping'); if (t && state.active === 'shopping') renderDoc(t); }
function raPane(body, { q, partnum, part, replace, label }) {
  if (!car.rockauto) {
    body.innerHTML = `<div class="empty">This car isn't linked to a RockAuto catalog yet. <a href="#" id="go-ra">Car settings › RockAuto catalog › Find</a></div>
      <div class="row"><input class="field" id="rapn" placeholder="…or search by part number" value="${esc(partnum)}" style="width:240px"><button class="btn" id="rapngo">Search #</button></div><div id="rares"></div>`;
    $('#go-ra', body).onclick = (e) => { e.preventDefault(); closeModal(); setProp('car', true); };
  } else {
    body.innerHTML = `
      <div class="row">
        <input class="field" id="raq" placeholder="Part type (e.g. brake pad, water pump)" value="${esc(q)}" style="flex:2">
        <button class="btn primary" id="rago">Find part types</button>
        <span class="faint">or</span>
        <input class="field" id="rapn" placeholder="Part number" value="${esc(partnum)}" style="flex:1">
        <button class="btn" id="rapngo">Search #</button>
      </div>
      <div class="ra-types" id="ratypes"></div>
      <div id="rares"></div>
      <div class="small" style="margin-top:10px">Read live from rockauto.com for this car and cached for 6 hours. Prices and stock change; buying happens on their site.</div>`;
  }
  const types = $('#ratypes', body), res = $('#rares', body);
  const show = (data, sourceUrl, typeName) => {
    if (data.error) { res.innerHTML = `<div class="empty">RockAuto lookup failed: ${esc(data.error)}</div>`; return; }
    const items = data.items || [];
    if (!items.length) { res.innerHTML = `<div class="empty">No listings. <a href="${extLink(sourceUrl)}" target="_blank" rel="noopener">Open on RockAuto ↗</a></div>`; return; }
    res.innerHTML = `<div class="row" style="margin-bottom:6px"><b>${items.length} listings</b><span class="spacer"></span><a class="btn sm" href="${extLink(sourceUrl)}" target="_blank" rel="noopener">Open on RockAuto ↗</a></div><div class="ra-grid"></div>`;
    const grid = $('.ra-grid', res);
    items.forEach(it => {
      const card = h(`<div class="ra-card">${it.img ? `<img src="${esc(it.img)}" loading="lazy" referrerpolicy="no-referrer" alt="">` : ''}
        <div><b>${esc(it.mfr)}</b> <span class="mono">${esc(it.pn)}</span></div>
        <div class="n">${esc([it.desc, it.notes].filter(Boolean).join(' · '))}</div>
        <div class="row"><span class="p">${esc(it.price || '')}</span><span class="spacer"></span>
          ${it.info ? `<a class="hbtn" href="${extLink(it.info)}" target="_blank" rel="noopener">info ↗</a>` : ''}
          <button class="btn sm primary">${replace ? 'Use this' : '+ List'}</button></div></div>`);
      $('button', card).onclick = () => {
        const fields = { name: `${typeName || label || q || 'Part'} – ${it.mfr} ${it.pn}`.trim(), kind: 'part', part, pn: it.pn, price: it.price.startsWith('$') ? it.price : '', url: sourceUrl, source: 'RockAuto', img: it.img, notes: [it.desc, it.notes].filter(Boolean).join(' · ') };
        if (replace) ws.updateShop(replace, fields); else ws.addShop(fields);
        toast(replace ? 'Shopping item updated' : 'Added to shopping list');
        refreshShoppingTab();
      };
      grid.append(card);
    });
  };
  const loadType = async (tp, btn) => {
    $$('button', types).forEach(b => b.classList.toggle('on', b === btn));
    res.innerHTML = '<div class="empty"><span class="spinner"></span> Loading listings from RockAuto…</div>';
    const r = await fetch(`/api/rockauto/list?car=${car.id}&url=${encodeURIComponent(tp.url)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
    show(r, tp.url, tp.name);
  };
  const findTypes = async () => {
    const v = $('#raq', body)?.value.trim();
    if (!v) return;
    types.innerHTML = '<span class="spinner"></span> <span class="small">Finding part types (the first lookup for a car reads its whole catalog, ~20 s)…</span>';
    res.innerHTML = '';
    const r = await fetch(`/api/rockauto/types?car=${car.id}&q=${encodeURIComponent(v)}`).then(r => r.json()).catch(e => ({ error: String(e) }));
    if (!Array.isArray(r)) { types.innerHTML = `<div class="empty">Couldn't reach RockAuto: ${esc(r.error || '')}</div>`; return; }
    types.innerHTML = r.length ? '' : '<div class="empty">No matching part types for this car. Try a simpler word.</div>';
    r.forEach((tp, i) => {
      const b = h(`<button title="${esc(tp.cat)}">${esc(tp.name)}</button>`);
      b.onclick = () => loadType(tp, b);
      types.append(b);
      if (i === 0) loadType(tp, b);
    });
  };
  const findPn = async () => {
    const v = $('#rapn', body).value.trim();
    if (!v) return;
    if (types) types.innerHTML = '';
    res.innerHTML = '<div class="empty"><span class="spinner"></span> Searching RockAuto for part number…</div>';
    const r = await fetch('/api/rockauto/partnum?q=' + encodeURIComponent(v)).then(r => r.json()).catch(e => ({ error: String(e) }));
    show(r, r.url || 'https://www.rockauto.com', label || ('#' + v));
  };
  $('#rago', body) && ($('#rago', body).onclick = findTypes);
  $('#raq', body) && ($('#raq', body).onkeydown = (e) => { if (e.key === 'Enter') findTypes(); });
  $('#rapngo', body).onclick = findPn;
  $('#rapn', body).onkeydown = (e) => { if (e.key === 'Enter') findPn(); };
  if (partnum) findPn(); else if (q && car.rockauto) findTypes();
}
