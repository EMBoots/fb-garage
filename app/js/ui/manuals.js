// manuals: split out of main.js (owner request 38); shared helpers and state come from main.js
import { MANUAL_LABEL, Manual, manualFits } from '../manual.js';
import { $, $$, I, api, canEdit, car, carChanged, esc, garage, h, mBadge, manual, manualCrit, me, openModal, renderLeft, renderProps, store, toast, updateStatus } from '../main.js';

// ================================================================ manuals: list + upload
export const canUpload = () => !!me && (me.admin || (me.perms || []).includes('manuals.upload'));
const canRemoveManuals = () => !!me && (me.admin || (me.perms || []).includes('manuals.remove'));   // also needed to replace an installed one
const UPLOAD_CHUNK = 8 * 1024 * 1024;
const manualJobs = { attach: {}, link: {}, linked: {}, seen: new Set(), timer: null, queue: [], running: false };
export const fmtSize = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

async function reloadManuals() {
  await manual.load();
  if (!car) return;
  manual.use(car.manuals || []);
  renderLeft();
  renderProps();
  updateStatus();
}
export function openManuals() {
  openModal('Manuals', `<div class="mn-split"><div class="mn-main"><div id="mn-table"></div><div class="acc-sec">Upload a manual</div><div id="mn-up"></div></div>
    <div id="mn-lemon"></div></div>`, true);
  drawManualTable();
  const up = $('#mn-up');
  if (!canUpload()) {
    up.innerHTML = `<p class="small">Adding manuals needs the <b>Add manuals</b> permission (the Manual adder or Manual management role). Ask an admin to give your account a role that has it.</p>`;
    return;
  }
  const pick = (id, extra) => `<input type="file" id="${id}" ${extra} style="position:absolute;inset:0;opacity:0;cursor:pointer">`;
  up.innerHTML = `<p class="small" style="margin:0 0 6px">Pick the manuals' <b>.zip</b> files exactly as you downloaded them from LEMON Manuals (one, several,
      or a whole folder of them), or drop them here. Each is uploaded, checked, then unpacked and indexed for search on the server (a minute or two for a big manual).</p>
    <div class="row" style="flex-wrap:wrap;gap:6px">
      <label class="btn primary" style="position:relative;overflow:hidden">Choose zips…${pick('mn-file', 'accept=".zip,application/zip" multiple')}</label>
      <label class="btn" style="position:relative;overflow:hidden">Choose a folder…${pick('mn-dir', 'webkitdirectory')}</label>
      <button class="btn" id="mn-lemon-b" title="Browse LEMON Manuals beside this list; its Download goes straight to the server">Find on LEMON Manuals…</button></div>
    <label class="row small mn-opt" style="margin-top:8px"><input type="checkbox" id="mn-auto" ${store.get('mnAuto', true) ? 'checked' : ''}>
      <span>Install each one right away with the name it suggests (skips manuals that are already installed)</span></label>
    <label class="row small mn-opt"><input type="checkbox" id="mn-link" ${store.get('mnLink', true) ? 'checked' : ''}>
      <span>Then link it to every car of mine it fits (same make and model, model year within the car's generation or two years)</span></label>
    <div id="mn-jobs" style="margin-top:8px"></div>`;
  const go = (list) => uploadManuals([...list].filter(f => /\.zip$/i.test(f.name)));
  $('#mn-file').onchange = (e) => { go(e.target.files); e.target.value = ''; };
  $('#mn-dir').onchange = (e) => { go(e.target.files); e.target.value = ''; };
  $('#mn-lemon-b').onclick = () => toggleLemon();
  $('#mn-auto').onchange = (e) => store.set('mnAuto', e.target.checked);
  $('#mn-link').onchange = (e) => store.set('mnLink', e.target.checked);
  const modal = up.closest('.modal') || up;
  modal.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); up.classList.add('drop-on'); } });
  modal.addEventListener('dragleave', (e) => { if (!modal.contains(e.relatedTarget)) up.classList.remove('drop-on'); });
  modal.addEventListener('drop', (e) => { e.preventDefault(); up.classList.remove('drop-on'); go(e.dataTransfer.files); });
  refreshManualJobs();
}
function drawManualTable() {
  const box = $('#mn-table');
  if (!box) return;
  const inst = manual.data?.manuals || {};
  const keys = Object.keys(MANUAL_LABEL);
  box.innerHTML = keys.length ? `<table class="stable"><thead><tr><th>Manual</th><th>Status</th><th>This car</th><th></th></tr></thead><tbody>${keys.map(k => `<tr data-k="${esc(k)}">
      <td>${esc(MANUAL_LABEL[k])} ${mBadge(k)}</td>
      <td class="small">${inst[k] ? 'installed' : '<span style="color:var(--orange-t)">not installed: upload its zip</span>'}</td>
      <td class="small">${(car?.manuals || []).includes(k) ? 'linked' : '–'}</td>
      <td style="text-align:right">${canRemoveManuals() ? '<button class="btn sm danger" data-a="rm">Remove</button>' : ''}</td></tr>`).join('')}</tbody></table>
    <p class="small" style="margin-top:6px">Link a manual to a car under <b>Car settings › Manuals</b>.</p>` : '<div class="empty">No manuals yet.</div>';
  $$('[data-a=rm]', box).forEach(b => b.onclick = async () => {
    const k = b.closest('tr').dataset.k;
    if (!confirm(`Remove “${MANUAL_LABEL[k]}”? Its files are deleted from the server for everyone. Notes and lists stay. You can upload the zip again later.`)) return;
    try { await api('/api/manuals/' + k, { method: 'DELETE' }); delete MANUAL_LABEL[k]; await reloadManuals(); drawManualTable(); toast('Manual removed'); }
    catch (er) { toast(er.message); }
  });
}
/** LEMON Manuals' own site in a frame (served by Peeg under /lemon/, scripts removed), in a column to the right of the manuals list
 *  (the dialog widens: `.modal-card.mn-side`; stacked on phones). Starts at the open car's make and year. Its "Download manual" goes
 *  to the server as an upload job, which the list on the left then shows and links like a bulk upload. */
