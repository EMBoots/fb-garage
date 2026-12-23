// goto: the pages and boards Spotlight can jump to (owner request 47), plus projects, checklists and cars by name. Typing narrows them
// down by name or by what's on the page ("mpg" → Fuel & mileage, "radio" → Glovebox, "dealer" → Quote checker).
// Items are Spotlight rows: { icon, title, sub, kind, prev() (preview HTML), go(), rk (how Recent finds it again) } (ui/spotlight.js).
import { car, esc, fmtMoney, garage, isPhone, me, money, openAddCar, setLeft, setPane, setProp, showTab, switchCar, togglePanel, ws } from '../main.js';
import { manageAccounts } from './accounts.js';
import { openActivity } from './activity.js';
import { ckSum, openChecklist, openCkBoard } from './checklists.js';
import { openCodes } from './codes.js';
import { openFinder } from './finder.js';
import { canBlackjack, openFun, showShortcuts } from './fun.js';
import { openFuel } from './fuel.js';
import { openGlovebox, papersDue, paperText } from './glovebox.js';
import { openHistory } from './history.js';
import { dueText, openMaint, schedDue } from './maint.js';
import { openManuals } from './manuals.js';
import { openNotify } from './notify.js';
import { openProject, openProjects, stLike, stName } from './projects.js';
import { openQuotes } from './quotes.js';
import { openRecallCount, openRecalls } from './recalls.js';
import { serviceRecordDialog } from './records.js';
import { openShopping } from './shopping.js';
import { openSpecs } from './specs.js';
import { openSpending } from './spending.js';
import { openAllCars } from './allcars.js';
import { openStoreRun } from './storerun.js';
import { openToolbox } from './toolbox.js';
import { openTrash } from './trash.js';
import { coresOwed, coresSum } from './cores.js';
import { openWear, wearList } from './wear.js';
import { openWrapped, wrappedYear } from './wrapped.js';
import { openCalendar } from './calendar.js';
import { importCar, openHandover } from './handover.js';
import { openReceipt } from './receipts.js';

/** a left-panel list: open the panel too (on a phone, switch to it) */
function showLeft(mode) {
  setLeft(mode);
  if (isPhone()) setPane('left');
  else if (document.body.classList.contains('left-off')) togglePanel('left');
}
function showProps(tab) {
  if (!isPhone() && document.body.classList.contains('right-off')) togglePanel('right');
  setProp(tab, true);
}
const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;

// what a page holds right now, for the preview (only cheap things from the open car)
const LIVE = {
  maint: () => { const d = schedDue(); return d.length ? `${d[0].x.title}: ${dueText(d[0].s)}${d.length > 1 ? ` (+${d.length - 1} more)` : ''}` : `${n(ws.schedule.length, 'item')}, nothing due`; },
  history: () => `${n(ws.history.length, 'entry')}${ws.history.length ? ` · latest: ${ws.historySorted()[0]?.title || ''}` : ''}`,
  projects: () => { const a = ws.projects.filter(p => stLike(p.status) === 'active').length; return `${n(ws.projects.length, 'project')}${a ? `, ${a} in progress` : ''}`; },
  ckboard: () => n(ws.checklists.length, 'checklist'),
  shopping: () => { const need = ws.shopping.filter(s => s.status === 'need'); return need.length ? `${need.length} to buy, about ${fmtMoney(need.reduce((a, s) => a + money(s.price) * (parseFloat(s.qty) || 1), 0))}` : 'Nothing to buy'; },
  notes: () => n(ws.notes.length, 'note'),
  glovebox: () => { const d = papersDue()[0]; return d ? `${d.x.title} ${paperText(d.s)}` : n(ws.glovebox.length, 'entry'); },
  quotes: () => n(ws.quotes.length, 'quote') + ' checked',
  orders: () => { const w = ws.orders.filter(o => o.status === 'ordered' || o.status === 'shipped').length; return `${n(ws.orders.length, 'order')}${w ? `, ${w} on the way` : ''}`; },
  recalls: () => { const k = openRecallCount(); return k == null ? '' : `${k} open`; },
  fuel: () => { const f = [...ws.fuel].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0]; return f ? `Last fill-up ${f.date}${f.mileage ? ` at ${Number(f.mileage).toLocaleString()} mi` : ''}` : 'No fill-ups yet'; },
  cores: () => { const c = coresOwed(); return c.length ? `${n(c.length, 'old part')} to send back, ${fmtMoney(coresSum(c))}` : 'Nothing to send back'; },
  wear: () => { const w = wearList(); return w.length ? `${w[0].name}: ${w[0].text}` : 'Nothing measured yet'; },
  trash: () => n(ws.trash.length, 'thing') + ' in the trash',
  car: () => [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ') + (car.mileage ? ` · ${Number(car.mileage).toLocaleString()} mi` : ''),
};

