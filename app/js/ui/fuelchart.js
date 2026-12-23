// fuelchart: MPG and gas price over time on the Fuel page, and "MPG is well below normal" (owner request 57). One line per chart, drawn as
// SVG at the size of its box; hover, tap or the arrow keys read a point. Every number is also in the fill-up table under the charts.
import { esc } from '../main.js';
import { fmtDate } from './history.js';

const DAY = 864e5;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const LOW_MPG = 0.85;
/** what a tank usually gets: the middle of up to 12 tanks before the last two (all of them while there are fewer than six) */
const usualOf = (t) => median(t.length < 6 ? t : t.slice(-14, -2));
/** the last two full tanks against the usual one: { now, usual, pct } when they're 15 % or more
 *  under it, else null. rows = fuelRows() */
export function mpgDrop(rows) {
  const t = rows.filter(r => r.mpg > 0).map(r => r.mpg);
  if (t.length < 6) return null;
  const now = (t.at(-1) + t.at(-2)) / 2, usual = usualOf(t);
  return now < usual * LOW_MPG ? { now, usual, pct: Math.round((1 - now / usual) * 100) } : null;
}

/** round steps for an axis from lo to hi: about n of them */
function ticks(lo, hi, n = 4) {
  const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw) || raw, out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}
/** month labels that fit */
function months(t0, t1, w) {
  const out = [], d = new Date(t0), span = (t1 - t0) / (30.4 * DAY), every = [1, 2, 3, 6, 12, 24].find(k => span / k <= w / 62) || 24;
  d.setDate(1); d.setHours(12, 0, 0, 0);
  for (let g = 0; g < 400 && d <= t1; g++, d.setMonth(d.getMonth() + 1)) {
    if (d >= t0 && (d.getFullYear() * 12 + d.getMonth()) % every === 0) out.push([+d, d.toLocaleDateString(undefined, d.getMonth() === 0 || every >= 12 ? { month: 'short', year: '2-digit' } : { month: 'short' })]);
  }
  return out;
}

