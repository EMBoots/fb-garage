// quotes: the "dealership BS checker" (owner request 45). Paste or scan a shop / dealer estimate; each line is checked against what
// Peeg already knows about the car: the service history (done lately?), the maintenance schedule (due yet?), open safety recalls
// (should be free), the warranty in the glovebox, the manual's labor book (hours quoted vs the book), the spare parts shelf and a list
// of services shops are known to push. Each line gets a verdict and a Do / Later / Skip pick; nothing here calls anyone.
// ws.quotes = [{ id, title, shop, date, mileage, rate, text, lines: [{ id, text, price, hours, decision }], by, created, updated }]
import { warrantyFor, warrantyOf } from './warranty.js';
import { $, $$, canEdit, car, carParts, esc, fitText, fmtMoney, ic, manual, openTab, pname, toast, ws } from '../main.js';
import { readDocument } from '../scan.js';
import { milesOf, moneyOrNull } from '../num.js';
import { rankParts } from '../parts.js';
import { fmtDate, fmtMiles, openHistory } from './history.js';
import { localDay } from './projects.js';
import { schedList, dueText } from './maint.js';
import { RECALLS, loadRecalls, openRecalls, recallKey } from './recalls.js';
import { shelfItems } from './shelf.js';
import { openFinder } from './finder.js';
import { openPage } from './pages.js';
import { openGlovebox } from './glovebox.js';
import { trashed } from './trash.js';

// ---------------------------------------------------------------- what shops are known to push
// kind: upsell (rarely needed / not in factory schedules), diy (fine to do, but a 10-minute job at home), fee (normal in small amounts),
// interval (real maintenance, but often sold far earlier than the maker asks). `sched` = words of the schedule item it would be.
export const UPSELL = [
  { re: /\b(fuel|injector|induction|intake|fuel system|throttle body|carbon|decarb\w*|top end|gdi)\b.*\b(clean\w*|service|flush|treatment)|\b(clean\w*|service)\b.*\b(injector|induction|throttle body|fuel system)/i,
    kind: 'upsell', why: 'Fuel / induction / throttle body "services" are almost never in the maker\'s schedule. Unless there\'s a real symptom (rough idle, a code), a bottle of Top Tier gas or cleaner does about the same.' },
  { re: /\b(engine|oil|crankcase)\s*(flush|purge)|\bmotor flush/i, kind: 'upsell', why: 'No maker lists an engine flush. On an old engine it can knock sludge loose into the pickup. Regular oil changes are the fix.' },
  { re: /\bnitrogen/i, kind: 'upsell', why: 'Air is already 78 % nitrogen. Paying for nitrogen fill is the classic tire-shop add-on.' },
  { re: /\b(power steering|p\/s|ps)\b.*\b(flush|exchange|service)/i, kind: 'interval', sched: 'power steering', why: 'Most makers never schedule a power steering flush. Ask what\'s wrong with the fluid (dark, burnt smell, noise).' },
  { re: /\b(trans\w*|atf|cvt)\b.*\b(flush|exchange)/i, kind: 'interval', sched: 'transmission', why: 'A pressure flush isn\'t the same as the drain-and-fill / filter the manual calls for, and on a high-mileage transmission it can cause trouble. Check the interval and what the manual says.' },
  { re: /\b(coolant|antifreeze|radiator)\b.*\b(flush|exchange|service)/i, kind: 'interval', sched: 'coolant', why: 'Real maintenance, but long-life coolant goes 5 years / 100k+ on many cars. Check your schedule before saying yes.' },
  { re: /\bbrake fluid\b.*\b(flush|exchange|service)|\bbrake (system )?flush/i, kind: 'interval', sched: 'brake fluid', why: 'Real maintenance (every 2-3 years on most cars). Fine when it\'s due, not every visit.' },
  { re: /\b(diff\w*|transfer case|axle)\b.*\b(fluid|service|flush)/i, kind: 'interval', sched: 'differential', why: 'Check the interval in your schedule / manual: often 30k-60k miles, sometimes "lifetime".' },
  { re: /\b(cabin|engine)?\s*air filter|\bcabin filter/i, kind: 'diy', sched: 'air filter', why: 'A $15-25 part that takes a few minutes with no tools on most cars. Shops often charge $60-100.' },
  { re: /\bwiper/i, kind: 'diy', sched: 'wiper', why: 'Wipers clip on in a minute. Parts stores will even put them on for free.' },
  { re: /\b(head ?light|headlamp)\b.*\b(restor\w*|polish|clean)/i, kind: 'diy', why: 'A $20 restoration kit does this at home.' },
  { re: /\b(bulb|lamp)\b/i, kind: 'diy', why: 'Most bulbs are a few dollars and a few minutes. Check the manual for how hard yours is to reach.' },
  { re: /\bbattery\b.*\b(service|clean\w*|terminal)/i, kind: 'diy', why: 'Cleaning terminals is a wire brush and five minutes.' },
  { re: /\b(a\/c|ac|air condition\w*)\b.*\b(service|recharge|evac\w*|recover\w*)/i, kind: 'upsell', why: 'A/C doesn\'t use up refrigerant: if it\'s low, there\'s a leak. A recharge without finding the leak is money that leaks out again.' },
  { re: /\b(fuel|gas)\b.*\b(additive|treatment|conditioner)|\b(bg|moa|epr)\b/i, kind: 'upsell', why: 'Bottled additives (BG, MOA, EPR…) are high-margin extras, not maker maintenance.' },
  { re: /\b(rust ?proof\w*|undercoat\w*|fabric protect\w*|paint protect\w*|sealant)/i, kind: 'upsell', why: 'Protection packages are almost pure margin on cars that already left the factory with rust protection.' },
  { re: /\b(shop supplies|shop fee|sundries|environmental|hazmat|disposal)\b/i, kind: 'fee', why: 'Normal in small amounts (often capped around 5-10 % of labor or ~$30). Question it when it\'s more.' },
  { re: /\b(multi[- ]?point|courtesy|safety) inspection|\bvehicle inspection\b/i, kind: 'fee', why: 'Most shops do a multi-point inspection for free; it\'s how they find the rest of this list.' },
  { re: /\b(diagnos\w*|diag|scan|check engine)\b/i, kind: 'fee', why: 'A diagnostic fee is normal (often one hour of labor) and many shops take it off the bill when you have them do the repair. Ask.' },
  { re: /\b(rotor|drum)s?\b.*\b(resurface|machin\w*|turn\w*)/i, kind: 'interval', why: 'Resurfacing is only needed for a pulsing pedal or deep grooves; new pads on good rotors are fine. Ask for the measured thickness vs the minimum.' },
];

