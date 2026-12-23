// quick: the Quick items dashboard in the left panel (owner request 39): maintenance (with the spending report and the service
// record under it), safety recalls, quick specs, fuel & mileage and trouble codes, each as a small card that opens its page.
import { $, $$, I, car, esc, ic, renderLeft, state, store } from '../main.js';
import { dueText, openMaint, schedList } from './maint.js';
import { RECALLS, loadRecalls, openRecallCount, openRecalls, recallKey } from './recalls.js';
import { openSpecs, specsCard } from './specs.js';
import { fuelRows, fuelStats, openFuel } from './fuel.js';
import { mpgDrop } from './fuelchart.js';
import { openCodes } from './codes.js';
import { openSpending } from './spending.js';
import { serviceRecordDialog } from './records.js';
import { fmtDate } from './history.js';
import { gloveCard, openGlovebox, papersDue } from './glovebox.js';
import { openQuotes } from './quotes.js';
import { openWear, wearList } from './wear.js';

const head = (key, icon, title, extra = '') => `<button class="qi-h" data-open="${key}">${I[icon]}<span>${title}</span>${extra}<span class="qi-go">›</span></button>`;

export function leftQuick(el) {
  // recalls come from NHTSA through the server (cached a day): ask once per car, then redraw this panel
  const hasYmm = car.year && car.make && car.model;
  if (hasYmm && (RECALLS.car !== car.id || RECALLS.key !== recallKey())) loadRecalls().then(() => { if (state.left === 'quick' && el.isConnected) renderLeft(); });

  const rows = schedList(), n = (st) => rows.filter(r => r.s.st === st).length;
  const due = rows.filter(r => r.s.st === 'overdue' || r.s.st === 'soon');
  const open = openRecallCount();
  const fr = fuelRows(), fs = fuelStats(fr), low = mpgDrop(fr), lastFill = fr[fr.length - 1];
  const recent = store.get('tcRecent:' + car.id, []);
  const wl = wearList();
  const mpg = (v) => (v != null ? v.toFixed(1) : '–');

  el.innerHTML = `<div class="lp-body qi">
    <div class="qi-card">
      ${head('maint', 'maint', 'Maintenance schedule', n('overdue') + n('soon') ? ` <span class="mt-count">${[n('overdue') ? `${n('overdue')} overdue` : '', n('soon') ? `${n('soon')} due soon` : ''].filter(Boolean).join(' · ')}</span>` : '')}
      <div class="qi-b">
        ${!rows.length ? '<div class="small faint">Nothing scheduled yet. Open it to add the jobs you repeat.</div>'
          : !due.length ? `<div class="small faint">Nothing due · ${rows.length} item${rows.length === 1 ? '' : 's'}</div>`
          : due.slice(0, 4).map(({ x, s }) => `<div class="qi-row" data-open="maint"><span>${esc(x.title)}</span><span class="qi-v ${s.st === 'overdue' ? 'bad' : 'warn'}">${esc(dueText(s))}</span></div>`).join('')}
        <div class="qi-sub">
          <button class="btn sm" data-open="spend">${ic('coin')}Spending report</button>
          <button class="btn sm" data-open="record" title="The whole service history as one document to print or save as PDF">${ic('page')}Service record…</button>
        </div>
      </div>
    </div>
    <div class="qi-card">
      ${head('recalls', 'recall', 'Safety recalls', open ? ` <span class="mt-count">${open} open</span>` : '')}
      <div class="qi-b small ${open ? '' : 'faint'}">${!hasYmm ? 'Set the year, make and model in Car settings to check.'
        : RECALLS.loading ? 'Checking NHTSA…' : RECALLS.err ? 'Couldn’t reach NHTSA. Open it to try again.'
        : open == null ? 'Open it to check.' : RECALLS.data.recalls.length ? `${open ? `${open} still open` : 'All dealt with'} · ${RECALLS.data.recalls.length} recall${RECALLS.data.recalls.length === 1 ? '' : 's'} for this model`
        : 'No recalls for this model.'}</div>
    </div>
    <div class="qi-card">
      ${head('specs', 'gauge', 'Quick specs')}
      <div class="qi-b">${specsCard(6)}</div>
    </div>
    <div class="qi-card">
      ${head('fuel', 'fuel', 'Fuel & mileage')}
      <div class="qi-b">${fr.length ? `<div class="qi-stats"><div><b>${mpg(fs.last)}</b><span>last tank mpg</span></div><div><b>${mpg(fs.mpg)}</b><span>overall mpg</span></div>
          <div><b>${fs.cpm != null ? '$' + fs.cpm.toFixed(3) : '–'}</b><span>per mile</span></div></div>
          ${low ? `<div class="qi-row" data-open="fuel"><span>MPG down about ${low.pct}%</span><span class="qi-v warn">usually ${mpg(low.usual)}</span></div>` : ''}
          <div class="small faint">Last fill-up ${esc(lastFill.x.date ? fmtDate(lastFill.x.date) : '')}${lastFill.mi != null ? ` at ${lastFill.mi.toLocaleString()} mi` : ''}</div>`
        : '<div class="small faint">No fill-ups logged yet.</div>'}</div>
    </div>
    <div class="qi-card">
      ${head('wear', 'ruler', 'Wear log')}
      <div class="qi-b">${wl.length ? wl.slice(0, 4).map(w => `<div class="qi-row" data-open="wear"><span>${esc(w.name)}</span><span class="qi-v ${w.c.st === 'bad' ? 'bad' : w.c.st === 'soon' ? 'warn' : ''}">${esc(w.text)}</span></div>`).join('')
        : '<div class="small faint">Pad thickness and tire tread over time. Nothing measured yet.</div>'}</div>
    </div>
    <div class="qi-card">
      ${head('glovebox', 'glovebox', 'Glovebox', papersDue().length ? ` <span class="mt-count">${papersDue().some(r => r.s.st === 'overdue') ? 'expired' : 'expiring'}</span>` : '')}
      <div class="qi-b">${gloveCard(5)}</div>
    </div>
    <div class="qi-card">
      ${head('quotes', 'bs', 'Quote checker')}
      <div class="qi-b small faint">Got an estimate from a shop or dealer? Check each line against this car's history, schedule, recalls and the labor book.</div>
    </div>
    <div class="qi-card">
      ${head('codes', 'code', 'Trouble codes')}
      <div class="qi-b"><form class="lp-row qi-tc" autocomplete="off"><input class="field" name="q" placeholder="Look up a code, e.g. P0300 or 32"><button class="btn sm primary">Go</button></form>
        ${recent.length ? `<div class="qi-chips">${recent.slice(0, 6).map(c => `<button class="btn sm" data-code="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}</div>
    </div>
  </div>`;
  const go = { maint: openMaint, spend: openSpending, record: serviceRecordDialog, recalls: openRecalls, specs: openSpecs, fuel: openFuel, codes: () => openCodes(), glovebox: () => openGlovebox(), quotes: () => openQuotes(), wear: () => openWear() };
  $$('[data-open]', el).forEach(b => (b.onclick = (e) => { e.stopPropagation(); go[b.dataset.open](); }));
  $$('[data-code]', el).forEach(b => (b.onclick = () => openCodes(b.dataset.code)));
  const f = $('.qi-tc', el);
  f.onsubmit = (e) => { e.preventDefault(); openCodes(f.q.value.trim()); };
}
