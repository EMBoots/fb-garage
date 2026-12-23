// Calendar feed (request 54, calfeed.py): a private link your phone / Google / Outlook calendar subscribes to, with maintenance
// due dates, tire swaps, project targets, planned jobs and deliveries. Your name › Calendar feed…
import { $, $$, api, esc, openModal, toast } from '../main.js';

const KINDS = [['maint', 'Maintenance (mileage items on about the day they come up) and tire swaps'], ['papers', 'Registration, insurance and other paperwork that runs out'],
  ['projects', 'Project target dates'], ['jobs', 'Planned jobs in the service history'],
  ['deliveries', 'Package deliveries (when the carrier gives a date)']];
const dayText = (s) => new Date(s + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export async function openCalendar() {
  openModal('Calendar feed', '<div id="cal"><span class="spinner"></span></div>', true);
  try { draw(await api('/api/calendar')); } catch (e) { const b = $('#cal'); if (b) b.innerHTML = `<p class="err small">${esc(e.message)}</p>`; }
}

function draw(d) {
  const box = $('#cal');
  if (!box) return;
  const intro = `<p class="small" style="margin:0 0 10px">Put your maintenance and paperwork due dates, project targets, planned jobs and deliveries in your
    phone's calendar. Your calendar app keeps it up to date by itself (most check every few hours).</p>`;
  if (!d.on) {
    box.innerHTML = `${intro}<p class="small faint">You get a private link to add to Google Calendar, Apple Calendar or Outlook. Anyone with the
      link can see those dates, so keep it to yourself.</p><div class="row"><button class="btn primary" id="calmake">Make my calendar link</button></div>`;
    $('#calmake').onclick = () => act(() => api('/api/calendar', { method: 'POST' }));
    return;
  }
  const webcal = d.link.replace(/^https?:/, 'webcal:');
  const pick = d.pick;   // null = every car
  box.innerHTML = `${intro}
    <label class="small faint" for="callink">Your link (private: anyone with it can see these dates)</label>
    <div class="row cal-link"><input id="callink" readonly value="${esc(d.link)}"><button class="btn" id="calcopy">Copy</button></div>
    <div class="cal-add small">Add it: <a href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener noreferrer">Google Calendar</a>
      · <a href="${esc(webcal)}">Apple Calendar / Outlook</a>
      <span class="faint">· or paste the link where your calendar app says "Subscribe" / "From URL"</span></div>
    <div class="cal-cols">
      <fieldset class="cal-set"><legend>What's in it</legend>
        ${KINDS.map(([k, label]) => `<label class="rl"><input type="checkbox" data-kind="${k}" ${d.kinds.includes(k) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>
      <fieldset class="cal-set"><legend>Cars</legend>
        ${d.cars.map(c => `<label class="rl"><input type="checkbox" data-car="${esc(c.id)}" ${pick === null || pick === undefined || pick.includes(c.id) ? 'checked' : ''}><span>${esc(c.name)}${c.role !== 'owner' ? ' <span class="faint">(shared)</span>' : ''}</span></label>`).join('')}</fieldset>
    </div>
    <h4 class="cal-h">Coming up</h4>
    ${d.upcoming?.length ? `<ul class="cal-up">${d.upcoming.map(e => `<li${e.late ? ' class="late"' : ''}><span class="mono">${e.late ? 'Today' : esc(dayText(e.day))}</span> ${esc(e.title)}</li>`).join('')}</ul>`
      : '<p class="small faint">Nothing with a date yet. Maintenance items, paperwork with an expiry date, project target dates and planned jobs show here.</p>'}
    <div class="row cal-foot"><button class="btn" id="calnew" title="The old link stops working">Make a new link</button><span class="spacer"></span>
      <button class="btn danger" id="caloff">Turn off</button></div>`;
  $('#calcopy').onclick = async () => { try { await navigator.clipboard.writeText(d.link); toast('Copied your calendar link'); } catch { $('#callink').select(); } };
  $('#callink').onfocus = (e) => e.target.select();
  $$('[data-kind]', box).forEach(x => x.onchange = () => act(() => api('/api/calendar', { method: 'PUT', body: { kinds: $$('[data-kind]', box).filter(y => y.checked).map(y => y.dataset.kind) } })));
  $$('[data-car]', box).forEach(x => x.onchange = () => {
    const on = $$('[data-car]', box).filter(y => y.checked).map(y => y.dataset.car);
    act(() => api('/api/calendar', { method: 'PUT', body: { cars: on.length === d.cars.length ? null : on } }));
  });
  $('#calnew').onclick = () => { if (confirm('Make a new link? Calendars using the old one stop getting updates until you add the new one.')) act(() => api('/api/calendar', { method: 'POST' }), 'New link made. Add it to your calendar again.'); };
  $('#caloff').onclick = () => { if (confirm('Turn the calendar feed off? The link stops working.')) act(() => api('/api/calendar', { method: 'DELETE' }), 'Calendar feed off'); };
}

async function act(fn, msg) {
  try { draw(await fn()); if (msg) toast(msg); } catch (e) { toast(e.message); }
}
