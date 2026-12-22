// Hand a car to its next owner (request 54, carshare.py): Garage › Hand over this car… makes a zip with the printable service
// record, the car's data and its photos / receipts; Garage › Import a car from a Peeg zip… turns such a zip into a new car (any Peeg).
import { $, $$, api, canEdit, car, closeModal, esc, openModal, setGarage, switchCar, toast, ws } from '../main.js';
import { serviceRecordHtml } from './records.js';
import { specRows } from './specs.js';

const KINDS = [['history', 'Service history', 'jobs, with their receipts and scanned reports'], ['schedule', 'Maintenance schedule', 'when things are due'],
  ['notes', 'Notes', 'with pictures pasted in them'], ['checklists', 'Checklists and troubleshooting'], ['projects', 'Projects'],
  ['shopping', 'Shopping list and spare parts', 'what was bought, with prices and receipts'], ['fuel', 'Fuel log'], ['wear', 'Wear log', 'pad, tread and rotor measurements'], ['photos', 'Photos'],
  ['glovebox', 'Glovebox', 'radio / key / alarm codes: only if they go with the car'], ['quotes', 'Shop quotes'], ['orders', 'RockAuto orders']];
const DEFAULT = new Set(['history', 'schedule', 'notes', 'checklists', 'projects', 'shopping', 'fuel', 'photos', 'wear']);

export function openHandover() {
  if (!canEdit()) { toast('View only: ask the owner to hand it over'); return; }
  const n = (k) => (ws.data?.[k] || ws[k] || []).length;
  openModal('Hand over this car', `<div class="ho">
    <p class="small" style="margin:0 0 8px">Selling <b>${esc(car.name)}</b>, or passing it on? This makes one zip file with its <b>service record</b> (opens in any
      browser, prints as a PDF) and everything you pick below, with the photos and receipts. The next owner can read it as it is, or import
      it into their own Peeg (Garage › Import a car from a Peeg zip) and carry on where you left off. Nothing is shared online: it's a file you hand over.</p>
    <fieldset class="cal-set ho-set"><legend>What goes in it</legend>
      ${KINDS.map(([k, name, sub]) => `<label class="rl"><input type="checkbox" data-hk="${k}" ${DEFAULT.has(k) && n(k) ? 'checked' : ''} ${n(k) ? '' : 'disabled'}><span>${esc(name)} <span class="faint">(${n(k)})</span>${sub ? `<span class="small">${esc(sub)}</span>` : ''}</span></label>`).join('')}
    </fieldset>
    <label class="rl"><input type="checkbox" id="ho-people"><span>Keep people's names<span class="small">Who bought, paid for or wrote each thing. Off: the names are taken out.</span></span></label>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="ho-x">Cancel</button><button class="btn primary" id="ho-go">Download the zip</button></div></div>`, true);
  $('#ho-x').onclick = closeModal;
  $('#ho-go').onclick = async () => {
    const kinds = $$('.ho [data-hk]').filter(x => x.checked).map(x => x.dataset.hk);
    const btn = $('#ho-go');
    btn.disabled = true;
    btn.textContent = 'Packing…';
    try {
      const record = serviceRecordHtml({ open: false, notes: true, cost: true, docs: kinds.includes('history'), specs: specRows().some(r => r.v), vin: !!String(car.vin || '').trim() });
      const r = await fetch(`/api/cars/${encodeURIComponent(car.id)}/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kinds, people: $('#ho-people').checked, record }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      const blob = await r.blob();
      const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'car-peeg.zip';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      closeModal();
      toast(`Saved ${name} (${blob.size < 1048576 ? Math.max(1, Math.round(blob.size / 1024)) + " KB" : (blob.size / 1048576).toFixed(1) + " MB"})`);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = 'Download the zip';
      toast(`Couldn't make the zip: ${e.message}`);
    }
  };
}

export function importCar() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.zip,application/zip';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    toast(`Importing ${f.name}…`);
    try {
      const r = await fetch('/api/cars/import', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setGarage(await api('/api/garage'));
      await switchCar(j.id);
      toast(`${j.name} is in your garage`);
    } catch (e) { toast(`Couldn't import it: ${e.message}`); }
  };
  inp.click();
}