const STOP = new Set('the and for with replace replaced replacement service services perform check inspect inspection front rear left right both new labor parts part install remove recommend recommended customer states vehicle car per each all your our and or of to in on at a an w/ is are'.split(' '));
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
// words that make two otherwise alike jobs different ones ("cabin air filter" isn't the "engine air filter")
const SIDES = [['cabin', 'engine'], ['front', 'rear'], ['cabin', 'intake']];
const sides = (a, b) => SIDES.some(([x, y]) => { const has = (s, w) => new RegExp(`\\b${w}\\b`, 'i').test(s); return (has(a, x) && has(b, y) && !has(b, x)) || (has(a, y) && has(b, x) && !has(b, y)); });
const overlap = (a, b) => { if (sides(a, b)) return 0; const B = new Set(words(b)); const A = words(a); return A.length ? A.filter(w => B.has(w) || B.has(w.replace(/s$/, ''))).length : 0; };
const num = moneyOrNull;
const odoNow = () => milesOf(car.mileage);

// ---------------------------------------------------------------- reading an estimate into lines
const TOTAL = /^\s*(sub ?total|total|tax|sales tax|grand total|balance|amount due|estimate total|parts total|labor total|discount|deposit|payment|paid)\b/i;
const HEADER = /^\s*(recommend\w*|estimate|quote|customer|name|vehicle|vin|year|make|model|date|r\.?o\.?\b|invoice|advisor|phone|address|mileage|odometer|page \d|thank)/i;
const PRICE = /\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?(?![\d.,]*\d)|(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\b/g;   // "$489.00", "489.00" or "$489"
const HOURS = /(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h)\b/i;

/** split pasted / scanned text into lines with a price and hours (a line without a price is added to the one before it) */
export function parseQuote(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || !/[a-z]{3}/i.test(line) || TOTAL.test(line)) continue;
    const prices = [...line.matchAll(PRICE)].map(m => num(m[0]));
    const hm = line.match(HOURS);
    const price = prices.length ? prices[prices.length - 1] : null;
    const desc = line.replace(PRICE, ' ').replace(HOURS, ' ').replace(/\s+[-–:@x]?\s*$/, '').replace(/\s+/g, ' ').trim();
    if (price == null && !hm) {
      if (HEADER.test(line)) continue;
      if (out.length && out[out.length - 1].price == null) { out[out.length - 1].text += ' · ' + desc; continue; }
      if (out.length && desc.length < 40 && /^[a-z(]/.test(desc)) { out[out.length - 1].text += ' · ' + desc; continue; }
    }
    if (!desc || !/[a-z]{3}/i.test(desc)) { if (out.length && price != null && out[out.length - 1].price == null) out[out.length - 1].price = price; continue; }
    out.push({ id: Math.random().toString(36).slice(2, 10), text: desc.slice(0, 200), price, hours: hm ? +hm[1] : null, decision: '' });
  }
  // the header of the estimate (shop name, customer…) comes before the first priced line: drop it
  const first = out.findIndex(l => l.price != null || l.hours != null);
  return (first > 0 ? out.slice(first) : out).slice(0, 60);
}

