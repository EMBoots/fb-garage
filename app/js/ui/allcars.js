// allcars: every car on one page (owner request 57): what's due, what to buy, what's on the way and what's being worked on. The server
// puts it together (overview.py, GET /api/overview). A click opens that car on the page the line is about.
import { $, $$, api, car, esc, fmtMoney, garage, ic, openTab, state, switchCar } from '../main.js';
import { openGlovebox } from './glovebox.js';
import { fmtDate, openHistory } from './history.js';
import { openMaint } from './maint.js';
import { openProject, openProjects } from './projects.js';
import { openShopping } from './shopping.js';
import { openStoreRun } from './storerun.js';

const AC = { data: null, at: 0, err: '', busy: false };
const FRESH = 8000;

export function openAllCars() { AC.at = 0; openTab({ id: 'cars', type: 'cars', title: 'All cars' }); }
/** something was bought on a store run: ask the server again next time */
export const staleAllCars = () => { AC.at = 0; };

async function load(el, t) {
  if (AC.busy || Date.now() - AC.at < FRESH) return;
  AC.busy = true;
  try { AC.data = (await api('/api/overview')).cars; AC.err = ''; } catch (e) { AC.err = e.message; }
  AC.busy = false;
  AC.at = Date.now();
  if (state.active === t.id && el.isConnected && $('.ovc', el)) renderAllCars(el, t);
}

/** open a car (if it isn't already) and then a page of it */
async function go(id, then) {
  if (car?.id !== id) await switchCar(id);
  then?.();
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const MORE = 5;

function sect(c, key, icon, title, extra, rows, none) {
  return `<section class="ovc-sec"><button class="ovc-h" data-car="${esc(c.id)}" data-go="${key}">${ic(icon)}<span>${title}</span>${extra ? `<span class="ovc-x">${extra}</span>` : ''}</button>
    ${rows.length ? rows.slice(0, MORE).join('') + (rows.length > MORE ? `<button class="ovc-more" data-car="${esc(c.id)}" data-go="${key}">${rows.length - MORE} more</button>` : '') : `<div class="small faint ovc-none">${none}</div>`}</section>`;
}
const row = (c, go, id, what, right = '', cls = '') => `<button class="ovc-row" data-car="${esc(c.id)}" data-go="${go}" data-id="${esc(id || '')}"><span class="ovc-w">${esc(what)}</span>${right ? `<span class="ovc-r ${cls}">${esc(right)}</span>` : ''}</button>`;

function card(c) {
  const late = c.due.filter(d => d.st === 'overdue').length;
  const work = [...c.jobs.filter(j => j.status === 'in-progress').map(j => row(c, 'job', j.id, j.title, 'Job in progress')),
    ...c.projects.map(p => row(c, 'project', p.id, p.title, p.target ? `${p.status} · by ${fmtDate(p.target)}` : p.status)),
    ...c.jobs.filter(j => j.status === 'planned').map(j => row(c, 'job', j.id, j.title, j.date ? `Planned for ${fmtDate(j.date)}` : 'Planned'))];
  const paint = garage.cars.find(x => x.id === c.id)?.paint?.body || '#888';
  return `<article class="ovc-card${c.id === car?.id ? ' cur' : ''}">
    <header><span class="swatch" style="background:${esc(paint)}"></span><b>${esc(c.name)}</b>${c.nickname ? `<span class="faint">“${esc(c.nickname)}”</span>` : ''}<span class="spacer"></span>
      <span class="small faint">${[c.mileage != null ? `${c.mileage.toLocaleString()} mi` : '', c.role === 'view' ? 'view only' : c.role === 'edit' ? 'shared with you' : ''].filter(Boolean).join(' · ')}</span>
      ${c.id === car?.id ? '<span class="badge">open now</span>' : `<button class="btn sm" data-car="${esc(c.id)}" data-go="open">Open</button>`}</header>
    ${sect(c, 'maint', 'maint', 'Due', late ? `<span class="bad">${late} overdue</span>` : '', c.due.map(d => row(c, d.paper ? 'glovebox' : 'maint', d.id, d.title, d.text, d.st === 'overdue' ? 'bad' : 'warn')), 'Nothing due')}
    ${sect(c, 'shopping', 'shopping', 'To buy', c.buy.length ? `${c.buy.length}${c.est ? `, about ${fmtMoney(c.est)}` : ''}` : '', c.buy.map(s => row(c, 'item', s.id, s.name || '(unnamed)', [s.qty > 1 ? `× ${s.qty}` : '', s.price].filter(Boolean).join(' · '))), 'Nothing to buy')}
    ${c.way.length ? sect(c, 'orders', 'truck', 'On the way', '', c.way.map(o => row(c, o.id ? 'order' : 'item', o.id || o.item, o.id ? `${o.title}: ${o.what || plural(o.n, 'part')}` : o.title, o.eta ? `due ${fmtDate(o.eta)}` : o.text || (o.id ? (o.shipped ? 'shipped' : 'ordered') : `ordered${o.what ? ` · ${o.what}` : ''}`)))) : ''}
    ${sect(c, 'projects', 'projects', 'Work', '', work, 'No open projects or jobs')}
  </article>`;
}

export function renderAllCars(el, t) {
  load(el, t);
  const cars = AC.data, sum = (f) => cars.reduce((a, c) => a + f(c), 0);
  const est = cars ? sum(c => c.est) : 0;
  el.innerHTML = `<div class="hist ovc">
    <h1>All cars</h1>
    ${!cars ? `<p class="faint">${AC.err ? esc('Couldn’t load it: ' + AC.err) : 'Loading…'}</p>` : `
    <div class="shop-summary">
      <div class="stat"><b>${sum(c => c.due.length)}</b><span>due</span></div>
      <div class="stat"><b>${sum(c => c.buy.length)}</b><span>to buy${est ? `, about ${fmtMoney(est)}` : ''}</span></div>
      <div class="stat"><b>${sum(c => c.way.length)}</b><span>on the way</span></div>
      <div class="stat"><b>${sum(c => c.projects.filter(p => p.like === 'active').length + c.jobs.filter(j => j.status === 'in-progress').length)}</b><span>in progress</span></div>
    </div>
    ${AC.err ? `<p class="small faint">Couldn’t refresh (${esc(AC.err)}). This is what it was before.</p>` : ''}
    <div class="filters"><button class="btn sm primary" data-a="run" title="Everything to buy across your cars, by store, with big checkboxes">${ic('shopping')}Store run</button></div>
    <div class="ovc-grid">${cars.map(card).join('')}</div>`}
  </div>`;
  const run = $('[data-a=run]', el);
  if (run) run.onclick = () => openStoreRun();
  const GO = { open: () => {}, maint: openMaint, glovebox: () => openGlovebox(), shopping: () => openShopping({ view: 'list' }), item: (id) => openShopping({ view: 'list', flash: id }),
    orders: () => openShopping({ view: 'orders' }), order: (id) => openShopping({ view: 'orders', order: id }), projects: openProjects, project: (id) => openProject(id), job: (id) => openHistory({ focus: id }) };
  $$('[data-go]', el).forEach(b => (b.onclick = () => go(b.dataset.car, () => GO[b.dataset.go]?.(b.dataset.id))));
}
