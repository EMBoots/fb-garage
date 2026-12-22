// accounts: signing out, changing your password, and (admins) the Accounts page (owner request 40: a doc tab instead of the old
// Manage accounts dialog). Sections People / Roles / Groups / Invites / Sign-in log / Backups / Site; a person opens in the Properties
// panel (Details tab) with their roles, what they can do, a password form, admin rights, recent sign-ins and Delete.
import { $, $$, I, api, closeModal, esc, h, inspect, inspector, me, openModal, openTab, panel, renderDoc, setGarage, state, timeAgo, toast, toolbox, ws } from '../main.js';
import { fmtSize } from './manuals.js';
import { drawDiscord } from './notify.js';
import { drawTracking } from './tracking.js';

/** forget everything this browser kept for offline use (signing out, another account) */
function clearOffline() {
  try { Object.keys(localStorage).filter(k => k.startsWith('peeg:pending:')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  try { navigator.serviceWorker?.controller?.postMessage('clear'); } catch { /* ignore */ }
  try { window.caches?.keys().then(ks => ks.filter(k => k.startsWith('peeg-')).forEach(k => caches.delete(k))); } catch { /* ignore */ }
}
export async function signOut() {
  await ws?.save();
  if (Object.keys(localStorage).some(k => k.startsWith('peeg:pending:')) && !confirm(`Some changes made without a connection haven't reached the server yet. Signing out deletes them from this browser. Sign out anyway?`)) return;
  clearOffline();
  await fetch('/api/auth/logout', { method: 'POST' });
  location.href = '/login.html';
}
export function changePassword() {
  openModal('Change password', `<form id="cp" class="form-grid">
      <label>Current</label><input class="field" type="password" name="old" required autocomplete="current-password">
      <label>New</label><input class="field" type="password" name="new" required minlength="8" autocomplete="new-password">
      <label>New again</label><input class="field" type="password" name="new2" required minlength="8" autocomplete="new-password">
      <label></label><div class="row"><button class="btn primary">Change password</button><span class="small" id="cp-msg"></span></div>
    </form><p class="small">Changing it signs you out everywhere else.</p>`, true);
  $('#cp').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.new.value !== f.new2.value) return ($('#cp-msg').textContent = "New passwords don't match");
    try { await api('/api/auth/password', { method: 'POST', body: { old: f.old.value, new: f.new.value } }); closeModal(); toast('Password changed'); }
    catch (er) { $('#cp-msg').textContent = er.message; }
  };
}
/** "Mon Dec 2, 14:05" style local time for an ISO stamp */
export const fmtWhen = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }); };
/** "Chrome · Windows" from a user-agent string */
function uaShort(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|python|urllib/i.test(ua) ? 'script' : '';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(Boolean).join(' · ') || (ua ? ua.slice(0, 40) : '–');
}
/** a password that's easy to read out: three words-ish chunks of letters and digits, 14+ characters */
function makePassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz', dig = '23456789', r = new Uint32Array(16);
  crypto.getRandomValues(r);
  const pick = (s, i) => s[r[i] % s.length];
  return [0, 4, 8].map(i => pick(abc, i).toUpperCase() + pick(abc, i + 1) + pick(abc, i + 2) + pick(dig, i + 3)).join('-');
}
const initial = (u) => esc((u || '?')[0].toUpperCase());

const SECTIONS = [['people', 'People', 'people'], ['roles', 'Roles', 'shield'], ['groups', 'Groups'], ['invites', 'Invites'], ['log', 'Sign-in log'], ['backups', 'Backups'], ['discord', 'Discord'], ['tracking', 'Package tracking'], ['site', 'Site']];
/** what the page last loaded (the person panel reads it) */
const ACC = { users: [], rd: { roles: [], permissions: {} }, groups: [], invites: [] };
const load = async () => {
  [ACC.users, ACC.rd, ACC.groups, ACC.invites] = await Promise.all([api('/api/admin/users'), api('/api/admin/roles'), api('/api/admin/groups'), api('/api/admin/invites').catch(() => [])]);
};

/** admins: the Accounts page, at a section ('people', 'roles', … ; the old dialog's 'accounts' = people) */
export function manageAccounts(section = 'people') {
  openTab({ id: 'accounts', type: 'accounts', title: 'Accounts' });
  const t = state.tabs.find(x => x.id === 'accounts');
  const sec = typeof section === 'string' ? (section === 'accounts' ? 'people' : section) : 'people';
  if (t.sec !== sec) { t.sec = sec; renderDoc(t); }
}