// ---------------------------------------------------------------- the checks
/** the car part a line is about (or null) */
const partOf = (ln) => rankParts(carParts(), { text: ln.text }, pname, 1)[0] || null;

/** synchronous checks: [{ lv: bad|warn|ok|info, text, act? }] */
export function checkLine(ln, q) {
  const out = [];
  const pid = partOf(ln);
  const odo = milesOf(q.mileage) ?? odoNow();
  const when = q.date || localDay();
  const up = UPSELL.find(u => u.re.test(ln.text));
  if (up) out.push({ lv: up.kind === 'upsell' ? 'bad' : up.kind === 'fee' ? 'info' : 'warn', text: up.why, tag: { upsell: 'Common upsell', diy: 'Easy DIY', fee: 'Fee', interval: 'Check the interval' }[up.kind] });

  // the maintenance schedule: is it due?
  const sched = schedList().map(r => ({ ...r, sc: sides(r.x.title, ln.text) ? 0 : overlap(r.x.title, ln.text) +(pid && r.x.part === pid ? 2 : 0) + (up?.sched && r.x.title.toLowerCase().includes(up.sched) ? 2 : 0) }))
    .filter(r => r.sc >= 2).sort((a, b) => b.sc - a.sc)[0];
  if (sched) {
    const s = sched.s;
    if (s.st === 'ok') out.push({ lv: 'bad', tag: 'Not due', text: `Your schedule says “${sched.x.title}” isn't due yet: ${dueText(s)}.`, act: 'maint' });
    else if (s.st === 'soon' || s.st === 'overdue') out.push({ lv: 'ok', tag: 'Due', text: `Your schedule has “${sched.x.title}” ${s.st === 'overdue' ? 'overdue' : 'due soon'} (${dueText(s)}).` });
  }

  // the service history: done lately?
  const recent = ws.history.filter(e => e.status === 'done' && e.date && e.date <= when)
    .map(e => ({ e, sc: sides(e.title, ln.text) ? 0 : overlap(e.title, ln.text) +(pid && (e.parts || []).includes(pid) ? 2 : 0) }))
    .filter(r => r.sc >= 2).sort((a, b) => b.e.date.localeCompare(a.e.date))[0];
  if (recent) {
    const e = recent.e, days = Math.round((new Date(when) - new Date(e.date)) / 864e5);
    const mi = milesOf(e.mileage) != null && odo != null ? odo - milesOf(e.mileage) : null;
    const fresh = days < 365 || (mi != null && mi < 12000);
    out.push({ lv: fresh ? 'bad' : 'info', tag: fresh ? 'Done lately' : 'Done before', act: 'hist:' + e.id,
      text: `“${e.title}” was done ${fmtDate(e.date)}${e.mileage ? ' at ' + fmtMiles(e.mileage) : ''} (${days < 60 ? days + ' days' : Math.round(days / 30.4) + ' months'} ago${mi != null && mi >= 0 ? `, ${mi.toLocaleString()} mi` : ''})${e.who ? ' by ' + e.who : ''}.${fresh ? ' Ask why it needs doing again.' : ''}` });
  }

  // open safety recalls on the same part / words: should be free at a dealer
  const recalls = (RECALLS.car === car.id && RECALLS.data?.recalls) || [];
  for (const r of recalls) {
    if ((car.recalls?.[r.id]?.st || 'open') !== 'open') continue;
    // same car part as the recall (how the Recalls page picks it), or two words of the recall's component in the line
    if ((pid && rankParts(carParts(), { type: r.component.replace(/[:,]/g, ' '), text: r.summary }, pname, 1)[0] === pid) || overlap(ln.text, r.component.replace(/[:,]/g, ' ')) >= 2) {
      out.push({ lv: 'bad', tag: 'Open recall', act: 'recalls', text: `Open safety recall ${r.id} (${r.component.toLowerCase()}): recall repairs are free at any ${car.make || ''} dealer.` });
      break;
    }
  }

  // the part from last time is still covered (request 55)
  const cov = up ? null : warrantyFor({ name: ln.text, part: pid })[0];
  if (cov) out.push({ lv: 'bad', tag: 'Under warranty', act: 'shop:' + cov.id, text: `Your “${cov.name}”${cov.store || cov.source ? ` from ${cov.store || cov.source}` : ''} is still covered (${warrantyOf(cov).text.replace(/^Under warranty /, '')}): the part should be free where you bought it.` });

  // warranty in the glovebox
  const war = ws.glovebox.filter(x => x.kind === 'warranty' && (x.value || x.notes));
  const routine = /\b(oil|filter|flush|fluid|rotat\w*|inspect\w*|wiper|align\w*|tire|pads?|rotors?|bulb|battery)\b/i.test(ln.text);
  if (war.length && !up && !sched && !routine && (pid || ln.price > 150)) out.push({ lv: 'info', tag: 'Warranty', act: 'glovebox', text: `Check your warranty first: ${war.map(x => `${x.title}${x.value ? ' (' + x.value + ')' : ''}`).join('; ')}.` });

  // a spare on the shelf
  if (pid) {
    const spare = shelfItems().find(s => s.part === pid);
    if (spare) out.push({ lv: 'warn', tag: 'You have one', text: `You already have “${spare.name}” on the spare parts shelf: ask them to use yours, or do it yourself.` });
  }
  if (!out.length) out.push({ lv: 'ok', tag: 'Nothing found', text: 'Nothing in Peeg says no. Compare the price and the labor hours below.' });
  return { pid, flags: out };
}

