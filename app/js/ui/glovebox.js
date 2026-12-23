// glovebox: what usually sits in the glovebox next to the owner's manual (owner request 45): the radio code, key code, wheel lock key,
// alarm code, paint code, warranty, roadside assistance, insurance, and how-tos / resets (oil life, TPMS, clock, HomeLink…).
// ws.glovebox = [{ id, kind, title, value, notes, secret, by, created, updated }]; photos of an entry (the radio code card…) are
// ws.photos with `glove: id`. `secret` only hides the value on screen: everyone the car is shared with can still open it.
// `expires` = 'YYYY-MM-DD' (request 57): paperwork that runs out. It shows here, in Quick items and on the All cars page, goes in the
// calendar feed (calfeed.py) and can remind you on Discord (notify.py `papers`).
import { $, $$, canEdit, car, esc, ic, openTab, toast, ws } from '../main.js';
import { fmtDate } from './history.js';
import { dcHint, dcOn, dcView, loadDc, setDc } from './maint.js';
import { localDay } from './projects.js';
import { photoStrip } from './photos.js';
import { trashed } from './trash.js';

export const GB_KINDS = {
  radio: { code: true, label: 'Radio code', secret: true, hint: 'e.g. 4831',
    how: 'Usually on a card in the owner\'s manual pouch or a sticker on the radio; a dealer can look it up from the radio\'s serial number.' },
  key: { code: true, label: 'Key code', secret: true, hint: 'the number a locksmith cuts a new key from', how: 'On a metal tag that came with the keys, or in the sales paperwork.' },
  wheellock: { code: true, label: 'Wheel lock key', hint: 'the number on the lock key card', how: 'Lets you order a new lock key if the one in the glovebox goes missing.' },
  alarm: { code: true, label: 'Alarm / immobilizer', secret: true, hint: 'PIN or override code' },
  paint: { code: true, label: 'Paint code', hint: 'e.g. WA8555', how: 'On the door jamb or trunk sticker (GM: the service parts label in the trunk or glovebox, after WA or U).' },
  registration: { label: 'Registration', hint: 'plate or registration number', dated: true },
  inspection: { label: 'Inspection / emissions', hint: 'station or sticker number', dated: true },
  warranty: { label: 'Warranty', hint: 'e.g. powertrain 5 yr / 60k mi', dated: true },
  roadside: { label: 'Roadside assistance', hint: 'phone number and member number', dated: true },
  insurance: { label: 'Insurance', hint: 'company and policy number', dated: true },
  howto: { label: 'How-to / reset', steps: true },
  other: { label: 'Other', hint: '' },
};
const GROUPS = [['Codes', ['radio', 'key', 'wheellock', 'alarm', 'paint']], ['Paperwork', ['registration', 'inspection', 'insurance', 'warranty', 'roadside']],
  ['How-tos and resets', ['howto']], ['Other', ['other']]];
const PRESETS = [['Radio code', 'radio'], ['Key code', 'key'], ['Wheel lock key', 'wheellock'], ['Alarm / immobilizer code', 'alarm'],
  ['Paint code', 'paint'], ['Registration', 'registration'], ['Inspection', 'inspection'], ['Insurance', 'insurance'], ['Warranty', 'warranty'], ['Roadside assistance', 'roadside'],
  ['Oil life reset', 'howto'], ['Tire pressure light (TPMS) reset', 'howto'], ['Set the clock', 'howto'], ['Power window auto-up relearn', 'howto'],
  ['Garage door opener (HomeLink)', 'howto'], ['Where the spare and jack are', 'howto'], ['Key fob battery', 'other']];

const GB = { shown: new Set(), edit: null };   // values shown on screen this visit; the entry being edited
const kindOf = (x) => GB_KINDS[x.kind] || GB_KINDS.other;

export function openGlovebox(edit) {
  if (edit) GB.edit = edit;
  openTab({ id: 'glovebox', type: 'glovebox', title: 'Glovebox' });
}

