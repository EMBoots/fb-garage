// wrapped: Peeg Wrapped (owner request 45), a year in the garage told as full-screen story cards, like Spotify Wrapped.
// The numbers come from /api/wrapped (wrapped.py); it's out in December and January from 2027 (`me.wrapped` = that year), admins can
// preview any year. Tap / click or the arrow keys move through it; the last card is a summary you can copy.
import { $, $$, api, esc, fmtMoney, me, toast } from '../main.js';
import { PART_BY_ID, partName } from '../parts.js';

const WR = { el: null, i: 0, cards: [], key: null };
const n0 = (v) => Math.round(v || 0).toLocaleString();
const money0 = (v) => '$' + Math.round(v || 0).toLocaleString();
const hour12 = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;

/** the account menu item (null when nothing's out) */
export function wrappedYear() { return me?.wrapped || null; }

/** a one-time note when this year's Wrapped comes out */
export function wrappedNudge() {
  const y = wrappedYear();
  if (!y || localStorage.getItem('garage:wrappedSeen:' + y)) return;
  toast(`Your Peeg Wrapped ${y} is here`, { label: 'Open it', go: () => openWrapped(y) });
}

export async function openWrapped(year, preview = false) {
  year = +year || wrappedYear();
  if (!year) return toast('Peeg Wrapped comes out in December');
  let s;
  try { s = await api(`/api/wrapped?year=${year}&tz=${new Date().getTimezoneOffset()}${preview ? '&preview=1' : ''}`); }
  catch (e) { return toast(e.message || 'Couldn\'t load Peeg Wrapped'); }
  localStorage.setItem('garage:wrappedSeen:' + year, '1');
  WR.cards = cards(s);
  WR.i = 0;
  WR.s = s;
  close();
  WR.el = document.createElement('div');
  WR.el.className = 'wr';
  WR.el.innerHTML = `<div class="wr-bars">${WR.cards.map(() => '<i><b></b></i>').join('')}</div>
    <button class="wr-x" title="Close (Esc)">✕</button><div class="wr-stage"></div>
    <button class="wr-nav prev" title="Back">‹</button><button class="wr-nav next" title="Next">›</button>`;
  document.body.append(WR.el);
  $('.wr-x', WR.el).onclick = close;
  $('.wr-nav.prev', WR.el).onclick = (e) => { e.stopPropagation(); step(-1); };
  $('.wr-nav.next', WR.el).onclick = (e) => { e.stopPropagation(); step(1); };
  $('.wr-stage', WR.el).onclick = (e) => { if (e.target.closest('button, a')) return; step(e.clientX < innerWidth * 0.3 ? -1 : 1); };
  WR.key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') step(-1);
  };
  document.addEventListener('keydown', WR.key, true);
  show();
}

function close() {
  if (WR.key) document.removeEventListener('keydown', WR.key, true);
  WR.key = null;
  WR.el?.remove();
  WR.el = null;
}
function step(d) {
  const i = WR.i + d;
  if (i < 0) return;
  if (i >= WR.cards.length) return close();
  WR.i = i;
  show();
}
function show() {
  const c = WR.cards[WR.i];
  $$('.wr-bars i', WR.el).forEach((b, i) => b.className = i < WR.i ? 'done' : i === WR.i ? 'on' : '');
  const st = $('.wr-stage', WR.el);
  st.className = `wr-stage wr-${c.tone || 'a'}`;
  st.innerHTML = `<div class="wr-card">${c.html}</div>`;
  $('.wr-nav.prev', WR.el).disabled = WR.i === 0;
  c.bind?.(st);
}

const big = (v, label) => `<div class="wr-big"><b>${v}</b><span>${label}</span></div>`;
const kicker = (t) => `<div class="wr-k">${esc(t)}</div>`;
const pnm = (id) => PART_BY_ID[id] ? partName(PART_BY_ID[id], {}) : id;