export function toggleLemon() {
  const box = $('#mn-lemon'), card = $('.modal-card');
  if (box.firstChild) { box.innerHTML = ''; card.classList.remove('mn-side'); $('#mn-lemon-b').classList.remove('on'); return; }
  const start = car?.make && +car.year ? `/lemon/${encodeURIComponent(car.make.trim())}/${+car.year}/` : '/lemon/';
  box.innerHTML = `<div class="mn-lemon-h"><b>LEMON Manuals</b>
      <a href="/lemon/" target="mn-lemon-f" class="small">Home</a>
      <button class="btn sm" id="mn-lemon-x" title="Close LEMON Manuals" style="margin-left:auto">Close</button></div>
    <div class="small mn-lemon-tip">Open the manual, click its <b>Download .zip</b> link, type the word the site asks for and click
      <b>Download manual</b>: it downloads to the server, installs itself and is linked to your cars it fits. Its progress shows under <b>Upload a manual</b>.</div>
    <iframe name="mn-lemon-f" class="mn-lemon-f" src="${esc(start)}" title="LEMON Manuals"></iframe>`;
  $('#mn-lemon-x').onclick = () => toggleLemon();
  card.classList.add('mn-side');
  $('#mn-lemon-b').classList.add('on');
  refreshManualJobs();
}
/** Uploads LEMON zips one after another (a batch can be dozens of manuals; one at a time keeps the server and the link calm).
 *  With "install right away" the server installs each as soon as it's checked, so closing the tab after the last upload is fine. */
