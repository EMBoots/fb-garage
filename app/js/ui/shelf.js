// shelf: spare parts you have but haven't fitted yet (owner request 38). Since request 40 they're kept in locations and shown on the
// Toolbox page (ui/toolbox.js); this module keeps the shopping list's "you already have one" hints. A spare part is a shopping item with
// status "have", not a tool, not `fitted`, and put somewhere: `place` (a location id) + `bin`, or the older `shelf` / `loc` (typed place).
import { car, esc, ic, toast, toolbox, ws } from '../main.js';
import { openToolbox, placeName } from './toolbox.js';

const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'new', 'part', 'parts', 'front', 'rear', 'left', 'right', 'oem', 'pair', 'each', 'pack']);
const words = (s) => [...new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)))];
const pnKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** the Toolbox page with this spare part selected (`id` = a shopping item id of the open car), or the parts not put away yet */
export function openShelf(id) { openToolbox({ shelf: id || true }); }

/** kept somewhere: in hand, not a tool, not fitted, and put in a location (or on the old shelf) */
export const onShelf = (s) => s.status === 'have' && s.kind !== 'tool' && !s.fitted && !!(s.place || s.shelf || s.loc);
/** the open car's spare parts */
export const shelfItems = () => (ws ? ws.shopping.filter(onShelf) : []);
/** spare parts on your other cars that fit this one (marked, or the same part number on it) */
const fromOtherCars = () => toolbox.spares.filter(p => p.state === 'spare' && p.car !== car?.id);

/** spare parts that look like the same thing as s: on this car the same part number, or most of the name and the same car part;
 *  on your other cars the same part number, or marked as fitting this car */
export function shelfMatch(s) {
  const pn = pnKey(s.pn), w = words(s.name);
  const here = shelfItems().filter(x => {
    if (x.id === s.id) return false;
    if (pn && pn.length >= 4 && pnKey(x.pn) === pn) return true;
    if (!w.length || (s.part && x.part && s.part !== x.part)) return false;
    const xw = new Set(words(x.name));
    const hit = w.filter(y => xw.has(y)).length;
    return hit >= Math.max(1, Math.ceil(w.length * 0.6));
  });
  const other = fromOtherCars().filter(x => (pn && pn.length >= 4 && pnKey(x.pn) === pn) || ((x.fitsIds || []).includes(car?.id) && w.some(y => words(x.name).includes(y))));
  return [...here, ...other];
}
/** where a spare part is, in words */
const where = (x) => placeName(x.place, x.bin) || x.loc || '';
/** shopping row line for an item still to buy that you already have */
export function shelfNote(s, pad) {
  if (s.status !== 'need' || s.kind === 'tool') return '';
  const m = shelfMatch(s);
  if (!m.length) return '';
  const x = m[0], w = where(x);
  return `<div class="small tb-note warn" style="padding-left:${pad}px">${ic('box')}You already have “${esc(x.name)}”${x.qty > 1 ? ` (${esc(String(x.qty))})` : ''}${x.carName && x.car !== car?.id ? ` for the ${esc(x.carName)}` : ''}${w ? ` in ${esc(w)}` : ''}</div>`;
}
/** toast after adding something to the shopping list that you already have */
export function shelfWarn(s) {
  const m = s && shelfMatch(s);
  if (!m?.length) return;
  const x = m[0], w = where(x);
  toast(`You already have “${x.name}”${w ? ` in ${w}` : ''}`, { label: 'Show', go: () => openToolbox({ key: `p:${x.car || car.id}:${x.id}` }) });
}
