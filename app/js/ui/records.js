// records: the car's service record as one printable document (owner request 38): every job with date, mileage, the work, who did
// it and the cost, plus the receipts / report photos attached to the entries. Printed from a new window (Save as PDF in the dialog).
import { $, car, closeModal, esc, fmtMoney, ic, money, openModal, pname, toast, ws } from '../main.js';
import { BY, KIND, STATUS, fileUrl, fmtDate, jobCostText } from './history.js';
import { jobMoney } from '../workspace.js';
import { specRows } from './specs.js';

const R_CSS = `body{font:12.5px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:860px;margin:18px auto;padding:0 14px}
h1{font-size:22px;margin:0}h2{font-size:13px;margin:18px 0 6px;padding-bottom:3px;border-bottom:2px solid #111;text-transform:uppercase;letter-spacing:.05em}
.sub{color:#444;margin:2px 0 10px}.mono{font-family:Consolas,monospace}.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:4px 16px;margin:8px 0}
.facts div{border-bottom:1px solid #ccc;padding:2px 0}.facts b{display:block;font-size:10px;color:#666;font-weight:400;text-transform:uppercase}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ccc;padding:5px 6px;text-align:left;vertical-align:top}th{font-size:10px;text-transform:uppercase;color:#555;border-bottom:2px solid #111}
td.num{text-align:right;white-space:nowrap}tr.job{break-inside:avoid}.det{color:#444;font-size:11.5px;margin-top:2px;white-space:pre-wrap}.tag{font-size:10px;border:1px solid #999;border-radius:3px;padding:0 4px;margin-left:4px;color:#444}
.tot td{border-top:2px solid #111;font-weight:600}.rc{break-inside:avoid;margin:10px 0 16px}.rc h3{font-size:12.5px;margin:0 0 6px}.rc img{max-width:100%;max-height:960px;border:1px solid #bbb;display:block;margin:4px 0}
.rc .pdf{color:#555;font-size:11px}.specs{columns:2;column-gap:28px}.specs div{break-inside:avoid;border-bottom:1px dotted #bbb;padding:2px 0;display:flex;justify-content:space-between;gap:10px}
.foot{color:#888;font-size:10px;margin-top:22px}.page{break-before:page}@media print{body{margin:0}a{color:#111;text-decoration:none}}`;