export function renderAccounts(el, t) {
  if (!me.admin) { el.innerHTML = '<div class="shop"><h1>Accounts</h1><p class="faint">Only admins can manage accounts.</p></div>'; return; }
  t.sec ||= 'people';
  el.innerHTML = `<div class="shop acc-page"><h1>Accounts</h1>
    <div class="grp acc-secs">${SECTIONS.map(([k, n, icon]) => `<button data-s="${k}" class="${t.sec === k ? 'on' : ''}">${icon ? I[icon] : ''}${n}</button>`).join('')}</div>
    <div id="acc"><span class="spinner"></span></div></div>`;
  $$('.acc-secs button', el).forEach(b => b.onclick = () => { t.sec = b.dataset.s; renderAccounts(el, t); });
  const box = $('#acc', el);
  const draw = { people: drawPeople, roles: drawRoles, groups: drawGroups, invites: drawInvites, log: drawLog, backups: drawBackups, discord: drawDiscord, tracking: drawTracking, site: drawSite }[t.sec] || drawPeople;
  draw(box, t, () => renderAccounts(el, t)).catch(e => { box.innerHTML = `<p class="err small">${esc(e.message)}</p>`; });
}

// ---------------------------------------------------------------- People
// Presence (owner request 50): `online` = Peeg open in front of them in the last 2 minutes (open tabs check in every 8 s), `lastEdit` =
// the last change they saved and on which car. The line above the table is the "can I update now?" check; the page refreshes itself.
const REFRESH_MS = 20000;
const newest = (...isos) => isos.filter(Boolean).sort().pop() || null;
const lastActive = (u) => newest(u.lastActive, u.lastSeen, u.lastLogin?.at);
const editText = (e) => e ? `${timeAgo(e.at)}${e.carName ? ' · ' + e.carName : ''}` : '';
function liveLine() {
  const others = ACC.users.filter(u => u.user !== me.user);
  const on = others.filter(u => u.online);
  const last = others.filter(u => u.lastEdit).sort((a, b) => b.lastEdit.at.localeCompare(a.lastEdit.at))[0];
  const names = on.map(u => esc(u.user));
  const who = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ');
  const recent = last && Date.now() - new Date(last.lastEdit.at) < 10 * 60000;
  return `<div class="acc-live${on.length ? ' on' : ''}${on.length || recent ? ' warn' : ''}"><span class="acc-dot"></span><span><b>${on.length ? `${who} ${on.length === 1 ? 'is' : 'are'} on Peeg now` : 'Nobody else is on Peeg right now'}</b>
    <span class="faint">${last ? ` · last edit ${esc(timeAgo(last.lastEdit.at))} by ${esc(last.user)}${last.lastEdit.carName ? ' on ' + esc(last.lastEdit.carName) : ''}` : ' · no edits by anyone else yet'}</span></span>
    <span class="acc-ok small">${on.length ? 'Wait to update if you can' : recent ? 'Someone edited in the last 10 minutes' : 'Good time to update'}</span></div>`;
}
async function drawPeople(box, t, redraw) {
  await load();
  const roleName = (id) => ACC.rd.roles.find(r => r.id === id)?.name || id;
  const q = (t.q || '').toLowerCase();
  const xs = ACC.users.filter(u => !q || `${u.user} ${u.display || ''}`.toLowerCase().includes(q));
  const open = ACC.invites.filter(x => !x.used && x.expires >= Date.now() / 1000).length;
  clearTimeout(drawPeople.timer);
  box.innerHTML = `${liveLine()}<div class="shop-summary">
      <div class="stat"><b>${ACC.users.length}</b><span>${ACC.users.length === 1 ? 'person' : 'people'}</span></div>
      <div class="stat"><b>${ACC.users.filter(u => u.admin).length}</b><span>admin${ACC.users.filter(u => u.admin).length === 1 ? '' : 's'}</span></div>
      <div class="stat"><b>${ACC.rd.roles.length}</b><span>roles</span></div>
      <a href="#" class="stat" data-go="invites"><b>${open}</b><span>open invite${open === 1 ? '' : 's'}</span></a>
    </div>
    <div class="filters row" style="gap:6px"><input class="field" id="acc-q" placeholder="Find a person…" value="${esc(t.q || '')}" style="max-width:220px"><span class="spacer"></span>
      <button class="btn sm" data-go="invites">Invite someone…</button><button class="btn sm primary" id="acc-add">${I.plus}Add person</button></div>
    <div class="tbl-wrap"><table class="stable acc-people"><thead><tr><th>Person</th><th class="hide-phone">Roles</th><th class="hide-phone">Groups</th><th>Last active</th><th>Last edit</th></tr></thead><tbody>${xs.map(u => `<tr data-u="${esc(u.user)}" class="${t.selUser === u.user ? 'sel' : ''}">
      <td class="name"><span class="av">${initial(u.user)}</span><b style="font-weight:500">${esc(u.user)}</b>${u.user === me.user ? ' <span class="faint">(you)</span>' : ''}${u.admin ? ' <span class="badge adm">Admin</span>' : ''}</td>
      <td class="hide-phone">${u.admin ? '<span class="faint small">all of them</span>' : (u.roles || []).map(r => `<span class="badge">${esc(roleName(r))}</span>`).join(' ') || '<span class="faint">–</span>'}</td>
      <td class="small hide-phone">${(u.groups || []).map(g => esc(g.name)).join(', ') || '<span class="faint">–</span>'}</td>
      <td class="small">${u.online ? '<span class="acc-on"><span class="acc-dot"></span>On now</span>' : lastActive(u) ? `<span title="${esc(fmtWhen(lastActive(u)))}">${esc(timeAgo(lastActive(u)))}</span>` : '<span class="faint">never</span>'}</td>
      <td class="small">${u.lastEdit ? `<span title="${esc(fmtWhen(u.lastEdit.at))}">${esc(editText(u.lastEdit))}</span>` : '<span class="faint">–</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">Nobody matches.</td></tr>'}</tbody></table></div>
    <p class="small faint" style="margin-top:8px">Click a person to change their roles, password or admin rights in the Properties panel. Accounts and password hashes are stored on this server (data/accounts.json).</p>`;
  $$('[data-go]', box).forEach(b => b.onclick = (e) => { e.preventDefault(); t.sec = b.dataset.go; redraw(); });
  const qi = $('#acc-q', box);
  qi.oninput = () => { t.q = qi.value; drawPeople(box, t, redraw).then(() => { const n = $('#acc-q', box); n.focus(); n.setSelectionRange(99, 99); }); };
  $('#acc-add', box).onclick = () => addPerson(t, redraw);
  $$('tr[data-u]', box).forEach(tr => tr.onclick = () => {
    t.selUser = tr.dataset.u;
    $$('tr.sel', box).forEach(x => x.classList.remove('sel'));
    tr.classList.add('sel');
    inspectPerson(tr.dataset.u, redraw);
  });
  if (state.prop === 'inspect' && inspector.key?.startsWith('acc:') && !document.activeElement?.closest?.('#props')) inspectPerson(inspector.key.slice(4), redraw, false);
  // keep "who's on" current while this section is showing (skipped while you're typing in it or the tab is in the background)
  const tick = () => {
    if (!box.isConnected || t.sec !== 'people') return;
    if (document.hidden || box.contains(document.activeElement)) { drawPeople.timer = setTimeout(tick, REFRESH_MS); return; }
    drawPeople(box, t, redraw).catch(() => {});
  };
  drawPeople.timer = setTimeout(tick, REFRESH_MS);
}

function addPerson(t, redraw) {
  openModal('Add a person', `<form id="ap" class="form-grid" autocomplete="off">
      <label>User name</label><input class="field" name="user" required placeholder="e.g. bob" autocapitalize="off">
      <label>Password</label><div class="lp-row"><input class="field" name="password" type="password" required minlength="8" placeholder="8 characters or more" autocomplete="new-password"><button type="button" class="btn sm" id="ap-make">Make one</button></div>
      <label></label><label class="row small" style="gap:6px;text-align:left"><input type="checkbox" name="admin">Admin (can do everything, including this page)</label>
      <label></label><div class="row"><button class="btn primary">Add person</button><span class="small err" id="ap-msg"></span></div>
    </form><p class="small faint">Give them the password; they can change it under their name (top right) › Change password. Or send an invite link instead (they pick their own).</p>`, true);
  const f = $('#ap');
  $('#ap-make').onclick = () => { f.password.type = 'text'; f.password.value = makePassword(); f.password.select(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.admin.checked && !confirm(`Make ${f.user.value} an admin? Admins can manage every account, role and backup.`)) return;
    try {
      await api('/api/admin/users', { method: 'POST', body: { user: f.user.value, password: f.password.value, admin: f.admin.checked } });
      closeModal();
      toast(`Added ${f.user.value.toLowerCase()}`);
      t.selUser = f.user.value.toLowerCase();
      redraw();
      inspectPerson(t.selUser, redraw);
    } catch (er) { $('#ap-msg').textContent = er.message; }
  };
  f.user.focus();
}

/** a person in the Properties panel */
function inspectPerson(name, redraw, reveal = true) {
  inspect('acc:' + name, (sc) => drawPerson(sc, name, redraw), reveal);
}
function drawPerson(sc, name, redraw) {
  const u = ACC.users.find(x => x.user === name);
  if (!u) { sc.innerHTML = '<div class="insp-empty"><h3>No such account</h3></div>'; return; }
  const self = u.user === me.user, roles = ACC.rd.roles, perms = Object.entries(ACC.rd.permissions);
  const after = async (msg) => { if (msg) toast(msg); await load(); redraw(); };
  const fail = (er) => toast(er.message);
  sc.append(h(`<div class="pp-title"><h2><span class="av">${initial(u.user)}</span><span>${esc(u.user)}</span>${u.admin ? '<span class="badge adm">Admin</span>' : ''}</h2>
    <div class="small faint">Account since ${esc(fmtWhen(u.created) || (u.created || '').slice(0, 10) || '?')} · ${u.online ? '<b class="acc-on"><span class="acc-dot"></span>on Peeg now</b>' : `last active ${esc(fmtWhen(lastActive(u)) || 'never')}`}</div>
    <div class="small faint">${u.lastEdit ? `Last edit ${esc(fmtWhen(u.lastEdit.at))}${u.lastEdit.carName ? ' on ' + esc(u.lastEdit.carName) : ''}` : 'No edits yet'}</div></div>`));

  // roles
  const groupRoles = ACC.groups.filter(g => g.members.includes(u.user) && (g.roles || []).length);
  const pr = panel(sc, 'acc-roles', 'Roles', u.admin ? '' : (u.roles || []).length || '');
  if (u.admin) pr.innerHTML = '<div class="small faint">Admins can do everything, so roles don\'t matter for them.</div>';
  else {
    pr.innerHTML = (roles.length ? roles.map(r => `<label class="rl"><input type="checkbox" value="${esc(r.id)}" ${(u.roles || []).includes(r.id) ? 'checked' : ''}><span>${esc(r.name)}<span class="small">${esc(r.perms.map(k => ACC.rd.permissions[k] || k).join(' · ') || 'no permissions yet')}</span></span></label>`).join('')
      : '<div class="small faint">No roles yet: make them under Roles.</div>')
      + (groupRoles.length ? `<div class="small faint" style="margin-top:4px">Also from ${groupRoles.map(g => `the ${esc(g.name)} group: ${(g.roles || []).map(id => esc(roles.find(r => r.id === id)?.name || id)).join(', ')}`).join('; ')}.</div>` : '');
    $$('input[type=checkbox]', pr).forEach(cb => cb.onchange = async () => {
      try { await api('/api/admin/users/' + u.user, { method: 'PUT', body: { roles: $$('input:checked', pr).map(x => x.value) } }); await after(); } catch (er) { fail(er); }
    });
  }

  // what they can do
  const pc = panel(sc, 'acc-can', `What ${u.user === me.user ? 'you' : u.user} can do`);
  const from = (k) => [...(u.roles || []).map(id => roles.find(r => r.id === id)).filter(r => r?.perms.includes(k)).map(r => r.name),
    ...groupRoles.flatMap(g => (g.roles || []).map(id => roles.find(r => r.id === id)).filter(r => r?.perms.includes(k)).map(r => `${r.name} (${g.name})`))];
  pc.innerHTML = perms.map(([k, label]) => { const f = u.admin ? ['admin'] : from(k); return `<div class="can${f.length ? '' : ' no'}"><span class="${f.length ? 'ok' : ''}">${f.length ? '✓' : '✕'}</span><span>${esc(label)}</span><span class="from">${esc(f.join(', '))}</span></div>`; }).join('')
    + `<div class="can${u.admin ? '' : ' no'}"><span class="${u.admin ? 'ok' : ''}">${u.admin ? '✓' : '✕'}</span><span>Manage accounts, roles and backups</span><span class="from">admins only</span></div>`;

  // password
  const pw = panel(sc, 'acc-pw', 'Password');
  pw.innerHTML = `<form class="acc-pwf" autocomplete="off"><div class="lp-row"><input class="field" name="pw" type="password" minlength="8" required placeholder="New password (8+)" autocomplete="new-password">
      <button type="button" class="btn sm" data-a="make" title="Make a random password (and show it so you can pass it on)">Make one</button></div>
      <div class="row" style="margin-top:5px;gap:6px"><button class="btn sm primary">Set password</button><span class="small faint">${self ? 'Signs you out on your other devices.' : `Signs ${esc(u.user)} out everywhere.`}</span></div></form>`;
  const f = $('form', pw);
  $('[data-a=make]', f).onclick = () => { f.pw.type = 'text'; f.pw.value = makePassword(); f.pw.select(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/admin/users/' + u.user, { method: 'PUT', body: { password: f.pw.value } }); f.reset(); f.pw.type = 'password'; toast(`Password set for ${u.user}`); } catch (er) { fail(er); }
  };

  // admin
  const pa = panel(sc, 'acc-admin', 'Admin');
  pa.closest('details').open = false;
  pa.innerHTML = `<label class="rl"><input type="checkbox" ${u.admin ? 'checked' : ''} ${self ? 'disabled' : ''}><span>Admin<span class="small">${self ? 'You can\'t take away your own admin rights.' : 'Can manage every account, role, invite and backup, and use everything.'}</span></span></label>`;
  const ac = $('input', pa);
  ac.onchange = async () => {
    const yes = ac.checked;
    if (!confirm(yes ? `Make ${u.user} an admin? They can then manage every account (yours too), roles and backups.` : `Take admin rights away from ${u.user}? They keep their roles.`)) { ac.checked = !yes; return; }
    try { await api('/api/admin/users/' + u.user, { method: 'PUT', body: { admin: yes } }); await after(yes ? `${u.user} is an admin` : `${u.user} isn't an admin any more`); } catch (er) { ac.checked = !yes; fail(er); }
  };

  // recent sign-ins (loaded when opened)
  const pl = panel(sc, 'acc-log', 'Recent sign-ins');
  const det = pl.closest('details');
  det.open = false;
  const fill = async () => {
    if (pl.dataset.done) return;
    pl.dataset.done = 1;
    pl.innerHTML = '<span class="spinner"></span>';
    try {
      const log = await api(`/api/admin/logins?limit=8&user=${encodeURIComponent(u.user)}`);
      pl.innerHTML = (log.map(x => `<div class="can${x.ok ? '' : ' no'}"><span class="${x.ok ? 'ok' : 'lg-bad'}">${x.ok ? '✓' : '✕'}</span><span>${esc(fmtWhen(x.at))}</span><span class="from" title="${esc(x.agent || '')}">${esc(uaShort(x.agent))}</span></div>`).join('') || '<div class="small faint">None in the last 90 days.</div>')
        + '<div class="small" style="margin-top:4px"><a href="#" data-a="full">Full sign-in log</a></div>';
      $('[data-a=full]', pl).onclick = (e) => { e.preventDefault(); const t = state.tabs.find(x => x.id === 'accounts'); t.sec = 'log'; t.logUser = u.user; renderDoc(t); };
    } catch (er) { pl.textContent = er.message; }
  };
  det.addEventListener('toggle', () => { if (det.open) fill(); });

  // delete
  if (!self) {
    const pd = panel(sc, 'acc-del', 'Delete account');
    pd.closest('details').open = false;
    pd.innerHTML = `<div class="small" style="margin-bottom:6px">Their cars move to you; cars shared with them stop being shared; they leave their groups and locations (their own garage goes).</div><button class="btn sm danger">Delete ${esc(u.user)}</button>`;
    $('button', pd).onclick = async () => {
      if (!confirm(`Delete the account ${u.user}? This can't be undone.`)) return;
      try {
        await api('/api/admin/users/' + u.user, { method: 'DELETE' });
        setGarage(await api('/api/garage'));
        inspector.key = null; inspector.draw = null;
        await after(`Deleted ${u.user}`);
        const t = state.tabs.find(x => x.id === 'accounts');
        if (t) t.selUser = null;
        toolbox.loadLocations();
      } catch (er) { fail(er); }
    };
  }
}

