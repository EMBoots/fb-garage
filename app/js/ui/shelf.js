// shelf: spare parts you own but haven't fitted yet, and where they're kept (owner request 38; a section of the Toolbox page since
// request 39). They're shopping items with status "have" plus { shelf: true, loc: "garage cabinet, 2nd drawer", fitted: "" | "YYYY-MM-DD" }.
// Tools aren't on the shelf (they're the toolbox's own list). Before you buy another, the shopping list says "you already have one on the shelf".
import { $, $$, canEdit, car, esc, fmtMoney, ic, money, pname, toast, ws } from '../main.js';
import { openHistory } from './history.js';
import { openToolbox } from './toolbox.js';
import { partPicker } from './shopping.js';
import { trashed } from './trash.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'new', 'part', 'parts', 'front', 'rear', 'left', 'right', 'oem', 'pair', 'each', 'pack']);
const words = (s) => [...new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)))];
const pnKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** the Toolbox page, scrolled to the spare parts (and to one of them when `id` is given) */
export function openShelf(id) { openToolbox({ shelf: id || true }); }

/** on the shelf: in hand, not a tool, not fitted, and put on the shelf (or given a place) */
export const onShelf = (s) => s.status === 'have' && s.kind !== 'tool' && !s.fitted && (s.shelf || s.loc);
export const shelfItems = () => ws.shopping.filter(onShelf);
/** bought (have) parts / supplies nobody has sorted yet: fitted, or on the shelf? */
const unsorted = () => ws.shopping.filter(s => s.status === 'have' && s.kind !== 'tool' && !s.fitted && !s.shelf && !s.loc);

/** shelf items that look like the same thing as s (same part number, or most of the name and the same car part) */
export function shelfMatch(s) {
  const pn = pnKey(s.pn), w = words(s.name);
  return shelfItems().filter(x => {
    if (x.id === s.id) return false;
    if (pn && pn.length >= 4 && pnKey(x.pn) === pn) return true;
    if (!w.length || (s.part && x.part && s.part !== x.part)) return false;
    const xw = new Set(words(x.name));
    const hit = w.filter(y => xw.has(y)).length;
    return hit >= Math.max(1, Math.ceil(w.length * 0.6));
  });
}
/** shopping row line for an item still to buy that's already on the shelf */
export function shelfNote(s, pad) {
  if (s.status !== 'need' || s.kind === 'tool') return '';
  const m = shelfMatch(s);
  if (!m.length) return '';
  const x = m[0];
  return `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('box')}You already have “${esc(x.name)}”${x.qty > 1 ? ` (${esc(String(x.qty))})` : ''} on the shelf${x.loc ? `: ${esc(x.loc)}` : ''}</div>`;
}
/** toast after adding something to the shopping list that's already on the shelf */
export function shelfWarn(s) {
  const m = s && shelfMatch(s);
  if (m?.length) toast(`You already have “${m[0].name}” on the shelf${m[0].loc ? ` (${m[0].loc})` : ''}`, { label: 'Show', go: openShelf });
}