/** pts = [{ date, v, sub }] oldest first; o = { title, fmt(v), tick(v), ref?: { v, name } } */
function chart(box, pts, o) {
  const W = Math.max(240, box.clientWidth), H = 170, L = 38, R = o.ref ? 74 : 14, T = 18, B = 22;
  const ts = pts.map(p => +new Date(p.date + 'T12:00:00')), vs = [...pts.map(p => p.v), ...(o.ref ? [o.ref.v] : [])];
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || hi * 0.1 || 1) * 0.12, ys = ticks(Math.max(0, lo - pad), hi + pad);
  const y0 = ys[0], y1 = ys.at(-1), t0 = ts[0], t1 = ts.at(-1) > t0 ? ts.at(-1) : t0 + DAY;
  const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), Y = (v) => T + (y1 - v) / (y1 - y0) * (H - T - B);
  const xy = pts.map((p, i) => [X(ts[i]), Y(p.v)]), end = xy.at(-1);
  const gap = xy.length > 1 ? (W - L - R) / (xy.length - 1) : 99, below = o.ref && end[1] < Y(o.ref.v) ? false : !!o.ref;
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" tabindex="0" aria-label="${esc(`${o.title}: ${pts.length} points, last ${o.fmt(pts.at(-1).v)}. Use the arrow keys to read them.`)}">
    ${ys.map(v => `<line class="fch-grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="fch-ax" x="${L - 6}" y="${Y(v) + 3.5}" text-anchor="end">${esc(o.tick(v))}</text>`).join('')}
    ${months(t0, t1, W - L - R).map(([t, s]) => `<text class="fch-ax" x="${X(t)}" y="${H - 6}" text-anchor="middle">${esc(s)}</text>`).join('')}
    ${o.ref ? `<line class="fch-ref" x1="${L}" x2="${W - R}" y1="${Y(o.ref.v)}" y2="${Y(o.ref.v)}"/><text class="fch-lb" x="${W - R + 6}" y="${Y(o.ref.v) + 3.5}">${esc(`${o.ref.name} ${o.tick(o.ref.v)}`)}</text>` : ''}
    <line class="fch-cross" y1="${T}" y2="${H - B}" x1="0" x2="0" visibility="hidden"/>
    <polyline class="fch-line" points="${xy.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}"/>
    ${xy.map((p, i) => (gap >= 14 || i === xy.length - 1 ? `<circle class="fch-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4"/>` : '')).join('')}
    <text class="fch-end" x="${Math.min(end[0], W - 4)}" y="${end[1] + (below ? 17 : -9)}" text-anchor="${o.ref ? 'middle' : 'end'}">${esc(o.fmt(pts.at(-1).v))}</text>
    <circle class="fch-dot fch-on" r="5.5" visibility="hidden"/>
  </svg><div class="fch-tip hidden"><b></b><span></span></div>`;
  const svg = box.querySelector('svg'), cross = box.querySelector('.fch-cross'), on = box.querySelector('.fch-on'), tip = box.querySelector('.fch-tip');
  let at = -1;
  const show = (i) => {
    at = i;
    const off = i < 0;
    cross.setAttribute('visibility', off ? 'hidden' : 'visible');
    on.setAttribute('visibility', off ? 'hidden' : 'visible');
    tip.classList.toggle('hidden', off);
    if (off) return;
    const [x, y] = xy[i];
    cross.setAttribute('x1', x); cross.setAttribute('x2', x);
    on.setAttribute('cx', x); on.setAttribute('cy', y);
    tip.querySelector('b').textContent = o.fmt(pts[i].v);
    tip.querySelector('span').textContent = [fmtDate(pts[i].date), pts[i].sub].filter(Boolean).join(' · ');
    const w = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(W - w, x > W / 2 ? x - w - 10 : x + 10)) + 'px';
    tip.style.top = Math.max(0, Math.min(H - tip.offsetHeight, y - 14)) + 'px';
  };
  svg.onpointermove = svg.onpointerdown = (e) => {
    const x = e.clientX - svg.getBoundingClientRect().left;
    show(xy.reduce((b, p, i) => (Math.abs(p[0] - x) < Math.abs(xy[b][0] - x) ? i : b), 0));
  };
  svg.onpointerleave = () => show(-1);
  svg.onfocus = () => { if (at < 0 && svg.matches(':focus-visible')) show(xy.length - 1); };
  svg.onblur = () => show(-1);
  svg.onkeydown = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); show(Math.max(0, Math.min(xy.length - 1, (at < 0 ? xy.length - 1 - d : at) + d))); }
  };
}

const MAX = 60;
const okDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T12:00:00'));
/** the two charts as [{ title, pts, o }]: only the ones with at least three points */
function charts(rows) {
  const by = (a, b) => a.date.localeCompare(b.date);
  const mpg = rows.filter(r => r.mpg > 0 && okDate(r.x.date)).map(r => ({ date: r.x.date, v: r.mpg, sub: r.mi != null ? `${r.mi.toLocaleString()} mi` : '' })).sort(by).slice(-MAX);
  const ppg = rows.filter(r => r.ppg > 0 && okDate(r.x.date)).map(r => ({ date: r.x.date, v: r.ppg, sub: r.x.station || '' })).sort(by).slice(-MAX);
  const f1 = (v) => v.toFixed(1).replace(/\.0$/, '');
  return [{ pts: mpg, o: { title: 'MPG per tank', fmt: (v) => `${v.toFixed(1)} MPG`, tick: f1, ref: { v: usualOf(mpg.map(p => p.v)), name: 'usual' } } },
    { pts: ppg, o: { title: 'Gas price', fmt: (v) => `$${v.toFixed(2)}`, tick: (v) => `$${v.toFixed(2)}` } }].filter(c => c.pts.length >= 3);
}
export const chartsHtml = (rows) => { const cs = charts(rows); return cs.length ? `<div class="fch-row">${cs.map((c, i) => `<figure class="fch"><figcaption>${esc(c.o.title)}</figcaption><div class="fch-box" data-fc="${i}"></div></figure>`).join('')}</div>` : ''; };
/** draw them into what chartsHtml made, and again when the page gets wider or narrower */
export function drawCharts(el, rows) {
  const cs = charts(rows);
  el.querySelectorAll('[data-fc]').forEach(box => {
    const c = cs[+box.dataset.fc];
    let w = 0;
    new ResizeObserver(() => { if (box.clientWidth && Math.abs(box.clientWidth - w) > 1) { w = box.clientWidth; chart(box, c.pts, c.o); } }).observe(box);
  });
}