function cards(s) {
  const out = [];
  const y = s.year;
  out.push({ tone: 'a', html: `<img class="wr-logo" src="/icons/logo-128.png" alt="">${kicker('Peeg Wrapped')}<h1>${y}</h1>
    <p>Your year in the garage${me?.user ? ', ' + esc(me.user) : ''}. ${s.cars} car${s.cars === 1 ? '' : 's'}, a lot of grease.</p><p class="wr-hint">Tap to keep going</p>` });
  if (s.jobs) out.push({ tone: 'b', html: `${kicker('The work')}${big(n0(s.jobs), `job${s.jobs === 1 ? '' : 's'} done`)}
    ${s.diy + s.shopJobs ? `<div class="wr-split"><i style="flex:${s.diy || 0.001}"><span>${s.diy} yourself</span></i><i style="flex:${s.shopJobs || 0.001}"><span>${s.shopJobs} at a shop</span></i></div>` : ''}
    <p>${s.diy > s.shopJobs ? 'Mostly you with the wrenches. Respect.' : s.shopJobs > s.diy ? 'The pros got plenty of your business this year.' : 'A fair split between you and the shop.'}</p>
    ${s.jobCost ? `<p class="wr-small">${money0(s.jobCost)} on the jobs you paid for.</p>` : ''}` });
  if (s.topParts.length || s.topCar) out.push({ tone: 'c', html: `${kicker('Most worked on')}
    ${s.topParts.length ? `<ol class="wr-list">${s.topParts.map(([id, n]) => `<li><b>${esc(pnm(id))}</b><span>${n} time${n === 1 ? '' : 's'}</span></li>`).join('')}</ol>` : ''}
    ${s.topCar ? `<p>Busiest car: <span class="wr-car"><i style="background:${esc(/^#[0-9a-f]{3,8}$/i.test(s.topCar.paint || '') ? s.topCar.paint : '#888')}"></i>${esc(s.topCar.name)}</span>${s.topCar.jobs ? `, ${s.topCar.jobs} job${s.topCar.jobs === 1 ? '' : 's'}` : ''}${s.topCar.miles ? `, ${n0(s.topCar.miles)} mi` : ''}.</p>` : ''}` });
  if (s.miles || s.fills) out.push({ tone: 'b', html: `${kicker('On the road')}${s.miles ? big(n0(s.miles), 'miles logged') : big(n0(s.fills), 'fill-ups')}
    ${s.fills ? `<div class="wr-row">${big(n0(s.gallons), 'gallons')}${big(money0(s.fuelCost), 'on gas')}${s.fills && s.miles ? big(n0(s.fills), 'fill-ups') : ''}</div>` : ''}
    ${s.bestMpg ? `<p>Best tank: <b>${s.bestMpg.mpg} mpg</b> in the ${esc(s.bestMpg.car)}.</p>` : ''}` });
  if (s.bought) out.push({ tone: 'c', html: `${kicker('Shopping')}${big(n0(s.bought), `thing${s.bought === 1 ? '' : 's'} bought`)}
    <div class="wr-row">${big(money0(s.spend), 'spent')}${s.tools ? big(n0(s.tools), `new tool${s.tools === 1 ? '' : 's'}`) : ''}</div>
    ${s.topStore ? `<p>Favourite store: <b>${esc(s.topStore)}</b>.</p>` : ''}
    ${s.biggest ? `<p class="wr-small">Biggest buy: ${esc(s.biggest.name)} (${fmtMoney(s.biggest.cost)}).</p>` : ''}` });
  if (s.projectsDone || s.found.length) out.push({ tone: 'a', html: `${kicker('Finished')}
    ${s.projectsDone ? `${big(n0(s.projectsDone), `project${s.projectsDone === 1 ? '' : 's'} done`)}<ol class="wr-list">${s.projects.slice(0, 5).map(p => `<li><b>${esc(p.title)}</b><span>${esc(p.car)}</span></li>`).join('')}</ol>` : ''}
    ${s.found.length ? `<p>Problems tracked down:</p><ol class="wr-list">${s.found.map(f => `<li><b>${esc(f.cause)}</b><span>${esc(f.symptom)}</span></li>`).join('')}</ol>` : ''}` });
  if (s.notes || s.checklists || s.photos) out.push({ tone: 'b', html: `${kicker('Written down')}
    <div class="wr-row">${s.notes ? big(n0(s.notes), `note${s.notes === 1 ? '' : 's'}`) : ''}${s.checklists ? big(n0(s.checklists), `checklist${s.checklists === 1 ? '' : 's'}`) : ''}${s.photos ? big(n0(s.photos), `photo${s.photos === 1 ? '' : 's'}`) : ''}</div>
    ${s.steps ? `<p>${n0(s.steps)} checklist step${s.steps === 1 ? '' : 's'} ticked off.</p>` : ''}` });
  if (s.saves) {
    const mx = Math.max(...s.months, 1);
    out.push({ tone: 'c', html: `${kicker('When you wrenched')}${s.busyMonth ? big(esc(s.busyMonth), 'your busiest month') : ''}
      <div class="wr-months">${s.months.map((v, i) => `<i title="${v}" style="height:${Math.max(4, v / mx * 100)}%" class="${v === mx ? 'top' : ''}"><span>${'JFMAMJJASOND'[i]}</span></i>`).join('')}</div>
      <p>${s.busyDay ? `${esc(s.busyDay)}s were your day` : ''}${s.busyHour != null ? `, usually around ${hour12(s.busyHour)}` : ''}.</p>
      ${s.latest ? `<p class="wr-small">Latest one: ${esc(s.latest.time)}${s.latest.what ? `, “${esc(s.latest.what)}”` : ''}. Go to bed.</p>` : ''}` });
  }
  out.push({ tone: 'p', html: `${kicker('Your garage personality')}<h2>${esc(s.persona.name)}</h2><p>${esc(s.persona.line)}</p>` });
  const lines = summary(s);
  out.push({ tone: 'a', html: `${kicker(`Peeg Wrapped ${y}`)}<div class="wr-sum">${lines.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
    <div class="wr-btns"><button class="btn primary" data-a="copy">Copy it</button><button class="btn" data-a="again">Watch again</button></div>`,
    bind: (st) => {
      $('[data-a=copy]', st).onclick = async () => {
        const txt = `My Peeg Wrapped ${y}\n${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}`;
        try { await navigator.clipboard.writeText(txt); toast('Copied'); } catch { toast('Couldn\'t copy'); }
      };
      $('[data-a=again]', st).onclick = () => { WR.i = 0; show(); };
    } });
  return out;
}

function summary(s) {
  return [
    ['Personality', s.persona.name],
    s.jobs && ['Jobs done', `${n0(s.jobs)} (${s.diy} yourself)`],
    s.topParts[0] && ['Most worked on', pnm(s.topParts[0][0])],
    s.miles && ['Miles', n0(s.miles)],
    s.bestMpg && ['Best tank', `${s.bestMpg.mpg} mpg`],
    s.bought && ['Things bought', n0(s.bought)],
    s.projectsDone && ['Projects finished', n0(s.projectsDone)],
    s.busyMonth && ['Busiest month', s.busyMonth],
    s.total && ['Spent on the cars', money0(s.total)],
  ].filter(Boolean);
}