// ---------------------------------------------------------------- Roles: one card per role
async function drawRoles(box, t, redraw) {
  await load();
  const perms = Object.entries(ACC.rd.permissions);
  const permBoxes = (sel, name) => perms.map(([k, l]) => `<label class="rl"><input type="checkbox" ${name ? `name="${name}"` : 'data-perm'} value="${esc(k)}" ${sel.includes(k) ? 'checked' : ''}><span>${esc(l)}<span class="small mono">${esc(k)}</span></span></label>`).join('');
  box.innerHTML = `<p class="small" style="margin:0 0 8px">A role is a set of permissions. Give it to people (People › a person) or to a group (everyone in it gets it). Changes apply the next time that person loads the page. Admins always have every permission.</p>
    <div class="role-cards">${ACC.rd.roles.map(r => {
      const who = ACC.users.filter(u => (u.roles || []).includes(r.id)), gs = ACC.groups.filter(g => (g.roles || []).includes(r.id));
      return `<div class="role-card" data-r="${esc(r.id)}"><div class="lp-row"><span class="li-ic">${I.shield}</span><input class="field" data-a="name" value="${esc(r.name)}" maxlength="60"></div>
        <div class="role-perms">${permBoxes(r.perms)}</div>
        <div class="small role-who">${who.length ? who.map(u => `<span class="owner-tag">${esc(u.user)}</span>`).join(' ') : '<span class="faint">Nobody has it yet.</span>'}${gs.length ? ` <span class="faint">+ groups:</span> ${gs.map(g => `<span class="owner-tag">${esc(g.name)}</span>`).join(' ')}` : ''}</div>
        <div class="row"><span class="spacer"></span><button class="btn sm danger" data-a="del">Delete role</button></div></div>`;
    }).join('')}
      <form class="role-card new" id="role-add" autocomplete="off"><div class="lp-row"><span class="li-ic">${I.plus}</span><input class="field" name="name" required maxlength="60" placeholder="New role, e.g. Parts runner"></div>
        <div class="role-perms">${permBoxes([], 'perm')}</div><div class="row"><span class="small err" id="role-msg"></span><span class="spacer"></span><button class="btn sm primary">Add role</button></div></form></div>
    <p class="small faint" style="margin-top:8px">Everything not listed here is open to every signed-in account, or to admins only.</p>`;
  $$('.role-card[data-r]', box).forEach(c => {
    const id = c.dataset.r;
    const save = async () => { try { await api('/api/admin/roles/' + id, { method: 'PUT', body: { name: $('[data-a=name]', c).value, perms: $$('[data-perm]:checked', c).map(x => x.value) } }); redraw(); } catch (er) { toast(er.message); redraw(); } };
    $('[data-a=name]', c).onchange = save;
    $$('[data-perm]', c).forEach(cb => cb.onchange = save);
    $('[data-a=del]', c).onclick = async () => {
      if (!confirm(`Delete the role “${$('[data-a=name]', c).value}”? People and groups that have it lose its permissions.`)) return;
      try { await api('/api/admin/roles/' + id, { method: 'DELETE' }); redraw(); } catch (er) { toast(er.message); }
    };
  });
  $('#role-add', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('/api/admin/roles', { method: 'POST', body: { name: f.name.value, perms: $$('input[name=perm]:checked', f).map(x => x.value) } }); toast('Role added'); redraw(); }
    catch (er) { $('#role-msg').textContent = er.message; }
  };
}