async function uploadManuals(files) {
  if (!files.length) return toast("Pick the manuals' .zip files");
  const auto = $('#mn-auto') ? $('#mn-auto').checked : files.length > 1;
  const link = auto && ($('#mn-link') ? $('#mn-link').checked : true);
  manualJobs.queue = manualJobs.queue.concat(files.map(f => ({ f, auto, link })));
  if (manualJobs.running) return refreshManualJobs();
  manualJobs.running = true;
  while (manualJobs.queue.length) {
    const { f, auto, link } = manualJobs.queue.shift();
    await uploadManual(f, auto, link);
  }
  manualJobs.running = false;
  refreshManualJobs();
}
async function uploadManual(file, auto = false, link = false) {
  if (!/\.zip$/i.test(file.name)) return toast("Pick the manual's .zip file");
  let job;
  try { job = await api('/api/manuals/uploads', { method: 'POST', body: { name: file.name, size: file.size, auto } }); }
  catch (er) { return toast(er.message); }
  if (auto) manualJobs.link[job.id] = link;
  else if (car && canEdit()) manualJobs.attach[job.id] = true;
  await refreshManualJobs();
  try {
    let off = 0;
    while (off < file.size) {
      const r = await fetch(`/api/manuals/uploads/${job.id}?offset=${off}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(off, off + UPLOAD_CHUNK) });
      const j = await r.json();
      if (!r.ok && r.status !== 409) throw new Error(j.error || r.statusText);
      off = j.received;
      const bar = $(`[data-j="${job.id}"]`);
      if (bar) { $('.progress > div', bar).style.width = (100 * off / file.size).toFixed(1) + '%'; $('.up-n', bar).textContent = `${fmtSize(off)} of ${fmtSize(file.size)}`; }
    }
  } catch (er) {
    if (manualJobs.cancelled?.has(job.id)) toast('Upload cancelled');
    else {
      toast('Upload failed: ' + er.message);
      await api(`/api/manuals/uploads/${job.id}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  if (!$('#mn-jobs') && !auto) toast('Manual uploaded. Open Garage › Manuals… to install it.');
  refreshManualJobs();
}
/** links a freshly installed manual to every car of mine (that I can edit) it fits; returns the names of those cars */
async function linkManualToCars(key) {
  const names = [];
  for (const c of garage.cars) {
    if (c.role === 'view' || (c.manuals || []).includes(key) || !manualFits(key, manualCrit(c))) continue;
    c.manuals = [...(c.manuals || []), key];
    names.push(c.nickname || c.name);
    if (c === car) { manual.use(car.manuals); carChanged(); continue; }
    await api('/api/cars/' + c.id, { method: 'PUT', body: { manuals: c.manuals } }).catch(er => toast(`Couldn't link it to ${c.name}: ${er.message}`));
  }
  return names;
}
async function refreshManualJobs() {
  clearTimeout(manualJobs.timer);
  const box = $('#mn-jobs');
  let jobs;
  try { jobs = (await api('/api/manuals/uploads')).filter(j => j.user === me.user); } catch { return; }
  if (!manualJobs.started) {   // finished before this page was loaded: already handled then
    manualJobs.started = true;
    for (const j of jobs) if (['done', 'error', 'skipped'].includes(j.state)) manualJobs.seen.add(j.id);
  }
  for (const j of jobs.filter(j => j.state === 'done' && !manualJobs.seen.has(j.id))) {
    manualJobs.seen.add(j.id);
    await reloadManuals();
    if (manualJobs.link[j.id] || (j.source === 'lemon' && store.get('mnLink', true))) {
      manualJobs.linked[j.id] = await linkManualToCars(j.key);
      renderLeft();
      renderProps();
      updateStatus();
    } else if (manualJobs.attach[j.id] && car && canEdit() && !(car.manuals || []).includes(j.key)) {
      car.manuals = [...(car.manuals || []), j.key];
      manual.use(car.manuals);
      carChanged();
      renderLeft();
      renderProps();
      updateStatus();
    }
    toast(`Installed ${j.label || j.key}`);
    drawManualTable();
  }
  if (jobs.some(j => ['fetching', 'checking', 'queued', 'installing'].includes(j.state)) || manualJobs.running) manualJobs.timer = setTimeout(refreshManualJobs, 1500);
  else if ($('.mn-lemon-f')) manualJobs.timer = setTimeout(refreshManualJobs, 3000);   // a LEMON download can start in the frame any time
  if (!box) return;
  const left = manualJobs.queue.length;
  const count = (st) => jobs.filter(j => j.state === st).length;
  const sum = jobs.length + left > 1 ? `<div class="small row" style="margin-bottom:6px;gap:10px;flex-wrap:wrap"><b style="font-weight:500">${jobs.length + left} manuals:</b>
      ${[['uploading', 'uploading'], ['fetching', 'downloading from LEMON'], ['done', 'installed'], ['installing', 'installing'], ['queued', 'waiting to install'], ['ready', 'to name and install'], ['skipped', 'skipped'], ['error', 'failed']]
        .filter(([st]) => count(st)).map(([st, l]) => `<span>${count(st)} ${l}</span>`).join('')}${left ? `<span>${left} still to upload</span>` : ''}
      ${jobs.some(j => ['done', 'error', 'skipped'].includes(j.state)) ? '<button class="btn sm" data-a="clear" style="margin-left:auto">Dismiss finished</button>' : ''}</div>` : '';
  const busy = (j, text) => `<div class="small row"><span class="spinner"></span> ${esc(text)}</div>`;
  box.innerHTML = sum + jobs.map(j => `<div class="up-job" data-j="${esc(j.id)}">
      <div class="row"><b style="font-weight:500">${esc(j.file)}</b><span class="faint">${fmtSize(j.size)}</span>
        ${['uploading', 'fetching', 'ready', 'done', 'error', 'skipped'].includes(j.state) ? `<button class="btn sm" data-a="x" style="margin-left:auto">${['uploading', 'fetching', 'ready'].includes(j.state) ? 'Cancel' : 'Dismiss'}</button>` : ''}</div>
      ${j.state === 'uploading' ? `<div class="progress"><div style="width:${(100 * j.received / j.size).toFixed(1)}%"></div></div><div class="small up-n">${fmtSize(j.received)} of ${fmtSize(j.size)}</div>` : ''}
      ${j.state === 'fetching' ? (j.size ? `<div class="progress"><div style="width:${(100 * j.received / j.size).toFixed(1)}%"></div></div>` : '')
        + `<div class="small up-n">Downloading from LEMON Manuals to the server: ${fmtSize(j.received)}${j.size ? ` of ${fmtSize(j.size)}` : ''}</div>` : ''}
      ${j.state === 'checking' ? busy(j, 'Checking the zip…') : ''}
      ${['queued', 'installing'].includes(j.state) ? busy(j, j.msg || 'Installing…') : ''}
      ${j.state === 'error' ? `<div class="small" style="color:var(--red)">${esc(j.msg)}</div>` : ''}
      ${j.state === 'done' ? `<div class="small" style="color:var(--green)">✓ Installed as “${esc(j.label || j.key)}”${manualJobs.linked[j.id]
        ? (manualJobs.linked[j.id].length ? ` and linked to ${esc(manualJobs.linked[j.id].join(', '))}` : '; none of your cars fits it')
        : (car?.manuals || []).includes(j.key) ? ` and linked to ${esc(car.name)}` : ''}.</div>` : ''}
      ${j.state === 'skipped' ? `<div class="small faint">Skipped: ${esc(j.msg)}.</div>` : ''}
      ${j.state === 'ready' && j.suggest.existing && manual.data?.manuals?.[j.suggest.key] && !canRemoveManuals()
        ? `<div class="small" style="margin:4px 0 6px">Found <b>${esc(j.info.name)}</b>. It's already installed as “${esc(j.suggest.label)}”;
            replacing an installed manual needs the <b>Remove or replace installed manuals</b> permission (the Manual management role).</div>`
        : ''}
      ${j.state === 'ready' && !(j.suggest.existing && manual.data?.manuals?.[j.suggest.key] && !canRemoveManuals()) ? `<div class="small" style="margin:4px 0 6px">Found <b>${esc(j.info.name)}</b>: ${esc(j.info.sections.join(', '))}.
          ${j.suggest.existing ? (manual.data?.manuals?.[j.suggest.key] ? ' <span style="color:var(--orange-t)">This replaces the installed copy.</span>' : ' This is the manual already listed as “' + esc(j.suggest.label) + '”, so cars that use it pick it up.') : ''}</div>
        <div class="form-grid"><label>Name</label><input class="field" data-f="label" value="${esc(j.suggest.label)}">
          <label>Badge</label><input class="field" data-f="short" value="${esc(j.suggest.short)}" maxlength="12" style="width:120px">
          ${car && canEdit() ? `<label></label><label class="row small"><input type="checkbox" data-f="attach" ${manualJobs.attach[j.id] !== false ? 'checked' : ''}> Link it to ${esc(car.name)}</label>` : ''}
          <label></label><div class="row"><button class="btn primary" data-a="install">Install</button></div></div>` : ''}
    </div>`).join('');
  const clear = $('[data-a=clear]', box);
  if (clear) clear.onclick = async () => {
    for (const j of jobs.filter(j => ['done', 'error', 'skipped'].includes(j.state))) await api(`/api/manuals/uploads/${j.id}`, { method: 'DELETE' }).catch(() => {});
    refreshManualJobs();
  };
  $$('[data-j]', box).forEach(el => {
    const id = el.dataset.j;
    const x = $('[data-a=x]', el);
    if (x) x.onclick = async () => { (manualJobs.cancelled ||= new Set()).add(id); await api(`/api/manuals/uploads/${id}`, { method: 'DELETE' }).catch(er => toast(er.message)); refreshManualJobs(); };
    const go = $('[data-a=install]', el);
    if (go) go.onclick = async () => {
      const at = $('[data-f=attach]', el);
      manualJobs.attach[id] = at ? at.checked : false;
      try { await api(`/api/manuals/uploads/${id}/install`, { method: 'POST', body: { label: $('[data-f=label]', el).value, short: $('[data-f=short]', el).value } }); }
      catch (er) { toast(er.message); }
      refreshManualJobs();
    };
  });
}
