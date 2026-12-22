// glovebox: what usually sits in the glovebox next to the owner's manual (owner request 45): the radio code, key code, wheel lock key,
// alarm code, paint code, warranty, roadside assistance, insurance, and how-tos / resets (oil life, TPMS, clock, HomeLink…).
// ws.glovebox = [{ id, kind, title, value, notes, secret, by, created, updated }]; photos of an entry (the radio code card…) are
// ws.photos with `glove: id`. `secret` only hides the value on screen: everyone the car is shared with can still open it.
import { $, $$, canEdit, car, esc, ic, openTab, toast, ws } from '../main.js';
import { photoStrip } from './photos.js';
import { trashed } from './trash.js';

export const GB_KINDS = {
  radio: { code: true, label: 'Radio code', secret: true, hint: 'e.g. 4831',
    how: 'Usually on a card in the owner\'s manual pouch or a sticker on the radio; a dealer can look it up from the radio\'s serial number.' },
  key: { code: true, label: 'Key code', secret: true, hint: 'the number a locksmith cuts a new key from', how: 'On a metal tag that came with the keys, or in the sales paperwork.' },
  wheellock: { code: true, label: 'Wheel lock key', hint: 'the number on the lock key card', how: 'Lets you order a new lock key if the one in the glovebox goes missing.' },
  alarm: { code: true, label: 'Alarm / immobilizer', secret: true, hint: 'PIN or override code' },
  paint: { code: true, label: 'Paint code', hint: 'e.g. WA8555', how: 'On the door jamb or trunk sticker (GM: the service parts label in the trunk or glovebox, after WA or U).' },
  warranty: { label: 'Warranty', hint: 'e.g. powertrain 5 yr / 60k mi, ends 2027-06' },
  roadside: { label: 'Roadside assistance', hint: 'phone number and member number' },
  insurance: { label: 'Insurance', hint: 'company and policy number' },
  howto: { label: 'How-to / reset', steps: true },
  other: { label: 'Other', hint: '' },
};
const GROUPS = [['Codes', ['radio', 'key', 'wheellock', 'alarm', 'paint']], ['Paperwork', ['warranty', 'roadside', 'insurance']],
  ['How-tos and resets', ['howto']], ['Other', ['other']]];
const PRESETS = [['Radio code', 'radio'], ['Key code', 'key'], ['Wheel lock key', 'wheellock'], ['Alarm / immobilizer code', 'alarm'],
  ['Paint code', 'paint'], ['Warranty', 'warranty'], ['Roadside assistance', 'roadside'], ['Insurance', 'insurance'],
  ['Oil life reset', 'howto'], ['Tire pressure light (TPMS) reset', 'howto'], ['Set the clock', 'howto'], ['Power window auto-up relearn', 'howto'],
  ['Garage door opener (HomeLink)', 'howto'], ['Where the spare and jack are', 'howto'], ['Key fob battery', 'other']];

const GB = { shown: new Set(), edit: null };   // values shown on screen this visit; the entry being edited
const kindOf = (x) => GB_KINDS[x.kind] || GB_KINDS.other;

export function openGlovebox(edit) {
  if (edit) GB.edit = edit;
  openTab({ id: 'glovebox', type: 'glovebox', title: 'Glovebox' });
}

/** a few lines for Quick items */
export function gloveCard(limit = 5) {
  const list = ws.glovebox.filter(x => x.kind !== 'howto' && String(x.value || '').trim());
  const how = ws.glovebox.filter(x => x.kind === 'howto').length;
  if (!ws.glovebox.length) return '<div class="small faint">Radio code, key code, paint code, warranty, resets… Open it to add them.</div>';
  return list.slice(0, limit).map(x => `<div class="qi-row" data-open="glovebox"><span>${esc(x.title)}</span><span class="qi-v${kindOf(x).code ? ' mono' : ''}">${x.secret ? '••••' : esc(String(x.value).length > 18 ? String(x.value).slice(0, 17) + '…' : x.value)}</span></div>`).join('')
    + (how || list.length > limit ? `<div class="small faint">${list.length > limit ? `+${list.length - limit} more` : ''}${list.length > limit && how ? ' · ' : ''}${how ? `${how} how-to${how === 1 ? '' : 's'}` : ''}</div>` : '');
}