// ---------------------------------------------------------------- Groups: admin-only bundles of roles
async function drawGroups(box, t, redraw) {
  await load();
  const names = ACC.users.map(u => u.user), roles = ACC.rd.roles;
  const run = async (fn) => { try { await fn(); await toolbox.loadGroups(); } catch (er) { toast(er.message); } redraw(); };
  box.innerHTML = `<p class="small" style="margin:0 0 8px">A group gives everyone in it the same roles (e.g. "The crew" with Blackjack and Manual adder). Only admins manage groups.
      Sharing tools and parts goes by location now: see the Toolbox.</p>
    <div class="role-cards">${ACC.groups.map(g => `<div class="role-card" data-g="${esc(g.id)}"><div class="lp-row"><span class="li-ic">${I.people}</span><input class="field" data-a="name" value="${esc(g.name)}" maxlength="60"></div>
        <div class="small faint" style="margin:6px 0 3px">People</div>
        <div>${g.members.map(m => `<span class="owner-tag">${esc(m)} <a href="#" data-rm="${esc(m)}" title="Take ${esc(m)} out">✕</a></span>`).join(' ')}
          <select class="field" data-a="add" style="width:auto"><option value="">+ add…</option>${names.filter(n => !g.members.includes(n)).map(n => `<option>${esc(n)}</option>`).join('')}</select></div>
        <div class="small faint" style="margin:8px 0 3px">Roles for everyone in it</div>
        <div class="role-perms">${roles.map(r => `<label class="rl"><input type="checkbox" data-gr value="${esc(r.id)}" ${(g.roles || []).includes(r.id) ? 'checked' : ''}><span>${esc(r.name)}</span></label>`).join('') || '<span class="small faint">No roles yet.</span>'}</div>
        <div class="row"><span class="spacer"></span><button class="btn sm danger" data-a="del">Delete group</button></div></div>`).join('')}
      <form class="role-card new" id="grp-add" autocomplete="off"><div class="lp-row"><span class="li-ic">${I.plus}</span><input class="field" name="name" required maxlength="60" placeholder="New group, e.g. The crew"></div>
        <div class="small faint" style="margin:6px 0 3px">People</div><div class="role-perms">${names.map(n => `<label class="rl"><input type="checkbox" data-m value="${esc(n)}"><span>${esc(n)}</span></label>`).join('')}</div>
        <div class="small faint" style="margin:8px 0 3px">Roles</div><div class="role-perms">${roles.map(r => `<label class="rl"><input type="checkbox" data-gr value="${esc(r.id)}"><span>${esc(r.name)}</span></label>`).join('') || '<span class="small faint">No roles yet.</span>'}</div>
        <div class="row"><span class="small err" id="grp-msg"></span><span class="spacer"></span><button class="btn sm primary">Add group</button></div></form></div>`;
  $$('.role-card[data-g]', box).forEach(c => {
    const g = ACC.groups.find(x => x.id === c.dataset.g);
    const put = (body) => run(() => api('/api/admin/groups/' + g.id, { method: 'PUT', body }));
    $('[data-a=name]', c).onchange = (e) => put({ name: e.target.value });
    $('[data-a=add]', c).onchange = (e) => { if (e.target.value) put({ members: [...g.members, e.target.value] }); };
    $$('[data-rm]', c).forEach(a => a.onclick = (e) => { e.preventDefault(); put({ members: g.members.filter(m => m !== a.dataset.rm) }); });
    $$('[data-gr]', c).forEach(cb => cb.onchange = () => put({ roles: $$('[data-gr]:checked', c).map(x => x.value) }));
    $('[data-a=del]', c).onclick = () => { if (confirm(`Delete the group “${g.name}”? Its roles stop applying to the people in it.`)) run(() => api('/api/groups/' + g.id, { method: 'DELETE' })); };
  });
  $('#grp-add', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/api/admin/groups', { method: 'POST', body: { name: f.name.value, members: $$('[data-m]:checked', f).map(x => x.value), roles: $$('[data-gr]:checked', f).map(x => x.value) } });
      toast('Group added'); await toolbox.loadGroups(); redraw();
    } catch (er) { $('#grp-msg').textContent = er.message; }
  };
}

