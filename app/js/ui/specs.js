// specs: the car's quick specs card (owner request 38): oil, coolant, transmission fluid, tires, lug torque, filters, plugs, bulbs…
// Stored on the car record: car.specs = { <key>: { v: text, src?: { m, p, title }, label? (own rows only) } }.
// "Find in manual" searches the car's manuals; "Fill in from the manuals" reads the best pages and suggests values to accept.
import { $, $$, canEdit, car, carChanged, esc, ic, manual, openTab, toast } from '../main.js';
import { openPage } from './pages.js';

// near: a word the value should follow (within NEAR characters) on the page; re: the value itself
const NEAR = 260;
export const SPECS = [
  { k: 'oil', label: 'Engine oil', hint: 'e.g. 5W-30', q: ['engine oil viscosity', 'oil viscosity', 'engine oil recommendation'], near: /oil/i, re: /\b(?:SAE\s*)?\d{1,2}W-?\d{2}\b/i },
  { k: 'oilCap', label: 'Oil capacity', hint: 'e.g. 5 qt with filter', q: ['engine oil capacity', 'capacities', 'oil capacity'], near: /oil/i, re: /\b\d{1,2}(?:\.\d)?\s*(?:quarts?|qts?\.?|liters?|litres?|L)\b(?:\s*\([^)]{0,30}\))?(?:\s*(?:with|w\/|including)\s*(?:oil\s*)?filter)?/i },
  { k: 'coolant', label: 'Coolant', hint: 'type and capacity', q: ['cooling system capacity', 'coolant capacity', 'engine coolant'], near: /cool/i, re: /\b\d{1,2}(?:\.\d)?\s*(?:quarts?|qts?\.?|liters?|litres?|L)\b|\bDEX-?COOL\b|\bethylene glycol\b/i },
  { k: 'atf', label: 'Transmission fluid', hint: 'e.g. Dexron III, capacity', q: ['automatic transmission fluid', 'transmission fluid capacity', 'transmission fluid'], near: /trans|fluid/i, re: /\bDexron(?:[\s-]*(?:II|IIE|III|VI))?(?:\/Mercon)?\b|\bMercon(?:\s*V|\s*LV)?\b|\bATF\+?\d?\b/i },
  { k: 'tire', label: 'Tire size', hint: 'e.g. P235/70R15', q: ['tire size', 'tire and wheel', 'tire placard'], near: /tire|tyre/i, re: /\bP?\d{3}\/\d{2}\s?Z?R\s?\d{2}\b/i },
  { k: 'psi', label: 'Tire pressure', hint: 'e.g. 30 psi front / 30 rear', q: ['tire inflation pressure', 'tire pressure', 'inflation pressure'], near: /pressure|inflat/i, re: /\b\d{2}\s*psi\b|\b\d{3}\s*kPa\b/i },
  { k: 'lug', label: 'Lug nut torque', hint: 'e.g. 100 ft. lbs.', q: ['wheel lug nut torque', 'lug nut', 'wheel nut torque', 'tire and wheel torque'], near: /lug|wheel nut|wheel/i, re: /\b\d{2,3}(?:\.\d)?\s*(?:N[·.]?\s?m\s*\(\s*\d{2,3}\s*(?:ft\.?[\s-]*lbs?\.?|lb\.?[\s-]*ft\.?)\s*\)|ft\.?[\s-]*lbs?\.?|lb\.?[\s-]*ft\.?)/i },
  { k: 'plugs', label: 'Spark plugs & gap', hint: 'e.g. AC 41-932, 0.050 in', q: ['spark plug gap', 'spark plug', 'spark plug specifications'], near: /gap|plug/i, re: /\b0?\.0[2-9]\d\s*(?:inch(?:es)?|in\.?|")|\b\d\.\d{1,2}\s*mm\b/i },
  { k: 'oilFilter', label: 'Oil filter', hint: 'part number', parts: 'oil filter', q: ['oil filter'] },
  { k: 'airFilter', label: 'Air filter', hint: 'part number', parts: 'air filter', q: ['air filter element', 'air cleaner element'] },
  { k: 'fuelFilter', label: 'Fuel filter', hint: 'part number', parts: 'fuel filter', q: ['fuel filter'] },
  { k: 'cabin', label: 'Cabin air filter', hint: 'part number', parts: 'cabin air filter', q: ['passenger compartment air filter', 'cabin air filter'] },
  { k: 'headlamp', label: 'Headlamp bulb', hint: 'e.g. 9004', parts: 'headlamp bulb', q: ['headlamp bulb', 'bulb chart', 'headlamp'], near: /head/i, re: /\b(?:H\d{1,2}|9\d{3}|H\d{4}|\d{4,5})\b/ },
  { k: 'wipers', label: 'Wiper blades', hint: 'e.g. 20 in / 20 in' },
];
const SPEC_BY = Object.fromEntries(SPECS.map(s => [s.k, s]));
const SP = { found: {}, busy: false, hits: {}, open: null, pages: new Map() };   // found: key -> suggestion; hits: key -> search results

const specsOf = () => (car.specs && typeof car.specs === 'object' && !Array.isArray(car.specs) ? car.specs : {});
/** every row: the standard ones, then your own (keys starting with c-) */
export function specRows() {
  const s = specsOf();
  return [...SPECS.map(x => ({ ...x, ...(s[x.k] || {}), own: false })),
    ...Object.entries(s).filter(([k]) => k.startsWith('c-')).map(([k, v]) => ({ k, label: v.label || 'Spec', ...v, own: true }))];
}
function setSpec(k, fields) {
  const s = { ...specsOf() };
  const cur = { ...(s[k] || {}), ...fields };
  if (!cur.v && !cur.src && !k.startsWith('c-')) delete s[k]; else s[k] = cur;
  car.specs = s;
  carChanged();
}
export function openSpecs() { openTab({ id: 'specs', type: 'specs', title: 'Quick specs' }); }

/** a short list of the filled-in specs (Car tab, garage mode) */
export function specsCard(limit = 99) {
  const rows = specRows().filter(r => r.v);
  if (!rows.length) return '<div class="small faint">No specs yet. Open Quick specs to fill them in (it can find most in the manuals).</div>';
  return `<table class="sp-mini">${rows.slice(0, limit).map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.v)}</td></tr>`).join('')}</table>`;
}

async function pageText(m, p) {
  const key = m + ':' + p;
  if (!SP.pages.has(key)) {
    SP.pages.set(key, manual.page(m, p).then(pg => {
      const d = new DOMParser().parseFromString(pg.html || '', 'text/html');
      return { title: pg.title, text: (d.body?.textContent || '').replace(/[\t  ]+/g, ' ').replace(/\s*\n\s*/g, '\n') };
    }).catch(() => null));
  }
  return SP.pages.get(key);
}
/** the first value matching spec.re within NEAR characters after a spec.near word in text → { v, ctx } */
function pick(spec, text) {
  const near = new RegExp(spec.near.source, 'gi');
  let m;
  while ((m = near.exec(text))) {
    const win = text.slice(m.index, m.index + NEAR), r = win.match(spec.re);
    if (r) {
      const at = m.index + r.index;
      return { v: r[0].replace(/\s+/g, ' ').trim(), ctx: text.slice(Math.max(0, at - 70), at + r[0].length + 50).replace(/\s+/g, ' ').trim() };
    }
  }
  return null;
}
async function searchSpec(spec) {
  for (const q of spec.q || []) {
    const r = await manual.search(q).catch(() => []);
    if (r.length) return r.slice(0, 8);
  }
  return [];
}
/** look for one spec in the manuals → suggestion { v, src, ctx } | null */
async function findValue(spec) {
  if (spec.parts) {
    const rows = await manual.partsInfo(spec.parts).catch(() => []);
    const words = spec.parts.split(' ');
    const r = rows.find(x => words.every(w => (x.component + ' ' + x.part).toLowerCase().includes(w))) || rows[0];
    if (r && r.oem) return { v: `${r.oem}${r.mfr ? ` (${r.mfr})` : ''}`, src: { m: r.m, p: r.p, title: 'Parts Information: ' + r.component }, ctx: [r.part, r.notes].filter(Boolean).join(' · ') };
  }
  if (!spec.re) return null;
  for (const hit of (await searchSpec(spec)).slice(0, 4)) {
    const pg = await pageText(hit.m, hit.p);
    const got = pg && pick(spec, pg.text);
    if (got) return { ...got, src: { m: hit.m, p: hit.p, title: pg.title || hit.title } };
  }
  return null;
}

export function renderSpecs(el, t) {
  const rows = specRows(), ro = !canEdit(), noMan = !manual.keys.length;
  const filled = rows.filter(r => r.v).length;
  el.innerHTML = `<div class="hist specs">
    <h1>Quick specs<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small faint">The numbers you look up again and again. Values found in the manuals are suggestions: check them against the page (and
      the car: a previous owner may have changed tire sizes or the oil). ${filled} of ${rows.length} filled in.</p>
    <div class="row" style="margin:8px 0 12px">
      ${ro ? '' : `<button class="btn primary sm" id="sp-fill" ${noMan || SP.busy ? 'disabled' : ''}>${SP.busy ? '<span class="spinner"></span> Looking in the manuals…' : `${ic('manual')}Fill in from the manuals`}</button>`}
      ${noMan ? '<span class="small faint">No manuals linked to this car, so nothing to search.</span>' : ''}
      <span class="spacer"></span>${ro ? '' : '<button class="btn sm" id="sp-add">+ Add your own</button>'}
    </div>
    <table class="stable sp-table"><tbody>${rows.map(r => {
      const f = SP.found[car.id + ':' + r.k], hits = SP.hits[car.id + ':' + r.k];
      return `<tr data-k="${esc(r.k)}">
      <td class="sp-l">${r.own && !ro ? `<input class="field sp-lab" value="${esc(r.label)}">` : esc(r.label)}</td>
      <td class="sp-v"><input class="field" data-v value="${esc(r.v || '')}" placeholder="${esc(r.hint || '')}" ${ro ? 'disabled' : ''}>
        ${r.src ? `<div class="small"><a href="#" data-src title="Open the page this came from">${ic('page')}${esc(r.src.title || 'manual page')}</a>${ro ? '' : ' <a href="#" class="faint" data-unsrc title="Forget the page">✕</a>'}</div>` : ''}
        ${f && f.v !== r.v ? `<div class="sp-sug"><span class="small">Found: <b>${esc(f.v)}</b> <a href="#" data-fsrc>${esc(f.src.title)}</a></span>
          ${f.ctx ? `<div class="small faint sp-ctx">“…${esc(f.ctx)}…”</div>` : ''}
          ${ro ? '' : '<div class="row" style="gap:5px;margin-top:3px"><button class="btn sm primary" data-use>Use it</button><button class="btn sm" data-skip>Not this</button></div>'}</div>` : ''}
        ${hits ? `<div class="sp-hits">${hits.length ? hits.map((x, i) => `<a href="#" data-hit="${i}" class="sp-hit"><b>${esc(x.title)}</b><span class="faint small">${esc(x.crumbs || '')}</span></a>`).join('') : '<span class="small faint">Nothing found.</span>'}</div>` : ''}
      </td>
      <td class="sp-a">${r.q && !noMan ? `<button class="btn sm" data-find title="Search the manuals for this">${ic('search')}Find in manual</button>` : ''}${r.own && !ro ? ' <button class="btn sm" data-del title="Remove this row">✕</button>' : ''}</td></tr>`;
    }).join('')}</tbody></table>
  </div>`;
  const redraw = () => renderSpecs(el, t);
  const fill = $('#sp-fill', el);
  if (fill) fill.onclick = async () => {
    SP.busy = true; redraw();
    let n = 0;
    const id = car.id;
    try {
      for (const r of specRows()) {
        if (car.id !== id) return;   // another car was opened: these answers aren't about it
        if (r.v || r.own) continue;
        const spec = SPEC_BY[r.k];
        const got = spec && await findValue(spec);
        if (got && car.id === id) { SP.found[id + ':' + r.k] = got; n++; }
      }
    } finally { SP.busy = false; }
    if (el.isConnected) redraw();
    toast(n ? `Found ${n} value${n === 1 ? '' : 's'}: check each, then Use it` : 'Nothing found in the manuals for the empty ones');
  };
  const add = $('#sp-add', el);
  if (add) add.onclick = () => { const k = 'c-' + Math.random().toString(36).slice(2, 8); setSpec(k, { label: 'New spec', v: '' }); redraw(); setTimeout(() => $(`tr[data-k="${k}"] .sp-lab`, el)?.select(), 0); };
  $$('tr[data-k]', el).forEach(tr => {
    const k = tr.dataset.k, r = specRows().find(x => x.k === k), key = car.id + ':' + k;
    const q = (s) => $(s, tr);
    const v = q('[data-v]');
    if (v) v.onchange = () => { setSpec(k, { v: v.value.trim() }); };
    if (q('.sp-lab')) q('.sp-lab').onchange = (e) => setSpec(k, { label: e.target.value.trim() || 'Spec' });
    if (q('[data-src]')) q('[data-src]').onclick = (e) => { e.preventDefault(); openPage(r.src.m, r.src.p, r.src.title); };
    if (q('[data-unsrc]')) q('[data-unsrc]').onclick = (e) => { e.preventDefault(); setSpec(k, { src: undefined }); redraw(); };
    if (q('[data-fsrc]')) q('[data-fsrc]').onclick = (e) => { e.preventDefault(); const f = SP.found[key]; openPage(f.src.m, f.src.p, f.src.title); };
    if (q('[data-use]')) q('[data-use]').onclick = () => { const f = SP.found[key]; delete SP.found[key]; setSpec(k, { v: f.v, src: f.src }); redraw(); };
    if (q('[data-skip]')) q('[data-skip]').onclick = () => { delete SP.found[key]; redraw(); };
    if (q('[data-del]')) q('[data-del]').onclick = () => { const s = { ...specsOf() }; delete s[k]; car.specs = s; carChanged(); redraw(); };
    if (q('[data-find]')) q('[data-find]').onclick = async (e) => {
      if (SP.hits[key]) { delete SP.hits[key]; return redraw(); }
      e.target.closest('button').disabled = true;
      SP.hits[key] = await searchSpec(SPEC_BY[k] || { q: [r.label] });
      redraw();
    };
    $$('[data-hit]', tr).forEach(a => a.onclick = (e) => {
      e.preventDefault();
      const x = SP.hits[key][+a.dataset.hit];
      openPage(x.m, x.p, x.title);
    });
  });
}