/** the spare parts section of the Toolbox page, for the open car (drawn into `el`) */
export function renderShelf(el, t) {
  const ro = !canEdit(), items = shelfItems(), loose = unsorted();
  const fitted = ws.shopping.filter(s => s.fitted && s.kind !== 'tool').sort((a, b) => (b.fitted || '').localeCompare(a.fitted || '')).slice(0, 15);
  const locs = [...new Set(ws.shopping.map(s => s.loc).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const groups = [...new Set(items.map(s => s.loc || ''))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b));
  const value = items.reduce((n, s) => n + money(s.price) * (parseFloat(s.qty) || 1), 0);
  const row = (s, mode) => `<tr data-id="${esc(s.id)}">
      <td class="name"><b style="font-weight:500">${esc(s.name || '(unnamed)')}</b>${s.pn ? `<div class="small mono">#${esc(s.pn)}</div>` : ''}${s.notes ? `<div class="small faint">${esc(s.notes.slice(0, 140))}</div>` : ''}</td>
      <td class="small">${s.part ? esc(pname(s.part)) : ''}</td>
      <td class="small">${esc(String(s.qty || 1))}</td>
      ${mode === 'shelf' ? `<td><input class="field sh-loc" list="sh-locs" value="${esc(s.loc || '')}" placeholder="Where is it?" ${ro ? 'disabled' : ''}></td>` : mode === 'fitted' ? `<td class="small">${esc(s.fitted)}</td>` : '<td></td>'}
      <td style="text-align:right;white-space:nowrap">${ro ? '' : mode === 'shelf' ? '<button class="btn sm primary" data-a="fit" title="It’s on the car now">Fitted</button> <button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>'
        : mode === 'loose' ? '<button class="btn sm" data-a="shelve">On the shelf</button> <button class="btn sm" data-a="fitq">Fitted</button>'
        : '<button class="btn sm" data-a="back" title="Not fitted after all">Back on the shelf</button>'}</td></tr>`;
  const head = (last) => `<thead><tr><th>Part</th><th>For</th><th>Qty</th><th>${last}</th><th></th></tr></thead>`;
  const places = new Set(items.map(s => s.loc).filter(Boolean)).size;
  el.innerHTML = `<div class="shelf">
    <h3 class="tb-h">${ic('box')}Spare parts · ${esc(car.name)}<span class="small faint" style="font-weight:400;margin-left:8px">${items.length} on the shelf${value ? ` · ${fmtMoney(value)} worth` : ''}${places ? ` · ${places} place${places === 1 ? '' : 's'}` : ''}</span></h3>
    <div class="small" style="margin:-4px 0 6px">Parts for this car you have but haven't fitted yet, by where they're kept. The shopping list warns you before you buy one again.</div>
    <datalist id="sh-locs">${locs.map(l => `<option value="${esc(l)}">`).join('')}</datalist>
    ${ro ? '' : `<details class="fu-add"><summary class="btn primary sm">+ Put a part on the shelf</summary>
      <form class="hform sh-form" autocomplete="off"><div class="hgrid">
        <label style="grid-column:span 2">Part<input class="field" name="name" required placeholder="e.g. AC Delco PF47 oil filter"></label>
        <label>Part number<input class="field" name="pn" placeholder="optional"></label>
        <label>Qty<input class="field" name="qty" type="number" min="1" value="1"></label>
        <label>For (car part)<span id="sh-part"></span></label>
        <label>Where it's kept<input class="field" name="loc" list="sh-locs" placeholder="e.g. garage cabinet, top shelf"></label>
        <label>Price paid<input class="field" name="price" placeholder="optional"></label>
        <label class="hfull">Notes<input class="field" name="notes" placeholder="optional"></label>
      </div><div class="row" style="margin-top:8px"><span class="spacer"></span><button class="btn primary">Add to the shelf</button></div></form></details>`}
    ${items.length ? groups.map(g => `<h3 class="sh-h">${ic('box')}${g ? esc(g) : 'No place set'}</h3>
      <table class="stable sh-table">${head('Kept at')}<tbody>${items.filter(s => (s.loc || '') === g).map(s => row(s, 'shelf')).join('')}</tbody></table>`).join('')
      : '<p class="faint">Nothing on the shelf. Put spare parts here (or mark bought items "On the shelf" below) so you know what you have and where it is; the shopping list warns you before you buy another.</p>'}
    ${loose.length ? `<details class="sh-more" ${items.length ? '' : 'open'}><summary class="small">Bought but not sorted yet (${loose.length}): on the shelf, or already fitted?</summary>
      <table class="stable sh-table">${head('')}<tbody>${loose.map(s => row(s, 'loose')).join('')}</tbody></table></details>` : ''}
    ${fitted.length ? `<details class="sh-more"><summary class="small">Fitted lately (${fitted.length})</summary>
      <table class="stable sh-table">${head('Fitted')}<tbody>${fitted.map(s => row(s, 'fitted')).join('')}</tbody></table></details>` : ''}
  </div>`;
  const redraw = () => renderShelf(el, t);
  const f = $('.sh-form', el);
  if (f) {
    const picker = partPicker({ placeholder: '— none — type to search' });
    $('#sh-part', el).replaceWith(picker);
    f.onsubmit = (e) => {
      e.preventDefault();
      const s = ws.addShop({ name: f.name.value.trim(), pn: f.pn.value.trim(), qty: +f.qty.value || 1, part: picker.value || null, loc: f.loc.value.trim(),
        price: f.price.value.trim(), notes: f.notes.value.trim(), status: 'have', kind: 'part', shelf: true });
      toast(`“${s.name}” is on the shelf`);
      redraw();
    };
  }
  const fit = (s) => {
    ws.updateShop(s.id, { fitted: today() });
    toast(`“${s.name}” marked fitted`, { label: 'Log in history', go: () => openHistory({ draft: { title: `Fitted ${s.name}`, parts: s.part ? [s.part] : [], by: 'me', kind: 'repair', mileage: car.mileage || '', notes: s.pn ? `Part #${s.pn}` : '' } }) });
    redraw();
  };
  $$('tr[data-id]', el).forEach(tr => {
    const s = ws.shopping.find(x => x.id === tr.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, tr);
    const loc = $('.sh-loc', tr);
    if (loc) loc.onchange = () => { ws.updateShop(s.id, { loc: loc.value.trim(), shelf: true }); redraw(); };
    if (b('fit')) b('fit').onclick = () => fit(s);
    if (b('fitq')) b('fitq').onclick = () => { ws.updateShop(s.id, { fitted: today() }); redraw(); };
    if (b('shelve')) b('shelve').onclick = () => { ws.updateShop(s.id, { shelf: true }); redraw(); };
    if (b('back')) b('back').onclick = () => { ws.updateShop(s.id, { fitted: '', shelf: true }); redraw(); };
    if (b('del')) b('del').onclick = () => { ws.deleteShop(s.id); trashed(s.id, `“${s.name}”`); redraw(); };
  });
}