// ---------------------------------------------------------------- Sign-in log
async function drawLog(box, t, redraw) {
  const [users, log] = await Promise.all([api('/api/admin/users'), api(`/api/admin/logins?limit=500${t.logUser ? '&user=' + encodeURIComponent(t.logUser) : ''}${t.logFailed ? '&failed=1' : ''}`)]);
  const fails = log.filter(x => !x.ok).length;
  box.innerHTML = `<div class="filters row" style="gap:6px"><select class="field" id="lg-u" style="width:auto"><option value="">Every account</option>${users.map(u => `<option ${u.user === t.logUser ? 'selected' : ''}>${esc(u.user)}</option>`).join('')}</select>
      <label class="row small"><input type="checkbox" id="lg-f" ${t.logFailed ? 'checked' : ''}> failed only</label><span class="spacer"></span>
      <span class="small faint">${log.length} entr${log.length === 1 ? 'y' : 'ies'}${fails ? ` · ${fails} failed` : ''} · kept 90 days</span></div>
    <div class="tbl-wrap"><table class="stable"><thead><tr><th>When</th><th>Account</th><th>Result</th><th class="hide-phone">IP address</th><th>Browser</th></tr></thead><tbody>${log.map(x => `<tr>
      <td class="small">${esc(fmtWhen(x.at))}</td>
      <td>${esc(x.user || '')}${x.ok || users.some(u => u.user === x.user) ? '' : ' <span class="faint small">(no such account)</span>'}</td>
      <td class="small">${x.ok ? `<span class="lg-ok">✓ ${x.what === 'setup' ? 'set up' : 'signed in'}</span>` : '<span class="lg-bad">✕ wrong password</span>'}</td>
      <td class="small mono hide-phone">${esc(x.ip || '')}</td>
      <td class="small" title="${esc(x.agent || '')}">${esc(uaShort(x.agent))}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">Nothing logged yet.</td></tr>'}</tbody></table></div>`;
  $('#lg-u', box).onchange = (e) => { t.logUser = e.target.value; redraw(); };
  $('#lg-f', box).onchange = (e) => { t.logFailed = e.target.checked; redraw(); };
}