const LV = { bad: 3, warn: 2, info: 1, ok: 0 };
const VERDICT = { bad: ['Question it', 'bad'], warn: ['Ask about it', 'warn'], info: ['Probably fine', 'info'], ok: ['Looks legit', 'ok'] };
const verdictOf = (flags) => flags.reduce((a, f) => (LV[f.lv] > LV[a] ? f.lv : a), 'ok');

// ---------------------------------------------------------------- labor book (async, cached per part + text)
const BOOK = new Map();   // key → { hrs, job, m, p } | null | Promise
function laborPages(p) {
  const pages = [];
  const labor = manual.matchPart(p).filter(m => /^(Parts and Labor|Labor Times)$/.test(m.root));
  for (const r of labor.slice(0, 10)) {
    const kids = manual.children(r.m, r.node);
    if (!kids.length && r.node.p != null) pages.push({ m: r.m, p: r.node.p });
    for (const k of kids) {
      if (/Labor Times|Remove & Replace|Replace|Overhaul|R&R/i.test(k.t) && k.p != null) pages.push({ m: r.m, p: k.p });
      for (const g of manual.children(r.m, k)) if (g.p != null && /Labor|Remove|Replace|Overhaul/i.test(g.t)) pages.push({ m: r.m, p: g.p });
    }
  }
  return [...new Map(pages.map(x => [x.m + ':' + x.p, x])).values()].slice(0, 8);
}
export function bookHours(ln, pid, redraw) {
  if (!pid || !manual.keys.length) return null;
  const key = pid + '|' + ln.text.toLowerCase();
  const hit = BOOK.get(key);
  if (hit instanceof Promise) return undefined;
  if (hit !== undefined) return hit;
  const p = carParts().find(x => x.id === pid);
  const pr = Promise.all(laborPages(p).map(x => fetch(`/api/labor?m=${x.m}&p=${x.p}`).then(r => r.json()).then(l => (l.rows || []).map(r => ({ ...r, m: x.m, p: x.p, title: l.title }))).catch(() => [])))
    .then(all => {
      const rows = all.flat().map(r => ({ ...r, sc: overlap(r.job + ' ' + (r.title || ''), ln.text) - (/\b(add|w\/|with)\b/i.test(r.job) ? 0.5 : 0), h: num(r.hrs) })).filter(r => r.h != null && r.sc >= 1);
      rows.sort((a, b) => b.sc - a.sc || a.h - b.h);
      BOOK.set(key, rows[0] ? { hrs: rows[0].h, job: rows[0].job, m: rows[0].m, p: rows[0].p } : null);
      redraw();
    });
  BOOK.set(key, pr);
  return undefined;
}

