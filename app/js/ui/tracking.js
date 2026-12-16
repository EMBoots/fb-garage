// tracking: your name › Package tracking… (request 52 follow-up). Shows where live package status comes from (UPS / FedEx straight
// from the carriers when the admin set them up, track.py) and lets each person link their **own** Ship24 key for USPS and everything
// else (owner's choice: nobody shares one free plan). The key is checked by the server, stored sealed and never sent back; only its
// last 4 characters come back (/api/tracking/key).
// `drawTracking` is the admin side: Accounts › Package tracking, where the site's UPS / FedEx keys are typed in (owner's choice: not in
// the docker compose file); /api/admin/tracking checks them with the carrier and keeps them sealed.
import { $, $$, api, closeModal, esc, me, openModal, toast } from '../main.js';
import { fmtDate } from './history.js';
import { manageAccounts } from './accounts.js';

let after = null;
/** open the dialog; `then` runs after the key changes (the orders page asks the carriers again) */
export async function openTrackingSetup(then) {
  after = typeof then === 'function' ? then : null;
  openModal('Package tracking', '<div id="tks"><span class="spinner"></span></div>', true);
  try { draw(await api('/api/tracking/key')); } catch (e) { const b = $('#tks'); if (b) b.innerHTML = `<p class="err small">${esc(e.message)}</p>`; }
}

function draw(k) {
  const box = $('#tks');
  if (!box) return;
  const carrier = (on, name) => `<div class="tks-src"><b>${name}</b> ${on ? `<span class="tks-ok">Straight from ${name}</span>` : `<span class="faint">Not set up here, so ${name} packages go through Ship24 like the rest</span>${me.admin ? ' <button class="btn sm" data-a="admin">Set it up</button>' : ''}`}</div>`;
  const used = `${k.used} of ${k.free} new packages this month`;
  box.innerHTML = `<p class="small" style="margin:0 0 10px">Peeg follows the tracking numbers on your RockAuto orders and marks a package delivered when the carrier says it came.</p>
    <div class="tks-sec">${carrier(k.ups, 'UPS')}${carrier(k.fedex, 'FedEx')}</div>
    <h4 class="tks-h">Your Ship24 key <span class="faint">· USPS and every other carrier</span></h4>
    ${!k.ready ? `<p class="small">This server can't keep keys right now (its data folder can't be written).${me.admin ? '' : ' Ask an admin.'}</p>`
      : k.has ? `<div class="tks-key">${'•'.repeat(8)}<span class="mono">${esc(k.last4)}</span><span class="faint small">linked ${esc(fmtDate((k.added || '').slice(0, 10)))}</span><span class="spacer"></span><button class="btn sm" data-a="rm">Remove</button></div>
        <p class="small">${k.quotaOut ? `<b>Out of new packages this month.</b> Ones already being followed keep updating; new ones use someone else's key on the car, or wait for next month.` : `${esc(used)} (Ship24's free plan).`}</p>
        ${k.err ? `<p class="trk-err small">${esc(k.err)}</p>` : ''}`
      : `${k.lost ? '<p class="trk-err small">Your key needs linking again (Peeg was moved or restored from a backup).</p>' : ''}
        <ol class="small tks-steps">
          <li>Make a free account at <a href="https://www.ship24.com" target="_blank" rel="noopener">ship24.com ↗</a> and pick the free plan (10 new packages a month).</li>
          <li>In Ship24's dashboard, open the API section and copy your API key.</li>
          <li>Paste it here. Peeg checks it with Ship24, stores it sealed and never shows it again.</li></ol>
        <form class="tks-form" autocomplete="off"><input class="field mono" name="key" placeholder="Ship24 API key" spellcheck="false" autocomplete="off"><button class="btn primary">Link</button></form>
        <p class="small err" id="tks-e"></p>`}
    <p class="small faint tks-ft">Your key pays for the packages on orders <b>you</b> add: each new tracking number uses one of your month's packages, and every update after that is free. Orders added by someone without a key use the key of whoever opens them, then the car's owner, then the people it's shared with.</p>`;
  const f = $('.tks-form', box);
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('button', f), err = $('#tks-e', box);
    b.disabled = true; b.textContent = 'Checking…'; err.textContent = '';
    try { draw(await api('/api/tracking/key', { method: 'PUT', body: { key: f.key.value } })); toast('Ship24 key linked'); after?.(); }
    catch (x) { err.textContent = x.message; b.disabled = false; b.textContent = 'Link'; }
  };
  $$('[data-a=admin]', box).forEach(b => b.onclick = () => { closeModal(); manageAccounts('tracking'); });
  const rm = $('[data-a=rm]', box);
  if (rm) rm.onclick = async () => {
    if (!confirm('Remove your Ship24 key from Peeg? Packages it was following stop updating unless someone else on the car has a key.')) return;
    try { draw(await api('/api/tracking/key', { method: 'DELETE' })); toast('Ship24 key removed'); after?.(); } catch (x) { toast(x.message); }
  };
}


