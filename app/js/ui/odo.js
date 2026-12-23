// odo: the car's odometer (car.mileage) and the readings logged with jobs, fill-ups and wear measurements. Owner request 55: ask before
// saving a reading that can't be right (an extra digit put the maintenance page a million miles over), and put the odometer back when
// the entry that raised it is deleted or corrected. Entries that raise it remember what it was (`odoWas`).
// notify.py `odo_problem` has the same rule for readings typed in Discord: keep them in step.
import { car, carChanged, ws } from '../main.js';
import { milesOf } from '../num.js';
import { fmtDate } from './history.js';
import { localDay } from './projects.js';

export const miOf = milesOf;
/** a day as a number; NaN when it isn't a date */
const dayN = (d) => Math.floor(new Date(d + 'T12:00:00').getTime() / 864e5);
/** every logged reading: [{ id, mi, date, what }] oldest first (planned jobs don't count) */
export function readings(but) {
  const out = [];
  const add = (xs, what) => { for (const x of xs) { const mi = miOf(x.mileage); if (x.id !== but && mi != null && !isNaN(dayN(x.date))) out.push({ id: x.id, mi, date: x.date, what: what(x) }); } };
  add(ws.fuel, () => 'fill-up');
  add(ws.history.filter(e => e.status !== 'planned'), (e) => e.title || 'job');
  add(ws.wear, () => 'wear measurement');
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.mi - b.mi);
}
export const ODO_SPARE = 3000, ODO_PER_DAY = 150;
/** why a reading looks wrong ('' = fine). id = the entry being edited (its own old value doesn't count) */
export function odoWarn(value, date, id) {
  const mi = miOf(value);
  if (mi == null || !date) return '';
  const rs = readings(id), n = (x) => x.toLocaleString();
  const higher = rs.filter(r => r.date < date && r.mi > mi).pop();
  if (higher) return `${n(mi)} mi is lower than the ${n(higher.mi)} mi logged on ${fmtDate(higher.date)} (${higher.what}). Save it anyway?`;
  const lower = rs.find(r => r.date > date && r.mi < mi);
  if (lower) return `${n(mi)} mi is higher than the ${n(lower.mi)} mi logged later, on ${fmtDate(lower.date)} (${lower.what}). Save it anyway?`;
  const last = rs.filter(r => r.date <= date).pop();
  // the car's own odometer counts too, unless it only says what this entry said before
  const mine = id && [...ws.fuel, ...ws.history, ...ws.wear].find(x => x.id === id), odo = miOf(car.mileage);
  const base = Math.max(last?.mi || 0, odo != null && !(mine && miOf(mine.mileage) === odo) ? odo : 0);
  if (!base) return '';
  const ok = base + ODO_SPARE + ODO_PER_DAY * Math.max(0, last ? dayN(date) - dayN(last.date) : 100);
  return mi > ok ? `${n(mi)} mi is ${n(mi - base)} more than the last reading (${n(base)}${last && last.mi === base ? ` on ${fmtDate(last.date)}` : ''}). An extra or swapped digit? Save it anyway?` : '';
}
/** extra fields for an entry about to be saved: what the odometer was, when this one raises it */
export function odoFields(value) {
  const mi = miOf(value), cur = miOf(car.mileage);
  return mi != null && cur != null && mi > cur ? { odoWas: String(cur) } : {};
}
/** raise the car's odometer to a reading */
export function bumpMileage(value) {
  const mi = miOf(value), cur = miOf(car.mileage);
  if (mi != null && (cur == null || mi > cur)) { car.mileage = String(mi); carChanged(); }
}
/** an entry is gone (or its reading was corrected): if it's what raised the odometer, put that back. x = the entry as it was.
 *  Returns the odometer now, or null when nothing changed */
export function odoBack(x) {
  const mi = miOf(x?.mileage), cur = miOf(car.mileage);
  if (mi == null || mi !== cur) return null;
  const rest = readings(x.id);
  if (rest.some(r => r.mi === mi)) return null;
  const top = Math.max(0, ...rest.map(r => r.mi)), was = miOf(x.odoWas);
  // older entries don't say what it was: only undo one that was far off
  if (was == null && !(top && mi > top + ODO_SPARE + ODO_PER_DAY * Math.max(0, dayN(x.date || rest.at(-1).date) - dayN(rest.at(-1).date)))) return null;
  const to = Math.max(top, was || 0);
  if (!to || to >= mi) return null;
  car.mileage = String(to);
  carChanged();
  return to;
}
/** save an edited entry: `was` = a copy of it before, `v` = the new values, `save(fields)` stores them. Keeps the odometer right */
export function odoEdit(was, v, save) {
  save({ ...v, ...(was.odoWas ? {} : odoFields(v.mileage)) });
  if (miOf(v.mileage) !== miOf(was.mileage)) odoBack(was);
  bumpMileage(v.mileage);
}
/** something came back from the trash: its reading counts again */
export function odoRestored(x) {
  if (x && (ws.fuel.includes(x) || ws.wear.includes(x) || (ws.history.includes(x) && x.status !== 'planned'))) bumpMileage(x.mileage);
}
const isoDay = (n) => new Date(n * 864e5 + 432e5).toISOString().slice(0, 10);
export const ROUGH_MAX = 1095;
/** about when the car gets there: `leftMi` more miles at the pace it's driven, counted from the day the odometer was read ('YYYY-MM-DD');
 *  null when it can't be told or is years off. notify.py rough_date does the same (request 57): keep them in step */
export function roughDate(leftMi, perDay = milesPerDay()) {
  if (!(leftMi > 0) || !perDay || leftMi / perDay > ROUGH_MAX) return null;
  const odo = miOf(car.mileage), at = readings().filter(r => r.mi === odo).pop(), today = dayN(localDay());
  return isoDay(Math.max(today, (at ? dayN(at.date) : today) + Math.round(leftMi / perDay)));
}
/** miles a day over the last year or so (null = can't tell yet) */
export function milesPerDay() {
  const rs = readings(), end = rs.at(-1);
  if (!end) return null;
  const from = rs.find(r => dayN(end.date) - dayN(r.date) <= 400) || rs[0], days = dayN(end.date) - dayN(from.date);
  return days >= 30 && end.mi > from.mi ? (end.mi - from.mi) / days : null;
}