// ---------------------------------------------------------------- page
const QS = { sel: null };
export function openQuotes(id) {
  if (id) QS.sel = id;
  openTab({ id: 'quotes', type: 'quotes', title: 'Quote checker' });
}

export function renderQuotes(el, t) {
  const ro = !canEdit();
  if (car.year && car.make && car.model && (RECALLS.car !== car.id || RECALLS.key !== recallKey())) loadRecalls().then(() => { if (el.isConnected && !el.contains(document.activeElement)) draw(); }).catch(() => {});
  const draw = () => renderQuotes(el, t);
  const list = [...ws.quotes].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  if (QS.sel && !ws.quote(QS.sel)) QS.sel = null;
  const q = (QS.sel && ws.quote(QS.sel)) || list[0] || null;   // the newest one when nothing's picked
  el.innerHTML = `<div class="hist quotes">
    <h1>Quote checker<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small faint">Got an estimate from a dealer or shop? Paste it or scan it. Each line is checked against this car's service history,
      maintenance schedule, safety recalls, warranty, the manual's labor times and a list of services shops love to sell. It's a second
      opinion, not a mechanic: when something's flagged, ask them to show you.</p>
    <div class="qc-top">
      ${list.length ? `<select class="field" id="qc-pick">${q ? '' : '<option value="">Saved checks…</option>'}${list.map(x => `<option value="${esc(x.id)}" ${q?.id === x.id ? 'selected' : ''}>${esc(x.title)}${x.shop ? ' · ' + esc(x.shop) : ''} · ${esc(x.date || '')}</option>`).join('')}</select>` : ''}
      ${ro ? '' : '<button class="btn primary sm" id="qc-new">+ Check a new quote</button>'}
    </div>
    <div id="qc-body"></div>
  </div>`;
  const pick = $('#qc-pick', el);
  if (pick) pick.onchange = () => { QS.sel = pick.value || null; draw(); };
  const nb = $('#qc-new', el);
  if (nb) nb.onclick = () => { const x = ws.addQuote({ mileage: car.mileage || '' }); QS.sel = x.id; draw(); setTimeout(() => $('#qc-text', el)?.focus(), 0); };
  const body = $('#qc-body', el);
  if (!q) { body.innerHTML = list.length ? '<p class="faint">Pick a saved check above, or check a new quote.</p>' : '<p class="faint">No quotes checked yet.</p>'; return; }
  drawQuote(body, q, ro, draw);
}