// [label, icon, words people might type for it, what it is (preview), open, live key, shown?]
const PAGES = () => [
  ['3D view', 'car', 'car model viewport garage 3d parts outliner', 'The car itself: click a part for its manual pages, labor times, parts and notes.', () => showTab('garage')],
  ['Quick items', 'quick', 'dashboard overview', 'Maintenance, recalls, specs, fuel, glovebox and trouble codes at a glance.', () => showLeft('quick')],
  ['All cars', 'car', 'all cars overview garage everything due buy every car fleet', 'What is due, to buy, on the way and in progress on every car.', openAllCars, null, () => garage.cars.length > 1],
  ['Maintenance schedule', 'maint', 'service intervals oil change due overdue reminders', 'What needs doing and when, by miles or months.', openMaint, 'maint'],
  ['Service history', 'history', 'jobs repairs log work done receipts invoices', 'Every job done on the car: yours, shops, previous owners.', () => openHistory(), 'history'],
  ['Projects board', 'projects', 'planner plans board', 'What you are working towards, from ideas to done.', openProjects, 'projects'],
  ['Checklist board', 'checklists', 'checklists troubleshooting diagnose steps board', 'Every job checklist and troubleshooting chart.', openCkBoard, 'ckboard'],
  ['Shopping list', 'shopping', 'buy order parts cart', 'Parts, tools and supplies to buy, ordered and in hand.', () => openShopping(), 'shopping'],
  ['Store run', 'shopping', 'store run buy checklist autozone oreilly napa harbor freight phone cart grocery', 'Everything to buy across your cars, by store, with big checkboxes for your phone.', () => openStoreRun()],
  ['RockAuto orders', 'box', 'rockauto order orders shipped tracking delivered email confirmation invoice package packages ups fedex usps carrier', 'Your RockAuto orders: paste the email, see what\'s on the way, put the parts on the list.', () => openShopping({ view: 'orders' }), 'orders'],
  ['Core charges', 'repeat', 'core cores deposit refund return old part money back alternator caliper battery', 'Old parts that still go back to the store, and the deposit you get for them.', () => openShopping({ view: 'cores' }), 'cores'],
  ['Find parts & compare prices', 'shopping', 'rockauto partsgeek amazon harbor freight summit price compare catalog', 'RockAuto and PartsGeek side by side, or search Amazon, Harbor Freight and Summit.', () => openFinder({})],
  ['Toolbox', 'toolbox', 'tools spare parts locations bins shelf', 'Your tools and spare parts, by where they are kept.', () => openToolbox()],
  ['Notes', 'notes', 'notes write', 'Notes for this car, with part links and tags.', () => showLeft('notes'), 'notes'],
  ['Glovebox', 'glovebox', "radio code key code paint code wheel lock warranty insurance registration inspection expires expiry roadside owner's manual how-to", 'Radio and key codes, paperwork and the little how-tos.', () => openGlovebox(), 'glovebox'],
  ['Quote checker', 'bs', 'dealer dealership bs bullshit estimate quote upsell shop price check', 'Check a shop or dealer estimate against the history, schedule, recalls and labor times.', () => openQuotes(), 'quotes'],
  ['Safety recalls', 'recall', 'nhtsa recall campaign', 'NHTSA recalls for this year, make and model.', openRecalls, 'recalls'],
  ['Quick specs', 'gauge', 'specs oil capacity tire size pressure lug torque spark plug gap filter bulb', 'Oil, fluids, tire sizes, torque and filter numbers.', openSpecs],
  ['Fuel & mileage', 'fuel', 'gas fuel mpg fill-up fillup odometer miles', 'Fill-ups, MPG and fuel cost per mile.', openFuel, 'fuel'],
  ['Wear log', 'ruler', 'brake pads pad thickness tire tread depth rotors rotor measure measurement wear worn tires', 'Pad, tread and rotor measurements, and about when they need replacing.', () => openWear(), 'wear'],
  ['Spending report', 'coin', 'money cost costs spent spending csv export budget', 'What the car has cost, by category, year and month.', openSpending],
  ['Service record (print / PDF)', 'doc', 'print pdf record sell selling', 'A printable history for selling the car or your files.', serviceRecordDialog],
  ['Scan a receipt', 'receipt', 'receipt autozone oreilly napa advance harbor freight store bought scan photo', 'A store receipt onto the shopping list as Have it, with prices.', () => { openShopping(); openReceipt(); }],
  ['Hand over this car', 'doc', 'sell selling sold next owner export zip transfer give', 'One zip with the service record, data, photos and receipts for the next owner.', () => openHandover()],
  ['Import a car from a Peeg zip', 'plus', 'import zip hand over transfer bought', 'Make a car from a zip another Peeg handed over.', () => importCar()],
  ['Trouble codes', 'code', 'obd obd2 obdii check engine light cel codes dtc', 'Look up a check-engine code and turn it into a troubleshooting chart.', () => openCodes()],
  ['Manuals', 'manual', 'service manual upload install lemon', 'Add or remove service manuals.', openManuals],
  ['Car settings', 'car', 'vin mileage odometer engine sharing share settings rockauto partsgeek template', 'Year, engine, VIN, mileage, manuals, catalogs and sharing.', () => showProps('car'), 'car'],
  ['Paint & colors', 'paint', 'paint color colour vinyl interior', 'Body paint, vinyl top, interior and single panels.', () => showProps('paint')],
  ['Activity', 'clock', 'who changed what recent', 'Who added, changed or deleted what on this car.', openActivity],
  ['Trash', 'trash', 'deleted restore undo bin', 'Deleted things, kept 30 days.', openTrash, 'trash'],
  ['Add a car', 'plus', 'new car', 'Put another car in your garage.', openAddCar],
  ['Calendar feed', 'clock', 'calendar ical ics google apple outlook subscribe due dates', 'Due dates, project targets and deliveries in your phone\'s calendar.', () => openCalendar()],
  ['Notifications', 'bell', 'discord reminders alerts fuel thread', 'Maintenance reminders and fuel logging on Discord.', () => openNotify()],
  ['Accounts', 'people', 'users people roles groups invites sign-in log backups admin site', 'People, roles, invites, sign-ins and backups.', () => manageAccounts(), null, () => me?.admin],
  ['Package tracking keys', 'truck', 'ups fedex ship24 tracking keys carrier api package admin', "The site's UPS and FedEx keys for live package status.", () => manageAccounts('tracking'), null, () => me?.admin],
  ['Peeg Wrapped', 'wrapped', 'wrapped year review', 'Your year in the garage.', () => openWrapped(wrappedYear()), null, () => !!wrappedYear()],
  ['Fun stuff', 'cards', 'blackjack funnybucks games', 'Blackjack for funnybucks (play money).', openFun, null, canBlackjack],
  ['Keyboard shortcuts', 'key', 'keys hotkeys help', 'Every key Peeg knows.', showShortcuts],
];

