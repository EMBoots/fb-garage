// Torque specs per part (request 54): your own list of tightening specs on the Part tab, filled from the manual where it can.
// Saved with the car (car.torque = { partId: [{ id, what, v, src?: { m, p, title } }] }, like the quick specs), so everyone on the car
// sees the same list. Also shown in garage mode for a checklist's part and on the job sheet.
import { $, $$, I, canEdit, car, carChanged, esc, manual, pname } from '../main.js';
import { PART_BY_ID } from '../parts.js';
import { openPage } from './pages.js';

const tid = () => Math.random().toString(36).slice(2, 8);
/** the part's torque rows, as saved */
export const torqueOf = (part) => (car?.torque && Array.isArray(car.torque[part]) ? car.torque[part] : []).filter(r => r && (r.what || r.v));
function save(part, rows) {
  car.torque = { ...(car.torque || {}) };
  if (rows.length) car.torque[part] = rows; else delete car.torque[part];
  carChanged();
}

// a torque value: "38 N·m", "28 lb ft", "28 ft-lbs", "106 lb in", "20-25 Nm", "35 N.m (26 lb. ft.)"
const UNIT = String.raw`(?:N\s*[·.•\-]?\s*m\b|Nm\b|lb\.?\s*[- ]?\s*ft\.?|ft\.?\s*[- ]?\s*lbs?\.?|lb\.?\s*[- ]?\s*in\.?|in\.?\s*[- ]?\s*lbs?\.?)`;
const TQ = new RegExp(String.raw`(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*${UNIT}`, 'gi');
const tidyV = (s) => s.replace(/\s+/g, ' ').replace(/N\s*[·.•\-]?\s*m\b|Nm\b/i, 'N·m').replace(/lb\.?\s*[- ]?\s*ft\.?|ft\.?\s*[- ]?\s*lbs?\.?/i, 'lb ft')
  .replace(/lb\.?\s*[- ]?\s*in\.?|in\.?\s*[- ]?\s*lbs?\.?/i, 'lb in').trim();

/** lines of a manual page: table rows as "cell | cell", other blocks one per line */
async function pageLines(m, p) {
  const pg = await manual.page(m, p).catch(() => null);
  if (!pg) return null;
  const d = new DOMParser().parseFromString(pg.html || '', 'text/html');
  d.querySelectorAll('td, th').forEach(c => c.append(' | '));
  d.querySelectorAll('tr, p, div, li, br, h1, h2, h3, h4, h5, h6').forEach(x => x.append('\n'));
  const lines = (d.body?.textContent || '').split('\n').map(l => l.replace(/[\t  ]+/g, ' ').replace(/(\s*\|\s*)+$/, '').trim()).filter(Boolean);
  return { title: pg.title, lines };
}
/** torque values on the lines → [{ what, v }] (what = the words before the first value, or the line above) */
export function readTorque(lines) {
  const out = [];
  lines.forEach((line, i) => {
    const vals = [...line.matchAll(TQ)];
    if (!vals.length) return;
    let what = line.slice(0, vals[0].index).replace(/[|:.\s]+$/, '').replace(/\s*\|\s*/g, ' · ').trim();
    if (!/[a-z]{3}/i.test(what)) what = (lines[i - 1] || '').replace(/\s*\|\s*/g, ' · ').replace(/[:.\s]+$/, '').trim();
    if (!/[a-z]{3}/i.test(what) || what.length > 120) return;
    const v = vals.map(x => tidyV(x[0])).filter((x, j, a) => a.indexOf(x) === j);
    out.push({ what, v: v.length > 1 ? `${v[0]} (${v.slice(1).join(', ')})` : v[0] });
  });
  return out;
}
const words = (s) => String(s || '').toLowerCase().match(/[a-z]{4,}/g) || [];
/** suggestions for a part from the car's manuals: [{ what, v, src, hit }] best first (hit = names the part) */
async function suggest(part) {
  const p = PART_BY_ID[part];
  const names = [...(p.terms || []), ...(p.kw || []), pname(part)];
  const want = new Set(names.flatMap(words).map(w => w.replace(/s$/, '')));
  const qs = [...new Set([...(p.terms || []).slice(0, 2), ...(p.kw || []).slice(0, 1)].map(t => `${t} torque`)), 'Fastener Tightening Specifications'];
  const pages = [];
  for (const q of qs) {
    for (const r of (await manual.search(q).catch(() => [])).slice(0, 4)) if (!pages.some(x => x.m === r.m && x.p === r.p)) pages.push(r);
    if (pages.length >= 8) break;
  }
  const out = [];
  for (const hit of pages.slice(0, 8)) {
    const pg = await pageLines(hit.m, hit.p);
    if (!pg) continue;
    const onPart = words(pg.title).some(w => want.has(w.replace(/s$/, '')));
    for (const r of readTorque(pg.lines)) {
      const named = words(r.what).some(w => want.has(w.replace(/s$/, '')));
      if (!named && !onPart) continue;
      if (out.some(x => x.what.toLowerCase() === r.what.toLowerCase() && x.v === r.v)) continue;
      out.push({ ...r, src: { m: hit.m, p: hit.p, title: pg.title || hit.title }, hit: named });
    }
  }
  return out.sort((a, b) => b.hit - a.hit).slice(0, 20);
}

