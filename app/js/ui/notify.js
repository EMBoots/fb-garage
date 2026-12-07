// notify: maintenance reminders on Discord (owner request 41; server side in notify.py). Your name › Notifications… opens
// openNotify(): link your Discord account (OAuth, /api/discord/link), pick a DM or your own thread in the alerts channel, which cars,
// send a test; and the fuel log thread (owner request 42): a private thread with a button per car that opens a fill-up form in Discord.
// Admins set the bot up in Accounts › Discord (drawDiscord, used by ui/accounts.js).
import { $, $$, api, closeModal, esc, me, openModal, toast } from '../main.js';
import { fmtWhen } from './accounts.js';

const hours = (d) => `${d.hours[0]}:00 and ${d.hours[1]}:00`;

export async function openNotify() {
  openModal('Notifications', '<div id="nt"><span class="spinner"></span></div>');
  try { drawNotify(await api('/api/notify')); } catch (e) { const b = $('#nt'); if (b) b.innerHTML = `<p class="err small">${esc(e.message)}</p>`; }
}

function drawNotify(d) {
  const box = $('#nt');
  if (!box) return;
  const r = d.ready;
  const save = async (body) => {
    try { drawNotify(await api('/api/notify', { method: 'PUT', body })); } catch (e) { toast(e.message); drawNotify(d); }
  };
  if (!r.link && !d.linked) {
    box.innerHTML = `<p class="small">Peeg can remind you on Discord when maintenance on your cars is due. It isn't set up on this site yet:
      ${me.admin ? 'set the bot up under <a href="#" id="nt-adm">Accounts › Discord</a>.' : 'ask an admin to set it up.'}</p>`;
    const a = $('#nt-adm', box);
    if (a) a.onclick = async (e) => { e.preventDefault(); closeModal(); (await import('./accounts.js')).manageAccounts('discord'); };
    return;
  }
  const on = d.linked && d.mode !== 'off';
  box.innerHTML = `<p class="small" style="margin:0 0 10px">A Discord message when maintenance on your cars is <b>due soon</b>, again when it's <b>overdue</b>, then once a
      week while it stays overdue. Each one has <b>Mark done</b> (asks for the odometer and logs the job in the service history) and <b>Snooze a week</b>.</p>
    <div class="form-grid acc-form">
      <label>Discord</label>
      <div class="row" style="gap:8px">${d.linked ? `<span>Linked as <b>${esc(d.linked.name || d.linked.id)}</b></span><button class="btn sm" id="nt-unlink">Unlink</button>`
        : `<button class="btn primary" id="nt-link" ${r.link ? '' : 'disabled title="An admin has to finish setting Discord up"'}>Link Discord</button><span class="small faint">You sign in on Discord; Peeg only keeps your Discord name and ID.</span>`}</div>
      ${d.linked ? `<label>Send them as</label>
      <div>${[['off', 'Off', ''], ['dm', 'A direct message from the bot', 'You need to share a server with the bot and allow DMs from its members.'],
              ['thread', `Pings in my own private thread${d.channel ? ` in #${esc(d.channel)}` : ''}`, d.channel ? (d.thread ? 'Your thread is made already.' : 'The bot makes it the first time it has something for you.') : 'An admin hasn\'t picked the alerts channel yet.']]
        .map(([k, n, sub]) => `<label class="rl"><input type="radio" name="nt-mode" value="${k}" ${d.mode === k ? 'checked' : ''} ${k === 'thread' && !d.channel ? 'disabled' : ''}><span>${n}${sub ? `<span class="small">${sub}</span>` : ''}</span></label>`).join('')}</div>
      <label>For</label>
      <div>${d.cars.length ? d.cars.map(c => `<label class="rl"><input type="checkbox" data-car="${esc(c.id)}" ${c.on ? 'checked' : ''} ${on ? '' : 'disabled'}><span>${esc(c.name)}${c.role !== 'owner' ? ' <span class="faint small" style="display:inline">(shared with you)</span>' : ''}</span></label>`).join('')
        : '<span class="small faint">No cars yet.</span>'}</div>` : ''}
    </div>
    ${d.error ? `<p class="err small" style="margin:10px 0 0">The last try didn't go through${d.errorAt ? ` (${esc(fmtWhen(d.errorAt))})` : ''}: ${esc(d.error)}</p>` : ''}
    ${on ? `<div class="row" style="margin-top:12px;gap:8px"><button class="btn" id="nt-test">Send a test</button>
      <span class="small faint">Reminders go out between ${hours(d)} (the server's time).</span></div>` : ''}
    ${d.linked ? fuelHtml(d.fuel) : ''}`;
  const link = $('#nt-link', box);
  if (link) link.onclick = () => { location.href = '/api/discord/link'; };
  const un = $('#nt-unlink', box);
  if (un) un.onclick = async () => {
    if (!confirm('Unlink your Discord account? Reminders stop until you link it again.')) return;
    try { await api('/api/notify/link', { method: 'DELETE' }); drawNotify(await api('/api/notify')); } catch (e) { toast(e.message); }
  };
  $$('input[name=nt-mode]', box).forEach(i => i.onchange = () => save({ mode: i.value }));
  $$('input[data-car]', box).forEach(i => i.onchange = () => save({ cars: $$('input[data-car]:checked', box).map(x => x.dataset.car) }));
  const fon = $('#nt-fuel', box);
  if (fon) fon.onchange = () => save({ fuel: fon.checked });
  $$('input[data-fcar]', box).forEach(i => i.onchange = () => save({ fuelCars: $$('input[data-fcar]:checked', box).map(x => x.dataset.fcar) }));
  const test = $('#nt-test', box);
  if (test) test.onclick = async () => {
    test.disabled = true; test.textContent = 'Sending…';
    try { const x = await api('/api/notify/test', { method: 'POST', body: {} }); toast(`Sent a test to ${x.where}`); drawNotify(await api('/api/notify')); }
    catch (e) { toast(e.message); drawNotify(await api('/api/notify').catch(() => d)); }
  };
}

/** the Fuel log part of the Notifications dialog */
function fuelHtml(f) {
  const where = f.channel ? `in #${esc(f.channel)}` : '';
  return `<h3 class="tb-h" style="margin-top:16px">Fuel log</h3>
    <p class="small" style="margin:0 0 8px">Your own private thread ${where} with a button per car: after filling up, tap the car and type the
      odometer, gallons and cost into a short form. It lands in the car's Fuel &amp; mileage log with the MPG worked out.</p>
    <div class="form-grid acc-form">
      <label>Fuel thread</label>
      <div><label class="rl"><input type="checkbox" id="nt-fuel" ${f.on ? 'checked' : ''} ${f.channel ? '' : 'disabled'}><span>Make my fuel thread${f.channel
        ? `<span class="small">${f.on ? (f.thread ? 'Your thread is made. Changing the cars updates its buttons.' : 'Not made yet.') : 'The bot makes it and pings you there.'}</span>`
        : '<span class="small">An admin hasn\'t picked a channel for it yet.</span>'}</span></label></div>
      ${f.on ? `<label>Buttons for</label>
      <div>${f.cars.length ? f.cars.map(c => `<label class="rl"><input type="checkbox" data-fcar="${esc(c.id)}" ${c.on ? 'checked' : ''}><span>${esc(c.name)}${c.role !== 'owner' ? ' <span class="faint small" style="display:inline">(shared with you)</span>' : ''}</span></label>`).join('')
        : '<span class="small faint">No cars you can edit.</span>'}</div>` : ''}
    </div>
    ${f.error ? `<p class="err small" style="margin:8px 0 0">The fuel thread didn't work: ${esc(f.error)}</p>` : ''}`;
}

// ---------------------------------------------------------------- Accounts › Discord (admins)
const copyRow = (id, v) => `<div class="row" style="flex-wrap:nowrap;gap:6px"><input class="field mono small" id="${id}" readonly value="${esc(v)}"><button class="btn sm" data-copy="${id}">Copy</button></div>`;
const have = (ok, what, from) => `<div class="can${ok ? '' : ' no'}"><span class="${ok ? 'ok' : ''}">${ok ? '✓' : '✕'}</span><span>${what}</span><span class="from">${from}</span></div>`;

export async function drawDiscord(box, t, redraw) {
  const a = await api('/api/admin/notify');
  const r = a.ready, c = a.config;
  const MODE = { off: 'off', dm: 'direct message', thread: 'their thread' };
  box.innerHTML = `<p class="small" style="margin:0 0 8px">Maintenance reminders on Discord: everyone links their own Discord account and picks a DM or their own private
      thread in the alerts channel (your name › Notifications…). The bot only sends; the buttons on its messages come back here.</p>
    <h3 class="tb-h">Set up</h3>
    <div style="max-width:620px">
      ${have(r.token, 'Bot token', 'GARAGE_DISCORD_TOKEN')}${have(r.appId, 'Application ID', 'GARAGE_DISCORD_APP_ID')}
      ${have(r.publicKey, 'Public key (checks the buttons)', 'GARAGE_DISCORD_PUBLIC_KEY')}${have(r.clientSecret, 'Client secret (Link Discord)', 'GARAGE_DISCORD_CLIENT_SECRET')}
    </div>
    <ol class="small nt-steps">
      <li>In the Discord developer portal, open your app. <b>Bot</b> › Reset Token: that's <code>GARAGE_DISCORD_TOKEN</code>. No privileged intents are needed.</li>
      <li><b>General Information</b>: Application ID → <code>GARAGE_DISCORD_APP_ID</code>, Public Key → <code>GARAGE_DISCORD_PUBLIC_KEY</code>.</li>
      <li><b>OAuth2</b> › Reset Secret → <code>GARAGE_DISCORD_CLIENT_SECRET</code>. Under Redirects, add:${copyRow('nt-redir', a.urls.redirect)}</li>
      <li>Put the four values in the Portainer stack's environment variables (the <code>garage</code> service) and redeploy. They're kept out of the data folder, so backups don't hold them.</li>
      <li>Back in <b>General Information</b>, set the Interactions Endpoint URL (Discord tests it when you save, so Peeg has to be running with the public key):${copyRow('nt-inter', a.urls.interactions)}</li>
      <li>Invite the bot to your server: ${a.urls.invite ? `<a href="${esc(a.urls.invite)}" target="_blank" rel="noopener">add the bot</a> (it asks for: view channels, send messages and embeds, make and manage private threads).` : 'the link shows here once the Application ID is set.'}</li>
      <li>Make a text channel such as <b>#maintenance-alerts</b> (it can be private: then give the bot access to it). In Discord: Settings › Advanced › Developer Mode on, then right-click the channel › Copy Channel ID, and paste it below.</li>
    </ol>
    <form id="nt-cfg" class="form-grid acc-form" autocomplete="off">
      <label>Alerts channel ID</label><div><input class="field mono" name="channel" placeholder="e.g. 1234567890123456789" value="${esc(c.channel || '')}">${c.channelName ? `<div class="small faint">#${esc(c.channelName)}</div>` : ''}</div>
      <label>Fuel log channel ID</label><div><input class="field mono" name="fuelChannel" placeholder="empty = the alerts channel" value="${esc(c.fuelChannel || '')}"><div class="small faint">${c.fuelChannelName ? `#${esc(c.fuelChannelName)}. ` : ''}Where people's fuel threads go (e.g. <b>#fuel-log</b>). Leave it empty to put them in the alerts channel.</div></div>
      <label>Site address</label><div><input class="field" name="base" placeholder="https://garage.example.com" value="${esc(c.base || location.origin)}"><div class="small faint">For the Open in Peeg button (Discord only shows https links).</div></div>
      <label></label><div class="row" style="gap:8px"><button class="btn primary">Save</button><span class="small" id="nt-msg"></span></div>
    </form>
    <div class="row" style="gap:8px;margin:10px 0"><button class="btn" id="nt-check" ${r.token ? '' : 'disabled'}>Check the bot</button>
      <button class="btn" id="nt-run" ${r.token ? '' : 'disabled'}>Check everyone's maintenance now</button>
      <span class="small faint" id="nt-out">${c.lastRun ? `Last check ${esc(fmtWhen(c.lastRun.at))}: ${c.lastRun.sent} sent${c.lastRun.errors ? `, ${c.lastRun.errors} failed` : ''}.` : 'Not checked yet.'}
        It runs every 15 minutes between ${a.hours[0]}:00 and ${a.hours[1]}:00.</span></div>
    <h3 class="tb-h">Linked people</h3>
    ${a.people.length ? `<div class="tbl-wrap"><table class="stable"><thead><tr><th>Person</th><th>Discord</th><th>Sends as</th><th>Fuel thread</th><th>Problem</th></tr></thead><tbody>${a.people.map(p => `<tr>
      <td>${esc(p.user)}</td><td class="small">${esc(p.name || '')}</td><td class="small">${esc(MODE[p.mode] || p.mode)}${p.mode === 'thread' && !p.thread ? ' <span class="faint">(not made yet)</span>' : ''}</td>
      <td class="small">${p.fuel ? (p.fuelThread ? 'on' : 'on <span class="faint">(not made yet)</span>') : '<span class="faint">off</span>'}</td>
      <td class="small">${p.error ? `<span class="err">${esc(p.error)}</span>` : '<span class="faint">–</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="faint small">Nobody has linked Discord yet.</p>'}`;
  $$('[data-copy]', box).forEach(b => b.onclick = async () => {
    const i = $('#' + b.dataset.copy, box); i.select();
    try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); }
    b.textContent = 'Copied';
  });
  $('#nt-cfg', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, msg = $('#nt-msg', box);
    msg.textContent = 'Saving…';
    try { await api('/api/admin/notify', { method: 'PUT', body: { channel: f.channel.value.trim(), fuelChannel: f.fuelChannel.value.trim(), base: f.base.value.trim() } }); redraw(); }
    catch (er) { msg.textContent = er.message; msg.className = 'small err'; }
  };
  const out = $('#nt-out', box);
  $('#nt-check', box).onclick = async () => {
    out.textContent = 'Asking Discord…';
    try {
      const x = await api('/api/admin/notify/check', { method: 'POST', body: {} });
      out.textContent = x.error ? x.error : `The bot is ${x.bot}${c.channel ? (x.channel ? ` and can see #${x.channel}` : ', but it can\'t see the alerts channel') : '. Pick the alerts channel next'}${c.fuelChannel ? (x.fuelChannel ? ` and #${x.fuelChannel}` : ', not the fuel channel') : ''}.`;
      out.className = 'small' + (x.error ? ' err' : '');
    } catch (er) { out.textContent = er.message; out.className = 'small err'; }
  };
  $('#nt-run', box).onclick = async () => {
    out.textContent = 'Checking…';
    try { const x = await api('/api/admin/notify/run', { method: 'POST', body: {} }); toast(x.skipped ? `Skipped: ${x.skipped}` : `Sent ${x.sent} reminder${x.sent === 1 ? '' : 's'}${x.errors ? `, ${x.errors} failed` : ''}`); redraw(); }
    catch (er) { out.textContent = er.message; out.className = 'small err'; }
  };
}