// ---------------------------------------------------------------- Backups
async function drawBackups(box, t, redraw) {
  const b = await api('/api/admin/backups');
  box.innerHTML = `<p class="small" style="margin:0 0 8px">Peeg backs up everything people made (accounts, cars, notes, lists, history, photos, toolboxes, locations) about once a day,
    and keeps ${b.keepDays} days of backups (always the newest 3). The search index and store catalogs aren't in them; they're rebuilt.</p>
    ${b.off ? '<p class="err small">Automatic backups are off (GARAGE_BACKUPS=off).</p>' : ''}${b.error ? `<p class="err small">The last backup failed: ${esc(b.error)}</p>` : ''}
    <div class="row" style="margin-bottom:8px;gap:8px;flex-wrap:wrap"><button class="btn primary" id="bk-now" ${b.running ? 'disabled' : ''}>${b.running ? 'Backing up…' : 'Back up now'}</button>
      <span class="small faint">Folder on the server: <code>${esc(b.folder)}</code></span></div>
    ${b.backups.length ? `<div class="tbl-wrap"><table class="stable"><thead><tr><th>Backup</th><th>Made</th><th>Size</th><th></th></tr></thead><tbody>${b.backups.map(x => `<tr>
      <td class="mono small">${esc(x.name)}</td><td class="small">${esc(fmtWhen(x.made))}</td><td class="small">${esc(fmtSize(x.size))}</td>
      <td style="text-align:right"><a class="btn sm" href="/api/admin/backups/${encodeURIComponent(x.name)}" download>Download</a></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="faint">No backups yet. The first one is made a minute after the server starts, or press Back up now.</p>'}
    <p class="small" style="margin-top:10px"><b>To restore:</b> stop Peeg, unzip a backup over the data folder, start Peeg again. Everyone has to sign in again.
      Backups live in the data folder unless <code>GARAGE_BACKUPS</code> points at another folder; put them on another disk or share so a dead disk doesn't take both (docs/HOSTING.md).</p>`;
  $('#bk-now', box).onclick = async () => {
    try { await api('/api/admin/backups', { method: 'POST', body: {} }); } catch (e) { return toast(e.message); }
    redraw();
  };
  if (b.running) setTimeout(() => { if (t.sec === 'backups' && state.active === 'accounts') redraw(); }, 1500);
}

// ---------------------------------------------------------------- Invites (owner request 37): a link that makes one account; shown once
async function drawInvites(box, t, redraw, fresh = null) {
  const [list, { roles }] = await Promise.all([api('/api/admin/invites'), api('/api/admin/roles')]);
  const now = Date.now() / 1000;
  const st = (x) => x.used ? `used by ${esc(x.usedBy || '?')} ${esc(fmtWhen(x.used))}` : x.expires < now ? 'expired' : `open · ${Math.ceil((x.expires - now) / 86400)} day${Math.ceil((x.expires - now) / 86400) === 1 ? '' : 's'} left`;
  const roleName = (id) => roles.find(r => r.id === id)?.name || id;
  box.innerHTML = `<p class="small" style="margin:0 0 8px">An invite link lets one person make their own account (they pick the name and password). Send it however you like; it works once.</p>
    ${fresh ? `<div class="inv-new"><div class="small"><b>New invite link</b> (copy it now: it isn't shown again)</div>
      <div class="row" style="flex-wrap:nowrap;margin-top:4px"><input class="field mono" id="inv-link" readonly value="${esc(location.origin + fresh)}"><button class="btn sm primary" id="inv-copy">Copy</button></div></div>` : ''}
    <form id="inv-f" class="form-grid acc-form" autocomplete="off" style="margin:10px 0">
      <label>Roles</label><div class="role-perms">${roles.length ? roles.map(r => `<label class="rl"><input type="checkbox" value="${esc(r.id)}"><span>${esc(r.name)}</span></label>`).join('') : '<span class="small faint">No roles yet.</span>'}</div>
      <label>Works for</label><select class="field" name="days" style="width:auto">${[1, 3, 7, 14, 30].map(d => `<option value="${d}" ${d === 7 ? 'selected' : ''}>${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select>
      <label>Note</label><input class="field" name="note" maxlength="80" placeholder="optional: who it's for, only you see this">
      <label></label><div class="row"><button class="btn primary">Make invite link</button></div></form>
    ${list.length ? `<div class="tbl-wrap"><table class="stable"><thead><tr><th>Made</th><th>Note</th><th>Roles</th><th>Status</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-id="${esc(x.id)}">
      <td class="small">${esc(fmtWhen(x.created))}<div class="faint">by ${esc(x.by)}</div></td><td class="small">${esc(x.note || '')}</td>
      <td class="small">${(x.roles || []).map(r => esc(roleName(r))).join(', ') || '<span class="faint">none</span>'}</td><td class="small">${st(x)}</td>
      <td style="text-align:right">${!x.used && x.expires >= now ? '<button class="btn sm" data-a="revoke">Withdraw</button>' : '<button class="btn sm" data-a="revoke" title="Take it off the list">✕</button>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="faint">No invite links yet.</p>'}`;
  const copy = $('#inv-copy', box);
  if (copy) copy.onclick = async () => { const i = $('#inv-link', box); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } copy.textContent = 'Copied'; };
  $('#inv-f', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await api('/api/admin/invites', { method: 'POST', body: { roles: $$('.role-perms input:checked', f).map(i => i.value), days: +f.days.value, note: f.note.value } });
      drawInvites(box, t, redraw, r.link).catch(er => toast(er.message));
    } catch (er) { toast(er.message); }
  };
  $$('tr[data-id] [data-a=revoke]', box).forEach(b => b.onclick = async () => {
    try { await api('/api/admin/invites/' + b.closest('tr').dataset.id, { method: 'DELETE' }); drawInvites(box, t, redraw).catch(er => toast(er.message)); } catch (er) { toast(er.message); }
  });
}

// ---------------------------------------------------------------- Site (who runs it, for the privacy page)
async function drawSite(box) {
  const s = await api('/api/legal');
  box.innerHTML = `<p class="small" style="margin:0 0 8px">Shown on the <a href="/legal.html" target="_blank" rel="noopener">Privacy &amp; terms page</a> (linked from the sign-in page and Help). A privacy policy has to say who runs the site and how to reach them.</p>
    <form id="site" class="form-grid acc-form" autocomplete="off">
      <label>Run by</label><input class="field" name="operator" maxlength="120" placeholder="your name (or club / company)" value="${esc(s.operator)}">
      <label>Contact</label><input class="field" name="contact" maxlength="200" placeholder="an email address people can write to" value="${esc(s.contact)}">
      <label>Server location</label><input class="field" name="location" maxlength="120" placeholder="optional, e.g. Maine, USA" value="${esc(s.location)}">
      <label>Policy date</label><input class="field" name="updated" type="date" value="${esc(s.updated)}" style="width:160px">
      <label></label><div class="row"><button class="btn primary">Save</button><span class="small" id="site-msg"></span></div></form>`;
  $('#site', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('/api/admin/site', { method: 'PUT', body: { operator: f.operator.value, contact: f.contact.value, location: f.location.value, updated: f.updated.value } }); $('#site-msg').textContent = 'Saved'; }
    catch (er) { $('#site-msg').textContent = er.message; }
  };
}