/** the Part tab's Torque specs panel body */
export function torquePanel(box, part, badge) {
  const ro = !canEdit();
  let sug = null;   // null | 'busy' | [{ what, v, src }]
  const draw = () => {
    const rows = torqueOf(part);
    if (badge) badge.textContent = rows.length;
    const have = new Set(rows.map(r => (r.what + '|' + r.v).toLowerCase()));
    const left = Array.isArray(sug) ? sug.filter(r => !have.has((r.what + '|' + r.v).toLowerCase())) : [];
    box.innerHTML = `${rows.length ? `<div class="tq-list">${rows.map(r => `<div class="tq-row" data-id="${esc(r.id)}">
        ${ro ? `<span class="tq-what">${esc(r.what)}</span><span class="tq-v mono">${esc(r.v)}</span>`
          : `<input class="tq-what" value="${esc(r.what)}" placeholder="What" maxlength="120" aria-label="What it's for"><input class="tq-v mono" value="${esc(r.v)}" placeholder="Torque" maxlength="60" aria-label="Torque">`}
        ${r.src ? `<button class="hbtn tq-src" title="${esc(r.src.title || 'Manual page')}">${I.manual}</button>` : '<span></span>'}
        ${ro ? '' : '<button class="hbtn tq-x" title="Remove">✕</button>'}</div>`).join('')}</div>`
      : `<div class="empty">${ro ? 'No torque specs saved for this part.' : 'No torque specs yet. Add the ones you use, or look in the manual.'}</div>`}
      ${ro ? '' : `<div class="tq-add"><input class="field" id="tq-what" placeholder="Caliper bracket bolts" maxlength="120"><input class="field mono" id="tq-v" placeholder="38 N·m (28 lb ft)" maxlength="60">
        <button class="btn" id="tq-addb">Add</button></div>
        ${manual.keys.length ? `<button class="btn sm" id="tq-find" ${sug === 'busy' ? 'disabled' : ''}>Find in the manual</button>` : ''}
        <div id="tq-sug">${sug === 'busy' ? '<div class="small faint"><span class="spinner"></span> Reading the manual…</div>'
          : !Array.isArray(sug) ? '' : !left.length ? `<div class="small faint">${sug.length ? 'All added.' : 'Nothing found for this part. Try Full-text search for "torque".'}</div>`
          : `<div class="small faint tq-sh">Found in the manual: check the page before you trust a number.</div>
            ${left.map((r, i) => `<div class="tq-s"><span class="tq-what">${esc(r.what)}</span><span class="tq-v mono">${esc(r.v)}</span>
              <button class="hbtn" data-pg="${i}" title="${esc(r.src.title)}">${I.manual}</button><button class="btn sm" data-add="${i}">Add</button></div>`).join('')}`}</div>`}`;
    $$('.tq-src', box).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === b.closest('.tq-row').dataset.id); openPage(r.src.m, r.src.p, r.src.title); });
    if (ro) return;
    $$('.tq-row', box).forEach(el => {
      const id = el.dataset.id;
      $$('input', el).forEach(inp => inp.onchange = () => {
        save(part, torqueOf(part).map(x => x.id === id ? { ...x, what: $('.tq-what', el).value.trim(), v: $('.tq-v', el).value.trim() } : x));
      });
      $('.tq-x', el).onclick = () => { save(part, torqueOf(part).filter(x => x.id !== id)); draw(); };
    });
    const add = () => {
      const what = $('#tq-what', box).value.trim(), v = $('#tq-v', box).value.trim();
      if (!what && !v) return;
      save(part, [...torqueOf(part), { id: tid(), what, v }]);
      draw();
      $('#tq-what', box)?.focus();
    };
    $('#tq-addb', box).onclick = add;
    $$('#tq-what, #tq-v', box).forEach(i => i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    const find = $('#tq-find', box);
    if (find) find.onclick = async () => {
      sug = 'busy'; draw();
      sug = await suggest(part).catch(() => []);
      if (box.isConnected) draw();
    };
    $$('[data-pg]', box).forEach(b => b.onclick = () => { const r = left[+b.dataset.pg]; openPage(r.src.m, r.src.p, r.src.title); });
    $$('[data-add]', box).forEach(b => b.onclick = () => {
      const r = left[+b.dataset.add];
      save(part, [...torqueOf(part), { id: tid(), what: r.what, v: r.v, src: r.src }]);
      draw();
    });
  };
  draw();
}

/** "Torque specs" lines for garage mode / the job sheet: HTML of a small table, '' when the part has none */
export function torqueTable(part) {
  const rows = torqueOf(part);
  if (!rows.length) return '';
  return `<table class="tq-table"><tbody>${rows.map(r => `<tr><td>${esc(r.what)}</td><td class="mono">${esc(r.v)}</td></tr>`).join('')}</tbody></table>`;
}