// ---- expiry dates. notify.paper_status / due_text say the same: keep them in step
/** { dueDate, leftDays, st: ok | soon | overdue } or null when it has no date */
export function paperStatus(x, today = localDay()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.expires || '')) return null;
  const n = Math.round((new Date(x.expires + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5);
  return isNaN(n) ? null : { dueDate: x.expires, leftDays: n, st: n < 0 ? 'overdue' : n <= 30 ? 'soon' : 'ok' };
}
export function paperText({ leftDays: n }) {
  return n < 0 ? `expired ${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'expires today' : n < 60 ? `expires in ${n} day${n === 1 ? '' : 's'}` : `expires in ${Math.round(n / 30.4)} months`;
}
/** paperwork that ran out or does within a month, soonest first */
export const papersDue = () => ws.glovebox.map(x => ({ x, s: paperStatus(x) })).filter(r => r.s && r.s.st !== 'ok').sort((a, b) => a.s.leftDays - b.s.leftDays);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** a few lines for Quick items */
export function gloveCard(limit = 5) {
  const due = papersDue(), out = new Set(due.map(r => r.x.id));
  const dueRows = due.map(({ x, s }) => `<div class="qi-row" data-open="glovebox"><span>${esc(x.title)}</span><span class="qi-v ${s.st === 'overdue' ? 'bad' : 'warn'}">${esc(paperText(s))}</span></div>`).join('');
  const list = ws.glovebox.filter(x => x.kind !== 'howto' && !out.has(x.id) && String(x.value || '').trim());
  const how = ws.glovebox.filter(x => x.kind === 'howto').length;
  if (!ws.glovebox.length) return '<div class="small faint">Radio code, key code, paint code, warranty, resets… Open it to add them.</div>';
  return dueRows + list.slice(0, limit).map(x => `<div class="qi-row" data-open="glovebox"><span>${esc(x.title)}</span><span class="qi-v${kindOf(x).code ? ' mono' : ''}">${x.secret ? '••••' : esc(String(x.value).length > 18 ? String(x.value).slice(0, 17) + '…' : x.value)}</span></div>`).join('')
    + (how || list.length > limit ? `<div class="small faint">${list.length > limit ? `+${list.length - limit} more` : ''}${list.length > limit && how ? ' · ' : ''}${how ? `${how} how-to${how === 1 ? '' : 's'}` : ''}</div>` : '');
}

const steps = (t) => {
  const lines = String(t || '').split(/\n+/).map(s => s.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean);
  return lines.length > 1 ? `<ol class="gb-steps">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : lines.length ? `<div class="gb-notes">${esc(lines[0])}</div>` : '';
};

function cardHtml(x, ro) {
  const k = kindOf(x), v = String(x.value || ''), s = paperStatus(x), dc = s && dcView(), bell = dc?.linked && dc.on.includes(x.id);
  const hidden = x.secret && !GB.shown.has(x.id);
  return `<div class="gb-card" data-id="${esc(x.id)}">
    <div class="gb-top"><b>${esc(x.title)}</b><span class="faint small">${esc(k.label)}</span><span class="spacer"></span>
      ${ro ? '' : `<button class="btn sm" data-a="edit">Edit</button><button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>`}</div>
    ${s ? `<div class="gb-exp">${s.st === 'ok' ? `<span class="small">${esc(cap(paperText(s)))}</span>` : `<span class="mt-st st-${s.st}">${esc(cap(paperText(s)))}</span>`}<span class="small faint">${esc(fmtDate(x.expires))}</span><span class="spacer"></span>
      ${dc?.linked ? `<button class="btn sm mt-bell${bell ? ' on' : ''}" data-a="dc" ${dc.mode === 'off' ? 'disabled' : ''} title="${esc(dc.mode === 'off' ? dcHint() : bell ? 'Discord reminders on: click to turn them off' : 'Remind me on Discord a month before it runs out')}">${ic('bell')}</button>` : ''}</div>` : ''}
    ${!k.steps || v ? `<div class="gb-val">${v ? `<span class="${k.code ? 'mono gb-code' : 'gb-txt'}">${hidden ? '••••••' : esc(v)}</span>
        ${x.secret ? `<button class="btn sm" data-a="show" title="${hidden ? 'Show it' : 'Hide it'}">${ic(hidden ? 'eye' : 'eyeoff')}${hidden ? 'Show' : 'Hide'}</button>` : ''}
        <button class="btn sm" data-a="copy">Copy</button>` : s ? '' : `<span class="faint small">${ro ? 'Not filled in.' : 'Not filled in yet: Edit to add it.'}</span>`}</div>` : ''}
    ${k.steps ? steps(x.notes) || `<span class="faint small">${ro ? 'No steps written down.' : 'No steps yet: Edit to write them down.'}</span>` : x.notes ? `<div class="gb-notes">${esc(x.notes)}</div>` : ''}
    <div class="gb-ph"></div>
  </div>`;
}

/** has a date it runs out on, or is the kind of thing that does */
const dated = (x) => !!kindOf(x).dated || !!x.expires;
function formHtml(x) {
  const k = kindOf(x);
  return `<form class="gb-card gb-form hform" data-id="${esc(x.id)}" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">What<input class="field" name="title" required value="${esc(x.title)}"></label>
      <label>Kind<select class="field" name="kind">${Object.entries(GB_KINDS).map(([key, v]) => `<option value="${key}" ${x.kind === key ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      ${k.steps ? '' : `<label>${x.kind === 'roadside' ? 'Phone / number' : 'Code / value'}<input class="field mono" name="value" value="${esc(x.value || '')}" placeholder="${esc(k.hint || '')}"></label>`}
      ${dated(x) ? `<label>Expires<input class="field" type="date" name="expires" value="${esc(x.expires || '')}"></label>` : ''}
      <label style="grid-column:1/-1">${k.steps ? 'Steps (one per line)' : 'Notes'}<textarea class="field" name="notes" rows="${k.steps ? 6 : 3}" data-size="gb-notes"
        placeholder="${k.steps ? 'e.g.\nIgnition on, engine off\nPress the gas pedal slowly three times within five seconds\nThe oil life light flashes, then goes out' : ''}">${esc(x.notes || '')}</textarea></label>
    </div>
    ${dated(x) && dcView() ? `<label class="rl gb-sec"><input type="checkbox" name="dc" ${dcOn() ? '' : 'disabled'} ${(x.expires ? dcView().on.includes(x.id) : dcOn()) ? 'checked' : ''}><span>${ic('bell')}Remind me on Discord<span class="small">${dcOn() ? 'A ping a month before it runs out, and again when it has.' : esc(dcHint())}</span></span></label>` : ''}
    ${k.steps ? '' : `<label class="rl gb-sec"><input type="checkbox" name="secret" ${x.secret ? 'checked' : ''}><span>Hide it on screen<span class="small">Shown as dots until you click Show. People the car is shared with can still see it.</span></span></label>`}
    ${k.how && !k.steps ? `<div class="small faint" style="margin:4px 0 0">${esc(k.how)}</div>` : ''}
    <div class="row" style="margin-top:8px;gap:6px"><button class="btn primary sm">Save</button><button type="button" class="btn sm" data-a="cancel">Cancel</button></div>
  </form>`;
}

export function renderGlovebox(el, t) {
  loadDc();
  const ro = !canEdit(), due = papersDue();
  const have = new Set(ws.glovebox.map(x => x.title.toLowerCase()));
  const presets = PRESETS.filter(([title]) => !have.has(title.toLowerCase()));
  const groups = GROUPS.map(([name, kinds]) => [name, ws.glovebox.filter(x => kinds.includes(x.kind in GB_KINDS ? x.kind : 'other'))])
    .filter(([, list]) => list.length);
  el.innerHTML = `<div class="hist glovebox">
    <h1>Glovebox<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small faint">The stuff that usually lives in the glovebox next to the owner's manual: codes, paperwork and the little how-tos you
      only need once a year. Fluids, tire sizes and part numbers are in <a href="#" id="gb-specs">Quick specs</a>.</p>
    ${due.length ? `<div class="gb-due">${ic('bell')}<span>${due.map(({ x, s }) => `<b>${esc(x.title)}</b> ${esc(paperText(s))}`).join(' · ')}</span></div>` : ''}
    ${groups.length ? groups.map(([name, list]) => `<h3 class="tb-h">${esc(name)}</h3><div class="gb-grid">${list.map(x => GB.edit === x.id && !ro ? formHtml(x) : cardHtml(x, ro)).join('')}</div>`).join('')
      : '<p class="faint">Nothing in the glovebox yet.</p>'}
    ${ro ? '' : `<div class="row" style="margin-top:12px"><button class="btn primary sm" id="gb-add">+ Add your own</button></div>
      ${presets.length ? `<div class="small" style="margin:12px 0 5px">Common ones</div><div class="chips">${presets.map(([title], i) => `<button class="btn sm" data-pre="${i}">+ ${esc(title)}</button>`).join('')}</div>` : ''}`}
  </div>`;
  const redraw = () => renderGlovebox(el, t);
  $('#gb-specs', el).onclick = async (e) => { e.preventDefault(); (await import('./specs.js')).openSpecs(); };
  const add = (title, kind) => {
    const k = GB_KINDS[kind];
    const x = ws.addGlove({ title, kind, secret: !!k.secret });
    GB.edit = x.id;
    redraw();
    setTimeout(() => $(`.gb-form[data-id="${x.id}"] [name=${k.steps ? 'notes' : 'value'}]`, el)?.focus(), 0);
  };
  const addBtn = $('#gb-add', el);
  if (addBtn) addBtn.onclick = () => add('New entry', 'other');
  $$('[data-pre]', el).forEach(b => b.onclick = () => { const [title, kind] = presets[+b.dataset.pre]; add(title, kind); });
  $$('.gb-card[data-id]', el).forEach(card => {
    const x = ws.glove(card.dataset.id);
    if (!x) return;
    const b = (a) => $(`[data-a=${a}]`, card);
    if (card.tagName === 'FORM') {
      card.kind.onchange = () => { ws.updateGlove(x.id, { ...read(card), kind: card.kind.value }); redraw(); };
      card.onsubmit = (e) => {
        e.preventDefault();
        const v = read(card), want = card.dc && !card.dc.disabled && v.expires ? card.dc.checked : null;
        ws.updateGlove(x.id, v);
        GB.edit = null;
        redraw();
        if (want != null && want !== dcView().on.includes(x.id)) setDc({ ...x, ...v }, want);
      };
      b('cancel').onclick = () => { GB.edit = null; redraw(); };
      return;
    }
    $('.gb-ph', card).append(photoStrip({ glove: x.id }, { compact: true }));
    if (b('dc')) b('dc').onclick = () => setDc(x, !dcView().on.includes(x.id));
    if (b('edit')) b('edit').onclick = () => { GB.edit = x.id; redraw(); };
    if (b('del')) b('del').onclick = () => { ws.deleteGlove(x.id); redraw(); trashed(x.id, `“${x.title}”`); };
    if (b('show')) b('show').onclick = () => { GB.shown.has(x.id) ? GB.shown.delete(x.id) : GB.shown.add(x.id); redraw(); };
    if (b('copy')) b('copy').onclick = async () => {
      try { await navigator.clipboard.writeText(String(x.value)); toast(`Copied ${x.title}`); } catch { toast('Couldn\'t copy: select it instead'); GB.shown.add(x.id); redraw(); }
    };
  });
}

function read(f) {
  const out = { title: f.title.value.trim() || 'Entry', notes: f.notes.value.trim() };
  if (f.value) out.value = f.value.value.trim();
  if (f.secret) out.secret = f.secret.checked;
  if (f.expires) out.expires = f.expires.value;
  return out;
}

/** global search: entries whose title / notes match (values only when they aren't hidden) */
export function gloveHits(ql) {
  return ws.glovebox.filter(x => (x.title + ' ' + (x.notes || '') + ' ' + kindOf(x).label + ' ' + (x.secret ? '' : x.value || '')).toLowerCase().includes(ql));
}