export function serviceRecordDialog() {
  const all = ws.history, done = all.filter(e => e.status === 'done');
  const years = [...new Set(done.map(e => (e.date || '').slice(0, 4)).filter(Boolean))].sort();
  const withDocs = done.filter(e => (e.docs || []).length).length;
  if (!done.length) return toast('No finished jobs in the service history yet');
  openModal('Service record', `<div class="small" style="margin-bottom:8px">The full service history of <b>${esc(car.name)}</b> as one document: print it, or pick
      <i>Save as PDF</i> in the print dialog (for a buyer, a shop or your records).</div>
    <div class="checklist-box">
      <label>From <select class="field" id="sr-from" style="width:auto"><option value="">the first job</option>${years.map(y => `<option>${y}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="sr-open"> Jobs in progress and planned too (${all.length - done.length})</label>
      <label><input type="checkbox" id="sr-notes" checked> Notes and parts of each job</label>
      <label><input type="checkbox" id="sr-cost" checked> Costs and the total</label>
      <label><input type="checkbox" id="sr-docs" ${withDocs ? 'checked' : 'disabled'}> Receipts and report photos (${withDocs} job${withDocs === 1 ? '' : 's'} with files)</label>
      <label><input type="checkbox" id="sr-specs" ${specRows().some(r => r.v) ? 'checked' : 'disabled'}> Quick specs</label>
      <label><input type="checkbox" id="sr-vin" ${String(car.vin || '').trim() ? 'checked' : 'disabled'}> VIN</label>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="sr-x">Cancel</button><button class="btn primary" id="sr-go">${ic('page')}Print / Save as PDF…</button></div>`, true);
  $('#sr-x').onclick = closeModal;
  $('#sr-go').onclick = async () => {
    const opt = { from: $('#sr-from').value, open: $('#sr-open').checked, notes: $('#sr-notes').checked, cost: $('#sr-cost').checked,
      docs: $('#sr-docs').checked, specs: $('#sr-specs').checked, vin: $('#sr-vin').checked };
    const w = window.open('', '_blank');   // inside the click, so pop-up blockers allow it
    if (!w) return toast('The browser blocked the print window. Allow pop-ups for Peeg and try again.');
    closeModal();
    w.document.open();
    w.document.write(serviceRecordHtml(opt));
    w.document.close();
    // wait for the receipt pictures before the print dialog
    await Promise.all([...w.document.images].map(i => (i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 15000); }))));
    setTimeout(() => w.print(), 200);
  };
}

/** a doc's picture for print: the photo (or its JPEG copy for HEIC), a PDF's preview of page 1 */
const docImg = (d) => (String(d.type || '').startsWith('image/') ? (d.view || d.id) : d.thumb);

export function serviceRecordHtml(opt) {
  const jobs = ws.history.filter(e => (opt.open || e.status === 'done') && (!opt.from || (e.date || '') >= opt.from))
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
  const byId = new Map(ws.shopping.map(s => [s.id, s])), seen = new Set();   // shopping-list items in a job count once
  const spent = jobs.filter(e => e.status !== 'planned' && !e.refs?.projectSummary).reduce((s, e) => s + jobMoney(e, byId, seen).counted, 0);
  const miles = jobs.map(e => parseInt(String(e.mileage).replace(/\D/g, ''), 10)).filter(n => !isNaN(n));
  const name = [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ');
  const who = (e) => [e.by === 'me' ? 'Owner' : BY[e.by] || e.by, e.who].filter(Boolean).join(': ');   // "Me" means nothing to a buyer
  const rows = jobs.map(e => {
    const det = opt.notes ? [(e.parts || []).length ? 'Parts: ' + e.parts.map(pname).join(', ') : '', (e.notes || '').trim().slice(0, 900)].filter(Boolean).join('\n') : '';
    return `<tr class="job"><td style="white-space:nowrap">${esc(e.date ? fmtDate(e.date) : '—')}</td><td class="num">${esc(e.mileage ? Number(String(e.mileage).replace(/\D/g, '')).toLocaleString() : '')}</td>
      <td><b>${esc(e.title || '(untitled job)')}</b><span class="tag">${esc(KIND[e.kind] || e.kind || '')}</span>${e.status !== 'done' ? `<span class="tag">${esc(STATUS[e.status] || e.status)}</span>` : ''}
        ${det ? `<div class="det">${esc(det)}</div>` : ''}${(e.docs || []).length ? `<div class="det">${e.docs.length} file${e.docs.length === 1 ? '' : 's'} attached</div>` : ''}</td>
      <td>${esc(who(e))}</td>${opt.cost ? `<td class="num">${esc(jobCostText(e))}</td>` : ''}</tr>`;
  }).join('');
  const receipts = opt.docs ? jobs.filter(e => (e.docs || []).length).map(e => `<div class="rc"><h3>${esc(e.date ? fmtDate(e.date) : '')} · ${esc(e.title || '')}</h3>
    ${e.docs.map(d => { const src = docImg(d); return `${src ? `<img src="${esc(fileUrl(src))}" alt="${esc(d.name || '')}">` : ''}${String(d.type || '').includes('pdf') ? `<div class="pdf">PDF: ${esc(d.name || '')}${d.pages ? ` (${d.pages} page${d.pages === 1 ? '' : 's'}; first page shown)` : ''}</div>` : ''}`; }).join('')}</div>`).join('') : '';
  const specs = opt.specs ? specRows().filter(r => r.v) : [];
  return `<!doctype html><meta charset="utf-8"><title>${esc(car.name)} · service record</title><style>${R_CSS}</style>
    <h1>Service record</h1>
    <div class="sub">${esc(car.name)}${name && name !== car.name ? ' · ' + esc(name) : ''}</div>
    <div class="facts">
      ${opt.vin && car.vin ? `<div><b>VIN</b><span class="mono">${esc(car.vin)}</span></div>` : ''}
      ${car.engine ? `<div><b>Engine</b>${esc(car.engine)}</div>` : ''}${car.trans ? `<div><b>Transmission</b>${esc(car.trans)}</div>` : ''}
      ${car.mileage ? `<div><b>Odometer</b>${esc(Number(String(car.mileage).replace(/\D/g, '')).toLocaleString())} mi</div>` : ''}
      <div><b>Jobs</b>${jobs.length}${jobs.length ? ` · ${esc(fmtDate(jobs[0].date))} – ${esc(fmtDate(jobs[jobs.length - 1].date))}` : ''}</div>
      ${miles.length > 1 ? `<div><b>Mileage covered</b>${Math.min(...miles).toLocaleString()} – ${Math.max(...miles).toLocaleString()} mi</div>` : ''}
      ${opt.cost ? `<div><b>Spent on these jobs</b>${fmtMoney(spent)}</div>` : ''}
    </div>
    ${specs.length ? `<h2>Specs</h2><div class="specs">${specs.map(r => `<div><span>${esc(r.label)}</span><b>${esc(r.v)}</b></div>`).join('')}</div>` : ''}
    <h2>History</h2>
    <table><thead><tr><th>Date</th><th style="text-align:right">Mileage</th><th>Work</th><th>Done by</th>${opt.cost ? '<th style="text-align:right">Cost</th>' : ''}</tr></thead>
      <tbody>${rows || `<tr><td colspan="5">No jobs${opt.from ? ' since ' + esc(opt.from) : ''}.</td></tr>`}</tbody>
      ${opt.cost && jobs.length ? `<tfoot><tr class="tot"><td colspan="4">Total${opt.open ? ' (planned jobs not counted)' : ''}</td><td class="num">${fmtMoney(spent)}</td></tr></tfoot>` : ''}</table>
    ${receipts ? `<h2 class="page">Receipts and reports</h2>${receipts}` : ''}
    <div class="foot">Made with Peeg ${esc(new Date().toLocaleDateString())}. From the owner's own records; not a vehicle history report.</div>`;
}