/** how well `q` fits: 0 = the name starts with it, 1 = a word of the name does, 2 = every word is in the name or keywords; -1 = no */
function fit(label, kw, q) {
  if (!q) return 2;
  const l = label.toLowerCase();
  if (l.startsWith(q)) return 0;
  if (l.split(/[^a-z0-9]+/).some(w => w.startsWith(q))) return 1;
  const hay = l + ' ' + kw;
  return q.split(/\s+/).every(w => hay.includes(w)) ? 2 : -1;
}
const rank = (xs, q, max) => xs.map(x => [fit(x.title, x.kw || '', q), x]).filter(([s]) => s >= 0).sort((a, b) => a[0] - b[0]).slice(0, max).map(([s, x]) => ({ ...x, fit: s }));
const para = (s) => s ? `<p>${esc(s)}</p>` : '';

function pageItem([label, icon, kw, desc, go, live]) {
  const title = label === 'Peeg Wrapped' ? `Peeg Wrapped ${wrappedYear()}` : label;
  return { icon, title, kw, sub: '', kind: 'Page', go, rk: { k: 'page', id: label },
    prev: () => { let l = ''; try { l = live && car && ws ? LIVE[live]() : ''; } catch { /* nothing to say */ } return para(desc) + (l ? `<p class="sl-live">${esc(l)}</p>` : ''); } };
}
export const pageItems = () => PAGES().filter(p => !p[6] || p[6]()).map(pageItem);
export const pageByLabel = (label) => pageItems().find(p => p.rk.id === label);