function drawQuote(box, q, ro, draw) {
  const save = (f) => ws.updateQuote(q.id, f);
  const checked = q.lines.map(ln => ({ ln, ...checkLine(ln, q) }));
  for (const c of checked) { c.book = bookHours(c.ln, c.pid, () => { if (box.isConnected && !box.contains(document.activeElement)) draw(); }); addLaborFlag(c, q); c.v = verdictOf(c.flags); }
  const total = q.lines.reduce((a, l) => a + (l.price || 0), 0);
  const flagged = checked.filter(c => c.v === 'bad' && c.ln.decision !== 'do');
  const skip = checked.filter(c => c.ln.decision === 'skip' || c.ln.decision === 'later');
  const doing = checked.filter(c => c.ln.decision === 'do');
  const sum = (a) => a.reduce((s, c) => s + (c.ln.price || 0), 0);
  box.innerHTML = `
    <div class="hform qc-form">
      <div class="hgrid qc-grid">
        <label>What<input class="field" name="title" value="${esc(q.title)}" ${ro ? 'disabled' : ''}></label>
        <label>Shop / dealer<input class="field" name="shop" value="${esc(q.shop || '')}" placeholder="e.g. Smith Cadillac" ${ro ? 'disabled' : ''}></label>
        <label>Date<input class="field" type="date" name="date" value="${esc(q.date || '')}" ${ro ? 'disabled' : ''}></label>
        <label>Mileage<input class="field" name="mileage" value="${esc(q.mileage || '')}" inputmode="numeric" ${ro ? 'disabled' : ''}></label>
        <label title="Their hourly labor rate, if you know it (often on the sign at the counter)">Labor rate $/h<input class="field" name="rate" value="${esc(q.rate || '')}" inputmode="decimal" placeholder="e.g. 165" ${ro ? 'disabled' : ''}></label>
      </div>
      ${ro ? '' : `<details class="qc-paste" ${q.lines.length ? '' : 'open'}><summary>${q.lines.length ? 'Paste or scan it again' : 'The quote'}</summary>
        <textarea class="field mono" id="qc-text" rows="8" data-size="qc-text" placeholder="Paste the estimate here, one line per job, e.g.\nFuel injection service  $189.95\nFront brake pads and rotors  2.1 hrs  $489.00\nCabin air filter  $79.95">${esc(q.text || '')}</textarea>
        <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn primary sm" id="qc-run">Check it</button>
          <label class="btn sm">${ic('camera')}Scan a photo / PDF<input type="file" id="qc-file" accept="image/*,application/pdf" multiple hidden></label>
          <span class="small faint" id="qc-st"></span></div></details>`}
    </div>
    ${q.lines.length ? `<div class="qc-stats">
        <div><b>${fmtMoney(total)}</b><span>quoted (${q.lines.length} line${q.lines.length === 1 ? '' : 's'})</span></div>
        <div class="${flagged.length ? 'bad' : ''}"><b>${fmtMoney(sum(flagged))}</b><span>${flagged.length} line${flagged.length === 1 ? '' : 's'} to question</span></div>
        <div><b>${fmtMoney(sum(doing))}</b><span>you said do</span></div>
        <div><b>${fmtMoney(sum(skip))}</b><span>skip / later</span></div>
      </div>
      <div class="qc-lines">${checked.map(c => lineHtml(c, q, ro)).join('')}</div>
      <div class="row" style="gap:6px;margin-top:12px;flex-wrap:wrap">
        <button class="btn sm" id="qc-copy">Copy questions for the advisor</button>
        ${ro ? '' : `<button class="btn sm" id="qc-add">+ Add a line</button>${doing.length ? `<button class="btn sm" id="qc-log">${ic('history')}Log what I approved in history</button>` : ''}
        <span class="spacer"></span><button class="btn sm" id="qc-del">Delete this check</button>`}
      </div>` : ''}`;

  $$('.qc-grid input', box).forEach(i => i.onchange = () => { save({ [i.name]: i.value.trim() }); draw(); });
  const st = (m) => { const s = $('#qc-st', box); if (s) s.textContent = m; };
  const run = $('#qc-run', box);
  if (run) run.onclick = () => {
    const text = $('#qc-text', box).value;
    const lines = parseQuote(text);
    if (!lines.length) return st('No lines with a job and a price found. Put one job per line.');
    const old = new Map(q.lines.map(l => [l.text.toLowerCase(), l.decision]));
    lines.forEach(l => { l.decision = old.get(l.text.toLowerCase()) || ''; });
    save({ text, lines, title: q.title === 'Dealer quote' && q.shop ? `${q.shop} quote` : q.title });
    draw();
  };
  const ta = $('#qc-text', box);
  if (ta) ta.oninput = () => { q.text = ta.value; };   // kept through redraws (the other fields redraw); saved with Check it
  const file = $('#qc-file', box);
  if (file) file.onchange = async () => {
    const files = [...file.files];
    file.value = '';
    let text = '';
    for (const f of files) {
      try { const r = await readDocument(f, (m) => st(m)); text += (text ? '\n' : '') + r.pages.join('\n'); }
      catch (e) { st(`Couldn't read ${f.name}: ${e.message || e}`); return; }
    }
    $('#qc-text', box).value = q.text = text;
    fitText($('#qc-text', box));
    st('Read it. Fix any mistakes in the text, then Check it.');
  };
  $$('.qc-line', box).forEach(row => {
    const ln = q.lines.find(l => l.id === row.dataset.id);
    if (!ln) return;
    const set = (f) => { Object.assign(ln, f); save({ lines: q.lines }); draw(); };
    $$('[data-dec]', row).forEach(b => b.onclick = () => set({ decision: ln.decision === b.dataset.dec ? '' : b.dataset.dec }));
    const x = $('[data-a=x]', row);
    if (x) x.onclick = () => { q.lines = q.lines.filter(l => l !== ln); save({ lines: q.lines }); draw(); };
    $$('[data-f]', row).forEach(i => i.onchange = () => set({ [i.dataset.f]: i.dataset.f === 'text' ? i.value.trim() : num(i.value) }));
    $$('[data-go]', row).forEach(a => a.onclick = (e) => { e.preventDefault(); go(a.dataset.go); });
    const cmp = $('[data-a=cmp]', row);
    if (cmp) cmp.onclick = () => openFinder({ q: ln.text.replace(/[·]/g, ' ').slice(0, 60), part: partOf(ln) });
    const man = $('[data-a=man]', row);
    if (man) man.onclick = async () => {
      man.disabled = true;
      const hits = await manual.search(words(ln.text).slice(0, 4).join(' ')).catch(() => []);
      man.disabled = false;
      if (!hits.length) return toast('Nothing in the manuals for that line');
      openPage(hits[0].m, hits[0].p, hits[0].title);
    };
  });
  const copy = $('#qc-copy', box);
  if (copy) copy.onclick = async () => {
    const qs = checked.filter(c => c.v === 'bad' || c.v === 'warn').map(c => `- ${c.ln.text}${c.ln.price != null ? ` (${fmtMoney(c.ln.price)})` : ''}: ${c.flags.filter(f => f.lv === 'bad' || f.lv === 'warn').map(f => f.text).join(' ')}`);
    const txt = qs.length ? `Questions about the ${q.shop || 'shop'} quote for my ${car.name}:\n${qs.join('\n')}` : 'Nothing flagged on this quote.';
    try { await navigator.clipboard.writeText(txt); toast(qs.length ? `Copied ${qs.length} question${qs.length === 1 ? '' : 's'}` : 'Nothing flagged to copy'); } catch { toast('Couldn\'t copy'); }
  };
  const add = $('#qc-add', box);
  if (add) add.onclick = () => { q.lines.push({ id: Math.random().toString(36).slice(2, 10), text: 'New line', price: null, hours: null, decision: '' }); save({ lines: q.lines }); draw(); };
  const log = $('#qc-log', box);
  if (log) log.onclick = () => {
    const by = /dealer|chevrolet|cadillac|buick|gmc|ford|toyota|honda|subaru|bmw|audi|volkswagen|vw|mercedes|motors/i.test(q.shop || '') ? 'dealer' : 'shop';
    openHistory({ draft: { title: doing.map(c => c.ln.text).join(', ').slice(0, 120), by, who: q.shop || '', kind: 'maintenance', status: 'planned', date: q.date || '',
      mileage: q.mileage || '', cost: fmtMoney(sum(doing)), parts: [...new Set(doing.map(c => c.pid).filter(Boolean))],
      notes: `From the quote check “${q.title}”:\n${doing.map(c => `- ${c.ln.text}${c.ln.price != null ? ' ' + fmtMoney(c.ln.price) : ''}`).join('\n')}` } });
  };
  const del = $('#qc-del', box);
  if (del) del.onclick = () => { ws.deleteQuote(q.id); QS.sel = null; draw(); trashed(q.id, `“${q.title}”`); };
}