const steps = (t) => {
  const lines = String(t || '').split(/\n+/).map(s => s.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean);
  return lines.length > 1 ? `<ol class="gb-steps">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : lines.length ? `<div class="gb-notes">${esc(lines[0])}</div>` : '';
};

function cardHtml(x, ro) {
  const k = kindOf(x), v = String(x.value || '');
  const hidden = x.secret && !GB.shown.has(x.id);
  return `<div class="gb-card" data-id="${esc(x.id)}">
    <div class="gb-top"><b>${esc(x.title)}</b><span class="faint small">${esc(k.label)}</span><span class="spacer"></span>
      ${ro ? '' : `<button class="btn sm" data-a="edit">Edit</button><button class="btn sm" data-a="del" title="Delete (it goes to the trash)">✕</button>`}</div>
    ${!k.steps || v ? `<div class="gb-val">${v ? `<span class="${k.code ? 'mono gb-code' : 'gb-txt'}">${hidden ? '••••••' : esc(v)}</span>
        ${x.secret ? `<button class="btn sm" data-a="show" title="${hidden ? 'Show it' : 'Hide it'}">${ic(hidden ? 'eye' : 'eyeoff')}${hidden ? 'Show' : 'Hide'}</button>` : ''}
        <button class="btn sm" data-a="copy">Copy</button>` : `<span class="faint small">${ro ? 'Not filled in.' : 'Not filled in yet: Edit to add it.'}</span>`}</div>` : ''}
    ${k.steps ? steps(x.notes) || `<span class="faint small">${ro ? 'No steps written down.' : 'No steps yet: Edit to write them down.'}</span>` : x.notes ? `<div class="gb-notes">${esc(x.notes)}</div>` : ''}
    <div class="gb-ph"></div>
  </div>`;
}

function formHtml(x) {
  const k = kindOf(x);
  return `<form class="gb-card gb-form hform" data-id="${esc(x.id)}" autocomplete="off"><div class="hgrid">
      <label style="grid-column:span 2">What<input class="field" name="title" required value="${esc(x.title)}"></label>
      <label>Kind<select class="field" name="kind">${Object.entries(GB_KINDS).map(([key, v]) => `<option value="${key}" ${x.kind === key ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      ${k.steps ? '' : `<label>${x.kind === 'roadside' ? 'Phone / number' : 'Code / value'}<input class="field mono" name="value" value="${esc(x.value || '')}" placeholder="${esc(k.hint || '')}"></label>`}
      <label style="grid-column:1/-1">${k.steps ? 'Steps (one per line)' : 'Notes'}<textarea class="field" name="notes" rows="${k.steps ? 6 : 3}" data-size="gb-notes"
        placeholder="${k.steps ? 'e.g.\nIgnition on, engine off\nPress the gas pedal slowly three times within five seconds\nThe oil life light flashes, then goes out' : ''}">${esc(x.notes || '')}</textarea></label>
    </div>
    ${k.steps ? '' : `<label class="rl gb-sec"><input type="checkbox" name="secret" ${x.secret ? 'checked' : ''}><span>Hide it on screen<span class="small">Shown as dots until you click Show. People the car is shared with can still see it.</span></span></label>`}
    ${k.how && !k.steps ? `<div class="small faint" style="margin:4px 0 0">${esc(k.how)}</div>` : ''}
    <div class="row" style="margin-top:8px;gap:6px"><button class="btn primary sm">Save</button><button type="button" class="btn sm" data-a="cancel">Cancel</button></div>
  </form>`;
}

export function renderGlovebox(el, t) {
  const ro = !canEdit();
  const have = new Set(ws.glovebox.map(x => x.title.toLowerCase()));
  const presets = PRESETS.filter(([title]) => !have.has(title.toLowerCase()));
  const groups = GROUPS.map(([name, kinds]) => [name, ws.glovebox.filter(x => kinds.includes(x.kind in GB_KINDS ? x.kind : 'other'))])
    .filter(([, list]) => list.length);
  el.innerHTML = `<div class="hist glovebox">
    <h1>Glovebox<span class="h-car"> · ${esc(car.name)}</span></h1>
    <p class="small faint">The stuff that usually lives in the glovebox next to the owner's manual: codes, paperwork and the little how-tos you
      only need once a year. Fluids, tire sizes and part numbers are in <a href="#" id="gb-specs">Quick specs</a>.</p>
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
        ws.updateGlove(x.id, read(card));
        GB.edit = null;
        redraw();
      };
      b('cancel').onclick = () => { GB.edit = null; redraw(); };
      return;
    }
    $('.gb-ph', card).append(photoStrip({ glove: x.id }, { compact: true }));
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
  return out;
}

/** global search: entries whose title / notes match (values only when they aren't hidden) */
export function gloveHits(ql) {
  return ws.glovebox.filter(x => (x.title + ' ' + (x.notes || '') + ' ' + kindOf(x).label + ' ' + (x.secret ? '' : x.value || '')).toLowerCase().includes(ql));
}
