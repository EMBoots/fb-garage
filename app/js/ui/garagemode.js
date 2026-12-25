// garagemode: a checklist at the car (owner request 38). Full screen, one step at a time in big type, big Back / Done buttons,
// the step's photos, and the screen kept awake (Screen Wake Lock API) while it's open.
import { $, $$, I, canEdit, esc, h, pname, toast, ws } from '../main.js';
import { addPhotosTo, photoSrc, photoViewer, pickImages } from './photos.js';
import { openHistory } from './history.js';
import { specsCard } from './specs.js';
import { torqueOf, torqueTable } from './torque.js';

const GM = { el: null, cid: null, i: 0, specs: false, lock: null, lockMsg: '', key: null, vis: null, touch: null, onClose: null };

/** open garage mode on checklist `cid` (at the first step not done yet); onClose() runs when it's closed */
export function garageMode(cid, onClose = () => {}) {
  const c = ws.checklist(cid);
  if (!c || !c.items?.length) { toast('Add some steps first'); return; }
  closeGarageMode();
  const first = c.items.findIndex(x => !x.done);
  Object.assign(GM, { cid, i: first < 0 ? c.items.length : first, onClose });
  GM.el = h(`<div class="gm" role="dialog" aria-label="Garage mode"></div>`);
  document.body.append(GM.el);
  document.body.classList.add('gm-on');
  // the whole page goes full screen (not just the overlay), so toasts and the photo viewer still show
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  wake();
  GM.vis = () => { if (document.visibilityState === 'visible' && GM.el) wake(); };
  document.addEventListener('visibilitychange', GM.vis);
  GM.key = (e) => {
    if (!GM.el || document.querySelector('.lightbox') || e.target.matches?.('input, textarea, [contenteditable]')) return;
    if (e.key === 'Escape') { e.preventDefault(); closeGarageMode(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(1); }
    else if (e.key === ' ' || e.key === 'Enter') {
      if (e.target.closest?.('.gm button')) return;   // Tab to a button: the key presses that one
      e.preventDefault();
      if (!e.repeat) done();   // held down, it would tick one step after another
    }
  };
  document.addEventListener('keydown', GM.key);
  // swipe left / right for next / back
  GM.el.addEventListener('touchstart', (e) => { const t = e.touches[0]; GM.touch = { x: t.clientX, y: t.clientY }; }, { passive: true });
  GM.el.addEventListener('touchend', (e) => {
    if (!GM.touch || e.target.closest('button, a, .gm-photos')) return;
    const t = e.changedTouches[0], dx = t.clientX - GM.touch.x, dy = t.clientY - GM.touch.y;
    GM.touch = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  });
  draw();
}
export function closeGarageMode() {
  if (!GM.el) return;
  GM.el.remove();
  GM.el = null;
  document.body.classList.remove('gm-on');
  document.removeEventListener('keydown', GM.key);
  document.removeEventListener('visibilitychange', GM.vis);
  GM.lock?.release().catch(() => {});
  GM.lock = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  const cb = GM.onClose;
  GM.onClose = null;
  cb?.();
}
/** redraw after a change from another session (main.js refreshAfterChange) */
export function refreshGarageMode() {
  if (!GM.el) return;
  if (!ws.checklist(GM.cid)) { closeGarageMode(); toast('That checklist was deleted'); return; }
  draw();
}

async function wake() {
  if (!('wakeLock' in navigator)) { GM.lockMsg = 'This browser can’t keep the screen on'; return drawLock(); }
  try {
    if (GM.lock && !GM.lock.released) return;
    const lock = await navigator.wakeLock.request('screen');
    if (!GM.el) { lock.release().catch(() => {}); return; }   // closed before the browser answered: don't keep the screen on for good
    GM.lock = lock;
    GM.lockMsg = 'Screen stays on';
    GM.lock.addEventListener('release', () => { GM.lockMsg = 'Screen may turn off'; drawLock(); });
  } catch { GM.lockMsg = 'Screen may turn off'; }
  drawLock();
}
function drawLock() { const s = GM.el && $('.gm-lock', GM.el); if (s) { s.textContent = GM.lockMsg; s.classList.toggle('on', GM.lockMsg === 'Screen stays on'); } }

function go(d) {
  const c = ws.checklist(GM.cid);
  if (!c) return;
  GM.i = Math.max(0, Math.min(c.items.length, GM.i + d));
  draw();
}
/** tick the step and go to the next one that isn't done (or the end) */
function done() {
  const c = ws.checklist(GM.cid);
  if (!c) return;
  const it = c.items[GM.i];
  if (!it) return closeGarageMode();
  if (canEdit() && !it.done) { it.done = true; ws.updateChecklist(c.id, {}); }
  const next = c.items.findIndex((x, j) => j > GM.i && !x.done);
  GM.i = next < 0 ? c.items.length : next;
  draw();
}

function draw() {
  const c = ws.checklist(GM.cid);
  if (!c || !GM.el) return;
  const n = c.items.length, i = Math.min(GM.i, n), it = c.items[i], ro = !canEdit();
  const nDone = c.items.filter(x => x.done).length;
  const photos = it ? ws.photosFor({ checklist: c.id, step: it.id }) : [];
  GM.el.innerHTML = `
    <div class="gm-top">
      <div class="gm-title">${esc(c.title)}</div>
      <span class="gm-lock"></span>
      <button class="gm-x gm-spb${GM.specs ? ' on' : ''}" data-a="specs" title="The car's quick specs (oil, torque, tire pressure…)">${I.gauge}</button>
      <button class="gm-x" data-a="x" title="Close garage mode (Esc)">✕</button>
    </div>
    ${GM.specs ? `<div class="gm-specs">${specsCard()}${c.part && torqueOf(c.part).length ? `<div class="gm-tq"><b>Torque · ${esc(pname(c.part))}</b>${torqueTable(c.part)}</div>` : ''}</div>` : ''}
    <div class="gm-prog"><div style="width:${n ? nDone / n * 100 : 0}%"></div></div>
    <div class="gm-dots">${c.items.map((x, j) => `<button class="gm-dot${x.done ? ' done' : ''}${j === i ? ' cur' : ''}" data-j="${j}" title="Step ${j + 1}"></button>`).join('')}</div>
    ${it ? `<div class="gm-body">
      <div class="gm-n">Step ${i + 1} of ${n}${it.done ? ' <span class="gm-ok">done</span>' : ''}</div>
      <div class="gm-step${it.done ? ' done' : ''}">${esc(it.text || '(empty step)')}</div>
      <div class="gm-photos">${photos.map((p, k) => `<button class="gm-ph" data-k="${k}" title="${esc(p.caption || p.name || 'Photo')}"><img src="${esc(photoSrc(p))}" alt=""></button>`).join('')}
        ${ro ? '' : `<button class="gm-addph" data-a="photo" title="Take or add a photo of this step">${I.camera}<span>Photo</span></button>`}<span class="gm-phst"></span></div>
    </div>` : `<div class="gm-body gm-end">
      <div class="gm-step">${nDone === n ? 'All steps done' : `${nDone} of ${n} steps done`}</div>
      <div class="gm-n">${nDone === n ? 'Nice work.' : 'Steps not ticked yet are marked on the dots above.'}</div>
      ${ro ? '' : `<div class="gm-endbtns"><button class="gm-btn" data-a="log">Log in history</button></div>`}
    </div>`}
    <div class="gm-nav">
      <button class="gm-btn" data-a="back" ${i === 0 ? 'disabled' : ''}>‹ Back</button>
      ${it ? `${it.done && !ro ? '<button class="gm-btn" data-a="undo">Not done</button>' : ''}
        <button class="gm-btn" data-a="skip" title="Next step without ticking this one">Skip ›</button>
        <button class="gm-btn primary" data-a="done">${ro || it.done ? 'Next ›' : 'Done ✓'}</button>`
      : '<button class="gm-btn primary" data-a="x">Close</button>'}
    </div>`;
  drawLock();
  const on = (a, fn) => $$(`[data-a=${a}]`, GM.el).forEach(b => (b.onclick = fn));
  on('x', closeGarageMode);
  on('specs', () => { GM.specs = !GM.specs; draw(); });
  on('back', () => go(-1));
  on('skip', () => go(1));
  on('done', done);
  on('undo', () => { it.done = false; ws.updateChecklist(c.id, {}); draw(); });
  on('log', () => {
    const d = c.items.filter(x => x.done);
    closeGarageMode();
    openHistory({ draft: { title: c.title, parts: c.part ? [c.part] : [], by: 'me', status: d.length === n ? 'done' : 'in-progress',
      notes: d.length ? 'Done:\n' + d.map(x => '- ' + x.text).join('\n') : '', refs: { checklist: c.id } } });
  });
  on('photo', () => pickImages(async (files) => {
    const st = $('.gm-phst', GM.el);
    await addPhotosTo({ checklist: c.id, step: it.id }, files, (m) => { if (st) st.textContent = m; });
    draw();
  }));
  $$('.gm-dot', GM.el).forEach(b => (b.onclick = () => { GM.i = +b.dataset.j; draw(); }));
  $$('.gm-ph', GM.el).forEach(b => (b.onclick = () => photoViewer(photos, +b.dataset.k, draw)));
}
