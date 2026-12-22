// codes: trouble-code lookup (owner request 38). Type the codes the scan tool (or the flashing Check Engine light) gave you:
// what each means, the matching pages in the car's manuals, and a troubleshooting chart to start from (obd.js has the data).
import { node } from '../diag.js';
import { FAMILIES, codeQueries, codeTree, lookupCode, obdOne, parseCodes } from '../obd.js';
import { $, $$, canEdit, car, esc, ic, manual, openTab, store, toast, ws } from '../main.js';
import { newTroubleshooting, openChecklist } from './checklists.js';
import { openPage } from './pages.js';

const TC = { hits: new Map() };   // car:code → Promise<[search hits]>

export function openCodes(codes = '') { openTab({ id: 'codes', type: 'codes', title: 'Trouble codes', q: codes }); }

function manualHits(info) {
  const key = car.id + ':' + info.code;
  if (!TC.hits.has(key)) {
    TC.hits.set(key, (async () => {
      if (!manual.keys.length) return [];
      const seen = new Set(), out = [];
      for (const q of codeQueries(info)) {
        for (const x of await manual.search(q).catch(() => [])) {
          const k = x.m + ':' + x.p;
          if (!seen.has(k)) { seen.add(k); out.push(x); }
        }
        if (out.length >= 6) break;
      }
      return out.slice(0, 8);
    })());
  }
  return TC.hits.get(key);
}
/** charts already made for this code on this car */
const chartsFor = (code) => ws.checklists.filter(c => c.kind === 'diag' && (c.codes || []).includes(code));

export function renderCodes(el, t) {
  const old = obdOne(car), recent = store.get('tcRecent:' + car.id, []);
  const codes = parseCodes(t.q || '');
  const infos = codes.map(lookupCode).filter(Boolean);
  el.innerHTML = `<div class="hist codes">
    <h1>Trouble codes<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small faint" style="max-width:820px">${old
      ? `A ${esc(car.year)} ${esc(car.make)} has <b>OBD-I</b>: two-digit codes (12-99). They're usually read by bridging terminals A and B of the
        ALDL connector under the dash with the key on and counting the Check Engine light's flashes (code 12 first means the readout started).
        The manual's diagnostics section has the exact way and the code chart for this car. OBD-II codes like P0300 also work here.`
      : `Type the codes your scan tool shows (P0300, P0171, U0100…). Codes with a 0 or 2 after the letter are generic; P1xxx and other
        maker codes only show their system here: the car's manual has the exact meaning.`}</p>
    <form class="row tc-form" autocomplete="off"><input class="field" name="q" value="${esc(t.q || '')}" placeholder="${old ? 'e.g. 32 44 or P0300' : 'e.g. P0300 P0171'}" style="max-width:320px">
      <button class="btn primary">Look up</button>
      ${recent.length ? `<span class="small faint" style="margin-left:8px">Recent:</span>${recent.map(c => `<button type="button" class="btn sm" data-rc="${esc(c)}">${esc(c)}</button>`).join('')}` : ''}</form>
    ${t.q && !infos.length ? '<p class="small">No codes found in that. A code looks like P0300 (a letter and four characters) or 32 (GM before 1996).</p>' : ''}
    <div class="tc-list">${infos.map(i => {
      const ch = chartsFor(i.code);
      return `<div class="tc-card" data-code="${esc(i.code)}">
      <div class="tc-h"><span class="tc-code">${esc(i.code)}</span><div><div class="tc-mean">${esc(i.meaning)}</div>
        <div class="small faint">${esc(i.system)}${i.kind === 'obd2' ? ` · ${i.generic ? 'generic code' : 'maker-specific code'}` : ''}${i.known ? ` · ${esc(FAMILIES[i.family]?.label || '')}` : ''}${i.kind === 'obd1' && !old ? ' · two-digit codes are GM OBD-I (before 1996)' : ''}</div></div></div>
      <div class="tc-cols">
        <div><div class="small tc-lab">${ic('manual')}In the manuals</div><div class="tc-hits"><span class="spinner"></span></div></div>
        <div><div class="small tc-lab">${ic('diag')}Troubleshooting</div>
          ${ch.map(c => `<div><a href="#" data-ck="${esc(c.id)}">${esc(c.title)}</a></div>`).join('')}
          ${canEdit() ? `<button class="btn sm${ch.length ? '' : ' primary'}" data-a="tree" style="margin-top:4px">${ch.length ? 'Make another chart' : 'Make a troubleshooting chart'}</button>
            <div class="small faint" style="margin-top:4px">${FAMILIES[i.family]?.checks.length || 2} common checks in order, each with its likely cause. Edit it to match the manual.</div>` : ''}</div>
      </div></div>`;
    }).join('')}</div>
  </div>`;
  const f = $('.tc-form', el);
  f.onsubmit = (e) => {
    e.preventDefault();
    t.q = f.q.value.trim();
    const got = parseCodes(t.q);
    if (got.length) store.set('tcRecent:' + car.id, [...new Set([...got, ...recent])].slice(0, 8));
    renderCodes(el, t);
  };
  $$('[data-rc]', el).forEach(b => b.onclick = () => { t.q = b.dataset.rc; renderCodes(el, t); });
  $$('.tc-card', el).forEach(card => {
    const info = infos.find(i => i.code === card.dataset.code);
    const box = $('.tc-hits', card);
    if (!manual.keys.length) box.innerHTML = '<span class="small faint">No manuals linked to this car.</span>';
    else manualHits(info).then(hits => {
      box.innerHTML = hits.length ? hits.map((x, k) => `<a href="#" class="tc-hit" data-k="${k}"><b>${esc(x.title)}</b><span class="small faint">${esc(x.crumbs || '')}</span></a>`).join('')
        : `<span class="small faint">Nothing found for ${esc(info.code)}. Try the manual's diagnostics section (Garage › Manuals, or the Manual browser on the left).</span>`;
      $$('.tc-hit', box).forEach(a => a.onclick = (e) => { e.preventDefault(); const x = hits[+a.dataset.k]; openPage(x.m, x.p, x.title); });
    });
    $$('[data-ck]', card).forEach(a => a.onclick = (e) => { e.preventDefault(); openChecklist(a.dataset.ck); });
    const tb = $('[data-a=tree]', card);
    if (tb) tb.onclick = () => {
      const tree = codeTree(info, node);
      newTroubleshooting({ title: `${info.code}: ${info.meaning}`.slice(0, 120), symptom: `Code ${info.code} (${info.meaning})`, codes: [info.code], ...tree });
      toast('Troubleshooting chart made: answer each check as you go');
    };
  });
}
