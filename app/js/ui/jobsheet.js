// jobsheet: split out of main.js (owner request 38); shared helpers and state come from main.js
import { MANUAL_LABEL, Manual } from '../manual.js';
import { asText as diagText, isDiag } from '../diag.js';
import { $, car, cleanHtml, closeModal, esc, ic, manual, openModal, pname, toast, toolbox, ws } from '../main.js';
import { renderMarkdown } from './notes.js';
import { torqueOf } from './torque.js';

// ---------------------------------------------------------------- Printable job sheet (owner request 37)
// One sheet to take to the car: steps with tick boxes, parts with part numbers, tools, notes, a blank notes box and (optionally)
// the full manual pages. Built from a project or a single checklist; printed from a new window like manual pages are.
const JS_CSS = `body{font:13px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:820px;margin:18px auto;padding:0 14px}
h1{font-size:20px;margin:0 0 2px}h2{font-size:14px;margin:16px 0 6px;padding-bottom:3px;border-bottom:2px solid #111;text-transform:uppercase;letter-spacing:.04em}
h3{font-size:13px;margin:10px 0 4px}.sub{color:#555;margin-bottom:8px}.blanks{display:flex;gap:18px;margin:8px 0 4px}.blanks span{flex:1;border-bottom:1px solid #888;padding-top:14px;color:#555;font-size:11px}
ul.ck{list-style:none;padding:0;margin:0}ul.ck li{display:flex;gap:8px;padding:4px 0;border-bottom:1px solid #ddd;break-inside:avoid}
.bx{flex:none;width:12px;height:12px;border:1.5px solid #111;margin-top:2px;border-radius:2px;text-align:center;font-size:10px;line-height:11px}
li.done{color:#777}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eee;font-size:11px}
.mono{font-family:Consolas,monospace}.goal{border-left:3px solid #111;padding:4px 10px;margin:8px 0;white-space:pre-wrap}.lines div{border-bottom:1px solid #bbb;height:26px}
.note{border:1px solid #ccc;padding:6px 10px;margin:6px 0;break-inside:avoid}.page{break-before:page}.page img{max-width:100%}.foot{color:#888;font-size:10px;margin-top:20px}
pre{white-space:pre-wrap;font:12px Consolas,monospace}@media print{body{margin:0}a{color:#111;text-decoration:none}}`;
export function jobSheetDialog(spec) {
  const hasPages = (spec.manuals || []).length > 0, hasNotes = (spec.notes || []).length > 0;
  openModal('Print a job sheet', `<div class="small" style="margin-bottom:8px">A sheet to take to the car: <b>${esc(spec.title)}</b>.</div>
    <div class="checklist-box">
      <label><input type="checkbox" id="js-done" checked> Steps already done (shown greyed out)</label>
      ${hasNotes ? '<label><input type="checkbox" id="js-notes" checked> Notes</label>' : ''}
      ${hasPages ? `<label><input type="checkbox" id="js-pages"> Full text of the ${spec.manuals.length} manual page${spec.manuals.length === 1 ? '' : 's'} (more paper)</label>` : ''}
      <label><input type="checkbox" id="js-lines" checked> Blank lines for notes at the car</label>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="js-x">Cancel</button><button class="btn primary" id="js-go">${ic('page')}Print…</button></div>`, true);
  $('#js-x').onclick = closeModal;
  $('#js-go').onclick = async () => {
    const opt = { done: $('#js-done').checked, notes: !!$('#js-notes')?.checked, pages: !!$('#js-pages')?.checked, lines: $('#js-lines').checked };
    const w = window.open('', '_blank');   // open now (inside the click) so pop-up blockers allow it
    if (!w) return toast('The browser blocked the print window. Allow pop-ups for Peeg and try again.');
    w.document.write(`<title>${esc(spec.title)}</title><p style="font-family:sans-serif">Building the job sheet…</p>`);
    closeModal();
    let pages = [];
    if (opt.pages) pages = await Promise.all(spec.manuals.map(x => manual.page(x.m, x.p).then(pg => ({ ...x, pg })).catch(() => ({ ...x, pg: null }))));
    w.document.open();
    w.document.write(jobSheetHtml(spec, opt, pages));
    w.document.close();
    setTimeout(() => w.print(), 500);
  };
}
function jobSheetHtml(spec, opt, pages) {
  const vin = String(car.vin || '').trim();
  const steps = (spec.checklists || []).map(c => {
    if (isDiag(c)) return `<h3>${esc(c.title)}</h3><pre>${esc(diagText(c))}</pre>`;
    const items = c.items.filter(i => opt.done || !i.done);
    return `<h3>${esc(c.title)} <small style="color:#666;font-weight:400">${c.items.filter(i => i.done).length}/${c.items.length} done</small></h3>
      <ul class="ck">${items.map(i => `<li class="${i.done ? 'done' : ''}"><span class="bx">${i.done ? '&#10003;' : ''}</span><span>${esc(i.text)}</span></li>`).join('') || '<li>No steps left.</li>'}</ul>`;
  }).join('');
  const shop = (spec.shopping || []).filter(x => x.kind !== 'tool');
  const tools = [...(spec.tools || []), ...(spec.shopping || []).filter(x => x.kind === 'tool').map(x => x.name + (x.status === 'need' ? ' (to buy)' : ''))];
  const st = { need: 'To buy', ordered: 'Ordered', have: 'Have it' };
  const tq = (spec.parts || []).flatMap(pid => torqueOf(pid).map(r => ({ ...r, part: pname(pid) })));
  return `<!doctype html><meta charset="utf-8"><title>${esc(spec.title)} · job sheet</title><style>${JS_CSS}</style>
    <h1>${esc(spec.title)}</h1>
    <div class="sub">${esc(car.name)} · ${esc([car.year, car.make, car.model, car.trim].filter(Boolean).join(' '))}${car.engine ? ' · ' + esc(car.engine) : ''}${vin ? ` · VIN <span class="mono">${esc(vin)}</span>` : ''}</div>
    <div class="blanks"><span>Date</span><span>Mileage</span><span>Time in / out</span><span>Done by</span></div>
    ${spec.goal ? `<h2>Goal</h2><div class="goal">${esc(spec.goal)}</div>` : ''}
    ${(spec.parts || []).length ? `<div class="sub" style="margin-top:8px"><b>Parts of the car:</b> ${spec.parts.map(pid => esc(pname(pid))).join(', ')}</div>` : ''}
    ${steps ? `<h2>Steps</h2>${steps}` : ''}
    ${shop.length ? `<h2>Parts &amp; supplies</h2><table><tr><th style="width:18px"></th><th>Item</th><th>Qty</th><th>Part number</th><th>Source</th><th>Status</th></tr>
      ${shop.map(x => `<tr><td><span class="bx" style="display:inline-block">${x.status === 'have' ? '&#10003;' : ''}</span></td><td>${esc(x.name || '(unnamed)')}${x.notes ? `<div style="color:#666;font-size:11px">${esc(x.notes.slice(0, 160))}</div>` : ''}</td><td>${esc(x.qty || 1)}</td><td class="mono">${esc(x.pn || '')}</td><td>${esc(x.source || '')}</td><td>${esc(st[x.status] || x.status || '')}</td></tr>`).join('')}</table>` : ''}
    ${tq.length ? `<h2>Torque specs</h2><table><tr><th>Part</th><th>What</th><th>Torque</th></tr>
      ${tq.map(r => `<tr><td>${esc(r.part)}</td><td>${esc(r.what)}</td><td class="mono">${esc(r.v)}</td></tr>`).join('')}</table>` : ''}
    ${tools.length ? `<h2>Tools</h2><ul class="ck">${tools.map(t => `<li><span class="bx"></span><span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
    ${(spec.manuals || []).length ? `<h2>Manual pages</h2><ul>${spec.manuals.map(x => `<li>${esc(x.title || 'Manual page')} <span style="color:#666">(${esc(MANUAL_LABEL[x.m] || x.m)})</span></li>`).join('')}</ul>` : ''}
    ${opt.notes && (spec.notes || []).length ? `<h2>Notes</h2>${spec.notes.map(n => `<div class="note"><b>${esc(n.title)}</b>${cleanHtml(renderMarkdown(n.body || ''))}</div>`).join('')}` : ''}
    ${opt.lines ? `<h2>Notes at the car</h2><div class="lines">${'<div></div>'.repeat(8)}</div>` : ''}
    <div class="foot">Printed from Peeg ${esc(new Date().toLocaleString())}</div>
    ${pages.map(x => `<div class="page"><h2>${esc(x.pg?.title || x.title || 'Manual page')}</h2>${x.pg ? cleanHtml(x.pg.html) : '<p>This page could not be loaded.</p>'}</div>`).join('')}`;
}
export function projectSheet(p) {
  const L = ws.linked(p.id);
  return { title: p.title, goal: p.goal || '', parts: p.parts || [], checklists: L.checklists, shopping: L.shopping, notes: L.notes, manuals: p.manuals || [],
    tools: (p.tools || []).map(r => toolbox.tool(r.id)?.name || r.name).filter(Boolean) };
}
export function checklistSheet(c) {
  const pj = c.project && ws.project(c.project);
  const notes = [...new Set([...(c.part ? ws.notesForPart(c.part) : []), ...ws.notes.filter(n => pj && n.project === pj.id)])];
  return { title: c.title, parts: c.part ? [c.part] : [], checklists: [c], notes, manuals: c.src ? [{ m: c.src.m, p: c.src.p, title: c.title }] : [],
    shopping: ws.shopping.filter(x => x.status !== 'have' && ((c.part && x.part === c.part) || (pj && x.project === pj.id))) };
}