function addLaborFlag(c, q) {
  const ln = c.ln, rate = num(q.rate);
  const hrs = ln.hours ?? (rate && ln.price ? Math.round(ln.price / rate * 10) / 10 : null);
  if (c.book === undefined && c.pid && manual.keys.length) { c.flags.push({ lv: 'info', tag: 'Labor book', text: 'Looking up the labor time in the manual…' }); return; }
  if (!c.book) return;
  const b = c.book;
  const ref = { act: `page:${b.m}:${b.p}` };
  if (hrs == null) { c.flags.push({ lv: 'info', tag: 'Labor book', ...ref, text: `The manual's labor book says ${b.hrs} h for “${b.job}”.${rate ? '' : ' Add their labor rate above to compare.'}` }); return; }
  const est = ln.hours == null;
  if (hrs > b.hrs * 1.3 + 0.2) c.flags.push({ lv: 'warn', tag: 'Labor hours', ...ref, text: `${est ? `At $${rate}/h that price is about ${hrs} h` : `They quote ${hrs} h`}; the manual's labor book says ${b.hrs} h for “${b.job}”. Ask what's extra (old cars do get rusty bolts, but that's worth hearing about).` });
  else c.flags.push({ lv: 'ok', tag: 'Labor hours', ...ref, text: `${est ? `About ${hrs} h at their rate` : `${hrs} h quoted`}; the labor book says ${b.hrs} h for “${b.job}”. Fair.` });
}