// ---------------------------------------------------------------- Accounts › Package tracking (admins)
const CARRIERS = {
  ups: { name: 'UPS', id: 'Client ID', secret: 'Client Secret', site: 'https://developer.ups.com', steps: [
    'Sign in at developer.ups.com with a UPS account that has an account (shipper) number; a free one is fine.',
    'Make an app, add the <b>Tracking</b> API to it, and copy its <b>Client ID</b> and <b>Client Secret</b>.',
    'Paste them below. Tick test keys only for keys from UPS\'s test (CIE) server.'] },
  fedex: { name: 'FedEx', id: 'API Key', secret: 'Secret Key', site: 'https://developer.fedex.com', steps: [
    'Sign in at developer.fedex.com with a fedex.com login, make a project and pick the <b>Track API</b> (it asks for a FedEx account number; a free account has one).',
    'A new project starts with test keys: move it to <b>production</b> and copy the production <b>API Key</b> and <b>Secret Key</b>.',
    'Paste them below (tick test keys if you only have the test ones for now).'] },
};

export async function drawTracking(box, t, redraw) {
  const v = await api('/api/admin/tracking');
  const card = (src) => {
    const c = v[src], k = CARRIERS[src];
    const status = c.from === 'env' ? `<span class="tks-ok">On</span> <span class="faint">· set in the server's environment (<span class="mono">GARAGE_${src.toUpperCase()}_ID</span>); change it there</span>`
      : c.on ? `<span class="tks-ok">On</span> <span class="faint">· ${esc(k.secret)} ${'•'.repeat(6)}${esc(c.last4)}${c.test ? ' · test keys' : ''} · saved ${esc(fmtDate((c.set || '').slice(0, 10)))}${c.by ? ' by ' + esc(c.by) : ''}</span>`
      : c.lost ? `<span class="trk-err">The saved keys can't be opened any more (Peeg was moved or restored from a backup): paste them again.</span>`
      : `<span class="faint">Not set up: ${k.name} packages go through Ship24 with people's own keys.</span>`;
    return `<div class="role-card trk-adm" data-src="${src}">
      <div class="row"><b>${k.name}</b><span class="spacer"></span>${c.on && c.from === 'site' ? '<button class="btn sm" data-a="drop">Remove</button>' : ''}</div>
      <div class="small">${status}</div>
      ${c.err ? `<p class="trk-err small">${esc(c.err)}</p>` : ''}
      ${c.from === 'env' ? '' : `${c.on ? '' : `<ol class="small tks-steps">${k.steps.map(s => `<li>${s}</li>`).join('')}</ol>`}
      <form class="form-grid acc-form" autocomplete="off">
        <label>${esc(k.id)}</label><input class="field mono" name="id" spellcheck="false" autocomplete="off" value="${esc(c.id)}">
        <label>${esc(k.secret)}</label><input class="field mono" name="secret" type="password" spellcheck="false" autocomplete="new-password" placeholder="${c.on ? 'empty = keep saved' : ''}">
        <label></label><label class="rl"><input type="checkbox" name="test" ${c.test ? 'checked' : ''}> These are test keys (${k.name}'s test server)</label>
        <label></label><div class="row"><button class="btn primary">${c.on ? 'Save' : 'Check and save'}</button><a class="small" href="${k.site}" target="_blank" rel="noopener">${k.site.replace('https://', '')} ↗</a></div>
        <label></label><p class="small err" data-e></p></form>`}
    </div>`;
  };
  box.innerHTML = `<p class="small" style="margin:0 0 8px">Live status for the packages on RockAuto orders. UPS and FedEx come straight from the carriers with this site's
    keys (free with a carrier account, no monthly count). USPS and every other carrier go through Ship24, where everybody links their own free key
    under their name › Package tracking…</p>
    <div class="trk-adm-grid">${card('ups')}${card('fedex')}</div>
    <p class="small" style="margin-top:10px">${v.people} ${v.people === 1 ? 'person has' : 'people have'} linked a Ship24 key.
      ${v.ready ? `Keys are kept scrambled with ${v.secretFrom === 'env' ? 'the server\'s <span class="mono">GARAGE_SECRET_KEY</span>' : 'a secret Peeg made for itself (<span class="mono">secret.key</span> in the data folder)'}; backups don't include that secret, so after restoring Peeg somewhere else the keys have to be pasted again.`
      : '<span class="err">This server can\'t keep keys: its data folder can\'t be written.</span>'}</p>`;
  $$('.trk-adm', box).forEach(el => {
    const src = el.dataset.src, f = $('form', el);
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const b = $('button', f), err = $('[data-e]', f);
      b.disabled = true; b.textContent = 'Checking…'; err.textContent = '';
      try {
        await api('/api/admin/tracking', { method: 'PUT', body: { src, id: f.id.value, secret: f.secret.value, test: f.test.checked } });
        toast(`${CARRIERS[src].name} keys saved`);
        redraw();
      } catch (x) { err.textContent = x.message; b.disabled = false; b.textContent = 'Check and save'; }
    };
    const d = $('[data-a=drop]', el);
    if (d) d.onclick = async () => {
      if (!confirm(`Remove this site's ${CARRIERS[src].name} keys? ${CARRIERS[src].name} packages then go through Ship24 with people's own keys.`)) return;
      try { await api('/api/admin/tracking?src=' + src, { method: 'DELETE' }); toast(`${CARRIERS[src].name} keys removed`); redraw(); } catch (x) { toast(x.message); }
    };
  });
}
