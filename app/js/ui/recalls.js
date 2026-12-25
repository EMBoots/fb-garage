// recalls: split out of main.js (owner request 38); shared helpers and state come from main.js
import { rankParts } from '../parts.js';
import { $, $$, api, canEdit, car, carChanged, carParts, chip, esc, extLink, h, me, openTab, pname, redrawDoc, selectPart, state, toast, ws } from '../main.js';
import { fmtDate, openHistory } from './history.js';

// ---------------------------------------------------------------- Safety recalls (NHTSA, owner request 37)
// The server asks NHTSA for the recalls on the car's year / make / model (GET /api/cars/<id>/recalls, cached a day). What
// people decide about each one lives on the car record: car.recalls = { <campaign>: { st: 'done' | 'na', at, by, entry } }.
// State is module-level (open tabs are saved to localStorage, so it can't live on the tab).
export const RECALLS = { car: null, key: '', data: null, err: '', loading: false };
const RC_ST = { open: 'Open', done: 'Fixed', na: "Doesn't apply" };
export function recallKey() { return [car.year, car.make, car.model].map(v => String(v ?? '').trim().toLowerCase()).join('|'); }
export async function loadRecalls(force = false) {
  const id = car.id, key = recallKey();
  if (!force && RECALLS.car === id && RECALLS.key === key && (RECALLS.data || RECALLS.loading)) return;
  Object.assign(RECALLS, { car: id, key, data: null, err: '', loading: true });
  let data = null, err = '';
  try { data = await api(`/api/cars/${encodeURIComponent(id)}/recalls`); }
  catch (e) { err = e.message; }
  if (RECALLS.car !== id || RECALLS.key !== key) return;   // another car was opened meanwhile: its own answer is on the way
  Object.assign(RECALLS, { data, err, loading: false });
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur?.type === 'recalls') redrawDoc(cur);
}
function recallState(r) { return car.recalls?.[r.id]?.st || 'open'; }
export function openRecallCount() { return RECALLS.car === car?.id && RECALLS.data ? RECALLS.data.recalls.filter(r => recallState(r) === 'open').length : null; }
export function openRecalls() { openTab({ id: 'recalls', type: 'recalls', title: 'Recalls' }); }
export function setRecall(r, st, extra = {}) {
  if (!canEdit()) return toast(`View only: changes to ${car.name} aren't saved`);
  car.recalls = { ...(car.recalls || {}) };
  if (st === 'open') delete car.recalls[r.id];
  else car.recalls[r.id] = { st, at: new Date().toISOString(), by: me.user, ...extra };
  carChanged();
  const cur = state.tabs.find(t => t.id === state.active);
  if (cur?.type === 'recalls') redrawDoc(cur);
}
const rcTitle = (c) => String(c || 'Recall').toLowerCase().replace(/\s*:\s*/g, ' › ').replace(/^./, m => m.toUpperCase());
function recallPart(r) { return rankParts(carParts(), { type: r.component.replace(/[:,]/g, ' '), text: r.summary }, pname, 1)[0] || null; }
export function renderRecalls(el, t) {
  loadRecalls();
  const ro = !canEdit();
  const list = RECALLS.data?.recalls || [];
  const q = RECALLS.data?.query;
  const n = (st) => list.filter(r => recallState(r) === st).length;
  const vin = /^[A-HJ-NPR-Z0-9]{17}$/i.test(String(car.vin || '').trim()) ? String(car.vin).trim().toUpperCase() : '';
  el.innerHTML = `<div class="hist recalls">
    <h1>Safety recalls<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small">Recalls NHTSA lists for every <b>${esc(q ? `${q.year} ${q.make} ${q.model}` : `${car.year ?? ''} ${car.make ?? ''} ${car.model ?? ''}`)}</b>. Not all of them may cover this exact car (engine, build plant, build dates), and some may already be done.
      ${vin ? `To see which are still open on this VIN, <a href="${extLink('https://www.nhtsa.gov/recalls?vin=' + vin)}" target="_blank" rel="noopener">check ${esc(vin)} on nhtsa.gov ↗</a> or ask a dealer. Recall repairs are free at a dealer.` : 'Add the VIN in Car settings to check which are still open on this car at nhtsa.gov. Recall repairs are free at a dealer.'}</p>
    ${RECALLS.loading ? '<p><span class="spinner"></span> Asking NHTSA…</p>' : RECALLS.err ? `<p class="small" style="color:var(--red)">${esc(RECALLS.err)}</p><button class="btn sm" id="rc-retry">Try again</button>` : `
    <div class="shop-summary">
      <div class="stat ${n('open') ? 'mt-warn' : ''}"><b>${n('open')}</b><span>open</span></div>
      <div class="stat"><b>${n('done')}</b><span>fixed</span></div>
      <div class="stat"><b>${n('na')}</b><span>don't apply</span></div>
      <div class="stat"><b>${list.length}</b><span>listed by NHTSA</span></div>
    </div>
    ${list.length ? list.map(r => {
      const st = recallState(r), d = car.recalls?.[r.id], part = recallPart(r);
      return `<div class="rc-card st-${esc(st)}" data-id="${esc(r.id)}">
        <div class="rc-h"><b>${esc(rcTitle(r.component))}</b><span class="mt-st st-${st === 'open' ? 'soon' : 'ok'}">${esc(RC_ST[st])}</span>
          ${r.parkIt ? '<span class="badge rc-warn">Don\'t drive</span>' : ''}${r.parkOutside ? '<span class="badge rc-warn">Park outside</span>' : ''}</div>
        <div class="small faint">Campaign ${esc(r.id)}${r.date ? ' · ' + esc(fmtDate(r.date)) : ''}${r.maker ? ' · ' + esc(r.maker) : ''}${part ? ` · <a href="#" class="chip-x part" data-p="${esc(part)}" style="padding-right:7px">${esc(pname(part))}</a>` : ''}</div>
        ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
        ${r.consequence ? `<p><b>Risk:</b> ${esc(r.consequence)}</p>` : ''}
        ${r.remedy ? `<p><b>Fix:</b> ${esc(r.remedy)}</p>` : ''}
        ${d ? `<div class="small faint">${esc(RC_ST[st])} · marked by ${esc(d.by || '')}${d.at ? ' on ' + esc(fmtDate(d.at.slice(0, 10))) : ''}${d.entry && ws.historySorted().some(e => e.id === d.entry) ? ' · <a href="#" data-a="hist">in history ›</a>' : ''}</div>` : ''}
        ${ro ? '' : `<div class="row" style="margin-top:6px">${st === 'open' ? `<button class="btn sm primary" data-a="log">Log the fix</button><button class="btn sm" data-a="done">Mark fixed</button><button class="btn sm" data-a="na">Doesn't apply</button>` : '<button class="btn sm" data-a="open">Reopen</button>'}</div>`}
      </div>`;
    }).join('') : '<p class="faint">NHTSA lists no recalls for this year, make and model.</p>'}
    <div class="row" style="margin-top:10px"><button class="btn sm" id="rc-retry">Check again</button></div>`}
  </div>`;
  const retry = $('#rc-retry', el);
  if (retry) retry.onclick = () => { loadRecalls(true); renderRecalls(el, t); };
  $$('.rc-card', el).forEach(c => {
    const r = list.find(x => x.id === c.dataset.id);
    const b = (a) => $(`[data-a=${a}]`, c);
    $('[data-p]', c)?.addEventListener('click', (e) => { e.preventDefault(); selectPart(e.currentTarget.dataset.p, { focus: true }); });
    if (b('done')) b('done').onclick = () => setRecall(r, 'done');
    if (b('na')) b('na').onclick = () => setRecall(r, 'na');
    if (b('open')) b('open').onclick = () => setRecall(r, 'open');
    if (b('hist')) b('hist').onclick = (e) => { e.preventDefault(); openHistory({ focus: car.recalls[r.id].entry }); };
    if (b('log')) b('log').onclick = () => {
      const part = recallPart(r);
      openHistory({ draft: { title: `Recall ${r.id}: ${r.component.split(':')[0].toLowerCase()}`, kind: 'repair', parts: part ? [part] : [], mileage: car.mileage || '',
        notes: [r.summary, r.remedy && 'Fix: ' + r.remedy].filter(Boolean).join('\n\n'), recall: r.id } });
    };
  });
}