function lineHtml(c, q, ro) {
  const { ln, flags, v } = c;
  const [vt, vc] = VERDICT[v];
  const dec = (k, label) => `<button class="btn sm ${ln.decision === k ? 'on' : ''}" data-dec="${k}" ${ro ? 'disabled' : ''}>${label}</button>`;
  return `<div class="qc-line v-${vc}" data-id="${esc(ln.id)}">
    <div class="qc-lh">
      <span class="qc-v">${esc(vt)}</span>
      ${ro ? `<b class="qc-t">${esc(ln.text)}</b>` : `<input class="field qc-t" data-f="text" value="${esc(ln.text)}">`}
      <span class="qc-n">${ro ? `${ln.hours != null ? esc(ln.hours) + ' h · ' : ''}${ln.price != null ? fmtMoney(ln.price) : ''}`
        : `<input class="field" data-f="hours" value="${ln.hours ?? ''}" placeholder="h" title="Labor hours quoted">
           <input class="field" data-f="price" value="${ln.price != null ? ln.price.toFixed(2) : ''}" placeholder="$" title="Price">`}</span>
      ${ro ? '' : '<button class="btn sm" data-a="x" title="Take this line out">✕</button>'}
    </div>
    <ul class="qc-flags">${flags.map(f => `<li class="f-${f.lv}"><span class="qc-tag">${esc(f.tag || '')}</span><span>${esc(f.text)}${f.act ? ` <a href="#" data-go="${esc(f.act)}">${f.act.startsWith('page:') ? 'Open the labor page' : f.act.startsWith('hist:') ? 'Open it' : 'Open'}</a>` : ''}</span></li>`).join('')}</ul>
    <div class="qc-act">${dec('do', 'Do it')}${dec('later', 'Later')}${dec('skip', 'Skip')}<span class="spacer"></span>
      <button class="btn sm" data-a="man" title="Search the manuals for this job">${ic('manual')}What the manual says</button>
      <button class="btn sm" data-a="cmp" title="What the parts cost at RockAuto / PartsGeek">${ic('shopping')}Parts prices</button></div>
  </div>`;
}

async function go(act) {
  if (act === 'maint') return (await import('./maint.js')).openMaint();
  if (act === 'recalls') return openRecalls();
  if (act === 'glovebox') return openGlovebox();
  if (act.startsWith('shop:')) return (await import('./shopping.js')).openShopping({ view: 'list', flash: act.slice(5) });
  if (act.startsWith('hist:')) return openHistory({ focus: act.slice(5) });
  if (act.startsWith('page:')) { const [, m, p] = act.split(':'); return openPage(m, +p, 'Labor times'); }
}