export function projectItem(p) {
  const st = p.status === 'idea' ? 'Idea' : stName(p.status);
  return { icon: 'projects', title: p.title || '(untitled project)', sub: `Project · ${st}`, kind: 'Project', go: () => openProject(p.id), rk: { k: 'project', id: p.id, car: car.id },
    prev: () => para(p.goal) + `<dl>${[['Status', st], ['Priority', p.priority], ['Target', p.target], ['Budget', p.budget]].filter(r => r[1]).map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` };
}
export function checklistItem(c) {
  const diag = c.kind === 'diag', s = ckSum(c);
  return { icon: diag ? 'diag' : 'checklists', title: c.title || '(untitled)', sub: `${diag ? 'Troubleshooting' : 'Checklist'} · ${s.text}`, kind: diag ? 'Troubleshooting chart' : 'Checklist',
    go: () => openChecklist(c.id), rk: { k: 'checklist', id: c.id, car: car.id },
    prev: () => diag ? para(c.symptom) + `<p class="sl-live">${esc(s.text)}</p>`
      : `<ul class="sl-steps">${(c.items || []).slice(0, 12).map(i => `<li class="${i.done ? 'done' : ''}">${esc(i.text)}</li>`).join('')}</ul>${(c.items || []).length > 12 ? `<p class="faint">+ ${c.items.length - 12} more</p>` : ''}` };
}
export function carItem(c) {
  return { icon: 'car', title: c.name, kw: [c.nickname, c.make, c.model, c.year].join(' ').toLowerCase(), sub: 'Switch to this car', kind: 'Car', go: () => switchCar(c.id), rk: { k: 'car', id: c.id },
    prev: () => `<dl>${[['Car', [c.year, c.make, c.model, c.trim].filter(Boolean).join(' ')], ['Engine', c.engine], ['Mileage', c.mileage ? Number(c.mileage).toLocaleString() + ' mi' : ''], ['Owner', c.role === 'owner' ? 'You' : c.owner]].filter(r => r[1]).map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` };
}

/** Spotlight groups for `q` (lower case, may be empty) */
export function gotoGroups(q) {
  q = q.trim().toLowerCase();
  const out = [['Go to', rank(pageItems(), q, q ? 6 : 99)]];
  if (!q) return out;
  out.push(['Projects', rank((ws?.projects || []).map(projectItem), q, 4)], ['Checklists', rank((ws?.checklists || []).map(checklistItem), q, 4)],
    ['Cars', rank((garage?.cars || []).filter(c => c.id !== car?.id).map(carItem), q, 4)]);
  return out;
}
