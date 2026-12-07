// accounts: split out of main.js (owner request 38); shared helpers and state come from main.js
import { Manual } from '../manual.js';
import { Toolbox } from '../toolbox.js';
import { $, $$, api, chip, closeModal, esc, garage, me, openModal, setGarage, state, store, toast, toolbox, ws } from '../main.js';
import { fmtSize } from './manuals.js';

// ================================================================ accounts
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
const fmtWhen = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }); };
/** "Chrome · Windows" from a user-agent string */
function uaShort(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|python|urllib/i.test(ua) ? 'script' : '';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(Boolean).join(' · ') || (ua ? ua.slice(0, 40) : '–');
}
/** admins: accounts, roles, groups (with roles), the sign-in log and the site details for the privacy page */
export async function manageAccounts(startTab = 'accounts') {
  openModal('Manage accounts', `<div class="grp acc-tabs" id="acc-tabs">${[['accounts', 'Accounts'], ['roles', 'Roles'], ['groups', 'Groups'], ['invites', 'Invites'], ['log', 'Sign-in log'], ['backups', 'Backups'], ['site', 'Site']].map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</div><div id="acc"><span class="spinner"></span></div>`);
  let tab = startTab, logUser = '', logFailed = false;
  const tabs = $$('#acc-tabs button');
  const go = (t) => { tab = t; tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t)); draw().catch(e => toast(e.message)); };
  tabs.forEach(b => b.onclick = () => go(b.dataset.t));
  const fail = (er) => { toast(er.message); draw(); };
  const draw = async () => {
    const box = $('#acc');
    if (!box) return;
    if (tab === 'accounts') return drawAccounts(box);
    if (tab === 'roles') return drawRoles(box);
    if (tab === 'groups') return drawGroups(box);
    if (tab === 'log') return drawLog(box);
    if (tab === 'backups') return drawBackups(box);
    if (tab === 'invites') return drawInvites(box);
    return drawSite(box);
  };
  const load = () => Promise.all([api('/api/admin/users'), api('/api/admin/roles'), api('/api/admin/groups')]);
  const roleName = (rd, id) => rd.roles.find(r => r.id === id)?.name || id;

  async function drawAccounts(box) {
    const [users, rd] = await load();
    const roles = rd.roles;
    const roleBoxes = (u) => roles.length ? roles.map(r => `<label class="row small" style="gap:3px" title="${esc(r.perms.map(x => rd.permissions[x]).join(', ') || 'no permissions')}"><input type="checkbox" data-role="${esc(r.id)}" ${(u.roles || []).includes(r.id) ? 'checked' : ''}> ${esc(r.name)}</label>`).join('') : '<span class="faint">no roles yet</span>';
    box.innerHTML = `<table class="stable acc-table"><thead><tr><th>User</th><th>Admin</th><th>Roles</th><th>Groups</th><th>Last sign-in</th><th>Last active</th><th>Created</th><th></th></tr></thead><tbody>${users.map(u => `<tr data-u="${esc(u.user)}">
        <td><b style="font-weight:500">${esc(u.user)}</b>${u.user === me.user ? ' <span class="faint">(you)</span>' : ''}</td>
        <td><input type="checkbox" data-a="admin" title="Admin" ${u.admin ? 'checked' : ''} ${u.user === me.user ? 'disabled' : ''}></td>
        <td><div class="row" style="gap:2px 10px">${roleBoxes(u)}${u.admin ? ' <span class="faint">(admins can do everything)</span>' : ''}</div></td>
        <td class="small">${(u.groups || []).map(g => `<span class="owner-tag">${esc(g.name)}</span>`).join(' ') || '<span class="faint">–</span>'}</td>
        <td class="small">${u.lastLogin ? `${esc(fmtWhen(u.lastLogin.at))}<div class="faint" title="${esc(u.lastLogin.agent || '')}">${esc(u.lastLogin.ip || '')} · ${esc(uaShort(u.lastLogin.agent))}</div>` : '<span class="faint">not in the last 90 days</span>'}</td>
        <td class="small">${esc(fmtWhen(u.lastSeen)) || '<span class="faint">–</span>'}</td>
        <td class="small">${esc((u.created || '').slice(0, 10))}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-a="log" title="This account's sign-ins">Log</button> <button class="btn sm" data-a="pw">Set password…</button> ${u.user === me.user ? '' : '<button class="btn sm danger" data-a="del">Delete</button>'}</td></tr>`).join('')}</tbody></table>
      <form id="acc-add" class="row" style="margin-top:12px" autocomplete="off">
        <b>Add account</b><input class="field" name="user" placeholder="user name" required style="width:140px">
        <input class="field" name="password" type="text" placeholder="temporary password (8+)" required minlength="8" style="width:190px">
        <label class="row small"><input type="checkbox" name="admin"> admin</label><button class="btn primary">Add</button><span class="small" id="acc-msg"></span></form>
      <p class="small" style="margin-top:10px">Accounts and password hashes are stored on this server (data/accounts.json). Give people their temporary password; they can change it under their name (top right) › Change password. Deleting an account hands its cars to you.
        <b>Last sign-in</b> comes from the sign-in log (kept 90 days); <b>last active</b> is when one of their sign-ins was last used (to the hour).</p>`;
    $$('[data-u]', box).forEach(tr => {
      const u = tr.dataset.u;
      $$('[data-role]', tr).forEach(cb => cb.onchange = async () => {
        try { await api('/api/admin/users/' + u, { method: 'PUT', body: { roles: $$('[data-role]:checked', tr).map(x => x.dataset.role) } }); draw(); } catch (er) { fail(er); }
      });
      $('[data-a=admin]', tr).onchange = async (e) => { try { await api('/api/admin/users/' + u, { method: 'PUT', body: { admin: e.target.checked } }); } catch (er) { fail(er); } };
      $('[data-a=log]', tr).onclick = () => { logUser = u; go('log'); };
      $('[data-a=pw]', tr).onclick = async () => { const pw = prompt(`New password for ${u} (8+ characters). They'll be signed out everywhere.`); if (!pw) return; try { await api('/api/admin/users/' + u, { method: 'PUT', body: { password: pw } }); toast('Password set'); } catch (er) { toast(er.message); } };
      const del = $('[data-a=del]', tr);
      if (del) del.onclick = async () => { if (!confirm(`Delete account ${u}? Cars they own move to you; their shares are removed and they leave their groups.`)) return; try { await api('/api/admin/users/' + u, { method: 'DELETE' }); setGarage(await api('/api/garage')); draw(); } catch (er) { toast(er.message); } };
    });
    $('#acc-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/users', { method: 'POST', body: { user: f.user.value, password: f.password.value, admin: f.admin.checked } }); toast('Account added'); draw(); }
      catch (er) { $('#acc-msg').textContent = er.message; }
    };
  }

  async function drawRoles(box) {
    const [users, rd, groups] = await load();
    const roles = rd.roles, perms = Object.entries(rd.permissions);
    box.innerHTML = `<p class="small" style="margin:0 0 6px">A role is a set of permissions. Give it to accounts (Accounts tab) or to a whole group (Groups tab): everyone in that group gets it. Changes apply the next time that person loads the page. Admins always have every permission.</p>
      <table class="stable"><thead><tr><th>Role</th>${perms.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th>Accounts</th><th>Groups</th><th></th></tr></thead><tbody>${roles.map(r => `<tr data-r="${esc(r.id)}">
        <td><input class="field" data-a="name" value="${esc(r.name)}" style="width:180px"></td>
        ${perms.map(([k]) => `<td><input type="checkbox" data-perm="${esc(k)}" ${r.perms.includes(k) ? 'checked' : ''}></td>`).join('')}
        <td class="small">${users.filter(u => (u.roles || []).includes(r.id)).map(u => esc(u.user)).join(', ') || '–'}</td>
        <td class="small">${groups.filter(g => (g.roles || []).includes(r.id)).map(g => esc(g.name)).join(', ') || '–'}</td>
        <td style="text-align:right"><button class="btn sm danger" data-a="delrole">Delete</button></td></tr>`).join('') || `<tr><td colspan="${perms.length + 4}" class="faint">No roles yet.</td></tr>`}</tbody></table>
      <form id="role-add" class="row" style="margin-top:8px" autocomplete="off">
        <b>Add role</b><input class="field" name="name" placeholder="role name, e.g. Manual adder" required style="width:220px">
        ${perms.map(([k, l]) => `<label class="row small"><input type="checkbox" name="perm" value="${esc(k)}"> ${esc(l)}</label>`).join('')}
        <button class="btn primary">Add</button><span class="small" id="role-msg"></span></form>
      <p class="small faint" style="margin-top:8px">Permissions so far: ${perms.map(([k, l]) => `<b>${esc(l)}</b> (<code>${esc(k)}</code>)`).join(', ')}. Everything else is open to every signed-in account or limited to admins.</p>`;
    $$('[data-r]', box).forEach(tr => {
      const id = tr.dataset.r;
      const save = async () => {
        try { await api('/api/admin/roles/' + id, { method: 'PUT', body: { name: $('[data-a=name]', tr).value, perms: $$('[data-perm]:checked', tr).map(x => x.dataset.perm) } }); draw(); } catch (er) { fail(er); }
      };
      $('[data-a=name]', tr).onchange = save;
      $$('[data-perm]', tr).forEach(cb => cb.onchange = save);
      $('[data-a=delrole]', tr).onclick = async () => {
        const name = $('[data-a=name]', tr).value;
        if (!confirm(`Delete the role “${name}”? Accounts and groups that have it lose its permissions.`)) return;
        try { await api('/api/admin/roles/' + id, { method: 'DELETE' }); draw(); } catch (er) { toast(er.message); }
      };
    });
    $('#role-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/roles', { method: 'POST', body: { name: f.name.value, perms: $$('input[name=perm]:checked', f).map(x => x.value) } }); toast('Role added'); draw(); }
      catch (er) { $('#role-msg').textContent = er.message; }
    };
  }

  async function drawGroups(box) {
    const [users, rd, groups] = await load();
    const names = users.map(u => u.user);
    const checks = (list, sel, attr) => list.map(([v, l]) => `<label class="row small" style="gap:3px"><input type="checkbox" ${attr}="${esc(v)}" ${sel.includes(v) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
    box.innerHTML = `<p class="small" style="margin:0 0 6px">Groups are the people who share tools with each other (each group gets its own section in their Toolbox). Give a group <b>roles</b> and everyone in it gets those permissions;
        only admins can change who's in a group that has roles. People can also make their own groups from the Toolbox; they're all listed here.</p>
      <table class="stable"><thead><tr><th>Group</th><th>Members</th><th>Roles (for everyone in it)</th><th>Made by</th><th></th></tr></thead><tbody>${groups.map(g => `<tr data-g="${esc(g.id)}">
        <td><input class="field" data-a="name" value="${esc(g.name)}" style="width:160px"></td>
        <td><div class="row" style="gap:2px 10px">${checks(names.map(n => [n, n]), g.members, 'data-m')}</div></td>
        <td><div class="row" style="gap:2px 10px">${rd.roles.length ? checks(rd.roles.map(r => [r.id, r.name]), g.roles || [], 'data-gr') : '<span class="faint">no roles yet</span>'}</div></td>
        <td><select class="field" data-a="owner" style="width:auto">${g.members.map(m => `<option ${m === g.owner ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></td>
        <td style="text-align:right"><button class="btn sm danger" data-a="delg">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="faint">No groups yet.</td></tr>'}</tbody></table>
      <form id="grp-add" style="margin-top:10px" autocomplete="off">
        <div class="row"><b>Add group</b><input class="field" name="name" placeholder="group name, e.g. The garage guys" required maxlength="60" style="width:220px"><button class="btn primary">Add</button><span class="small" id="grp-msg"></span></div>
        <div class="row small" style="gap:2px 10px;margin-top:4px"><span class="faint">Members:</span>${checks(names.map(n => [n, n]), [], 'data-m')}</div>
        <div class="row small" style="gap:2px 10px;margin-top:4px"><span class="faint">Roles:</span>${rd.roles.length ? checks(rd.roles.map(r => [r.id, r.name]), [], 'data-gr') : '<span class="faint">none yet (Roles tab)</span>'}</div></form>`;
    $$('[data-g]', box).forEach(tr => {
      const id = tr.dataset.g;
      const save = async (extra = {}) => {
        try {
          await api('/api/admin/groups/' + id, { method: 'PUT', body: { name: $('[data-a=name]', tr).value, members: $$('[data-m]:checked', tr).map(x => x.dataset.m), roles: $$('[data-gr]:checked', tr).map(x => x.dataset.gr), ...extra } });
          await toolbox.loadGroups(); draw();
        } catch (er) { fail(er); }
      };
      $('[data-a=name]', tr).onchange = () => save();
      $$('[data-m], [data-gr]', tr).forEach(cb => cb.onchange = () => save());
      $('[data-a=owner]', tr).onchange = (e) => save({ owner: e.target.value });
      $('[data-a=delg]', tr).onclick = async () => {
        if (!confirm(`Delete the group “${$('[data-a=name]', tr).value}”? Nobody's tools are deleted; they stop being shared through it, and its roles stop applying.`)) return;
        try { await api('/api/groups/' + id, { method: 'DELETE' }); await toolbox.loadGroups(); draw(); } catch (er) { toast(er.message); }
      };
    });
    $('#grp-add').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api('/api/admin/groups', { method: 'POST', body: { name: f.name.value, members: $$('[data-m]:checked', f).map(x => x.dataset.m), roles: $$('[data-gr]:checked', f).map(x => x.dataset.gr) } });
        toast('Group added'); await toolbox.loadGroups(); draw();
      } catch (er) { $('#grp-msg').textContent = er.message; }
    };
  }

  async function drawLog(box) {
    const [users, log] = await Promise.all([api('/api/admin/users'), api(`/api/admin/logins?limit=500${logUser ? '&user=' + encodeURIComponent(logUser) : ''}${logFailed ? '&failed=1' : ''}`)]);
    const fails = log.filter(x => !x.ok).length;
    box.innerHTML = `<div class="row" style="margin-bottom:6px"><select class="field" id="lg-u" style="width:auto"><option value="">Every account</option>${users.map(u => `<option ${u.user === logUser ? 'selected' : ''}>${esc(u.user)}</option>`).join('')}</select>
        <label class="row small"><input type="checkbox" id="lg-f" ${logFailed ? 'checked' : ''}> failed only</label><span class="spacer"></span>
        <span class="small faint">${log.length} entr${log.length === 1 ? 'y' : 'ies'}${fails ? ` · ${fails} failed` : ''} · kept 90 days</span></div>
      <table class="stable"><thead><tr><th>When</th><th>Account</th><th>Result</th><th>IP address</th><th>Browser</th></tr></thead><tbody>${log.map(x => `<tr>
        <td class="small">${esc(fmtWhen(x.at))}</td>
        <td>${esc(x.user || '')}${x.ok || users.some(u => u.user === x.user) ? '' : ' <span class="faint small">(no such account)</span>'}</td>
        <td class="small">${x.ok ? `<span class="lg-ok">✓ ${x.what === 'setup' ? 'set up' : 'signed in'}</span>` : '<span class="lg-bad">✕ wrong password</span>'}</td>
        <td class="small mono">${esc(x.ip || '')}</td>
        <td class="small" title="${esc(x.agent || '')}">${esc(uaShort(x.agent))}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">Nothing logged yet. Sign-ins are logged from now on.</td></tr>'}</tbody></table>`;
    $('#lg-u').onchange = (e) => { logUser = e.target.value; draw(); };
    $('#lg-f').onchange = (e) => { logFailed = e.target.checked; draw(); };
  }

  async function drawBackups(box) {
    const b = await api('/api/admin/backups');
    box.innerHTML = `<p class="small" style="margin:0 0 8px">Peeg backs up everything people made (accounts, cars, notes, lists, history, photos, toolboxes, groups) about once a day,
      and keeps ${b.keepDays} days of backups (always the newest 3). The search index and store catalogs aren't in them; they're rebuilt.</p>
      ${b.off ? '<p class="err small">Automatic backups are off (GARAGE_BACKUPS=off).</p>' : ''}${b.error ? `<p class="err small">The last backup failed: ${esc(b.error)}</p>` : ''}
      <div class="row" style="margin-bottom:8px"><button class="btn primary" id="bk-now" ${b.running ? 'disabled' : ''}>${b.running ? 'Backing up…' : 'Back up now'}</button>
        <span class="small faint">Folder on the server: <code>${esc(b.folder)}</code></span></div>
      ${b.backups.length ? `<table class="stable"><thead><tr><th>Backup</th><th>Made</th><th>Size</th><th></th></tr></thead><tbody>${b.backups.map(x => `<tr>
        <td class="mono small">${esc(x.name)}</td><td class="small">${esc(fmtWhen(x.made))}</td><td class="small">${esc(fmtSize(x.size))}</td>
        <td style="text-align:right"><a class="btn sm" href="/api/admin/backups/${encodeURIComponent(x.name)}" download>Download</a></td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">No backups yet. The first one is made a minute after the server starts, or press Back up now.</p>'}
      <p class="small" style="margin-top:10px"><b>To restore:</b> stop Peeg, unzip a backup over the data folder, start Peeg again. Everyone has to sign in again.
        Backups live in the data folder unless <code>GARAGE_BACKUPS</code> points at another folder; put them on another disk or share so a dead disk doesn't take both (docs/HOSTING.md).</p>`;
    $('#bk-now', box).onclick = async () => {
      try { await api('/api/admin/backups', { method: 'POST', body: {} }); } catch (e) { return toast(e.message); }
      draw();
    };
    if (b.running) setTimeout(() => { if (tab === 'backups') draw().catch(() => {}); }, 1500);
  }
  // invite links (owner request 37): a link that makes one account, with roles picked here; the link is shown once
  async function drawInvites(box, fresh = null) {
    const [list, { roles }] = await Promise.all([api('/api/admin/invites'), api('/api/admin/roles')]);
    const now = Date.now() / 1000;
    const state = (x) => x.used ? `used by ${esc(x.usedBy || '?')} ${esc(fmtWhen(x.used))}` : x.expires < now ? 'expired' : `open · ${Math.ceil((x.expires - now) / 86400)} day${Math.ceil((x.expires - now) / 86400) === 1 ? '' : 's'} left`;
    const roleName = (id) => roles.find(r => r.id === id)?.name || id;
    box.innerHTML = `<p class="small" style="margin:0 0 8px">An invite link lets one person make their own account (they pick the name and password). Send it however you like; it works once.</p>
      ${fresh ? `<div class="inv-new"><div class="small"><b>New invite link</b> (copy it now: it isn't shown again)</div>
        <div class="row" style="flex-wrap:nowrap;margin-top:4px"><input class="field mono" id="inv-link" readonly value="${esc(location.origin + fresh)}"><button class="btn sm primary" id="inv-copy">Copy</button></div></div>` : ''}
      <form id="inv-f" class="form-grid" autocomplete="off" style="margin:10px 0">
        <label>Roles</label><div class="chips">${roles.length ? roles.map(r => `<label class="chip-x mt-chip"><input type="checkbox" value="${esc(r.id)}"> ${esc(r.name)}</label>`).join('') : '<span class="small faint">No roles yet.</span>'}</div>
        <label>Works for</label><select class="field" name="days" style="width:auto">${[1, 3, 7, 14, 30].map(d => `<option value="${d}" ${d === 7 ? 'selected' : ''}>${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select>
        <label>Note</label><input class="field" name="note" maxlength="80" placeholder="optional: who it's for, only you see this">
        <label></label><div class="row"><button class="btn primary">Make invite link</button></div></form>
      ${list.length ? `<table class="stable"><thead><tr><th>Made</th><th>Note</th><th>Roles</th><th>Status</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-id="${esc(x.id)}">
        <td class="small">${esc(fmtWhen(x.created))}<div class="faint">by ${esc(x.by)}</div></td><td class="small">${esc(x.note || '')}</td>
        <td class="small">${(x.roles || []).map(r => esc(roleName(r))).join(', ') || '<span class="faint">none</span>'}</td><td class="small">${state(x)}</td>
        <td style="text-align:right">${!x.used && x.expires >= now ? '<button class="btn sm" data-a="revoke">Withdraw</button>' : '<button class="btn sm" data-a="revoke" title="Take it off the list">✕</button>'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="faint">No invite links yet.</p>'}`;
    const copy = $('#inv-copy', box);
    if (copy) copy.onclick = async () => { const i = $('#inv-link', box); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } copy.textContent = 'Copied'; };
    $('#inv-f', box).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await api('/api/admin/invites', { method: 'POST', body: { roles: $$('.chips input:checked', f).map(i => i.value), days: +f.days.value, note: f.note.value } });
        drawInvites(box, r.link).catch(er => toast(er.message));
      } catch (er) { toast(er.message); }
    };
    $$('tr[data-id] [data-a=revoke]', box).forEach(b => b.onclick = async () => {
      try { await api('/api/admin/invites/' + b.closest('tr').dataset.id, { method: 'DELETE' }); drawInvites(box).catch(er => toast(er.message)); } catch (er) { toast(er.message); }
    });
  }
  async function drawSite(box) {
    const s = await api('/api/legal');
    box.innerHTML = `<p class="small" style="margin:0 0 8px">Shown on the <a href="/legal.html" target="_blank" rel="noopener">Privacy &amp; terms page</a> (linked from the sign-in page and Help). A privacy policy has to say who runs the site and how to reach them.</p>
      <form id="site" class="form-grid" autocomplete="off">
        <label>Run by</label><input class="field" name="operator" maxlength="120" placeholder="your name (or club / company)" value="${esc(s.operator)}">
        <label>Contact</label><input class="field" name="contact" maxlength="200" placeholder="an email address people can write to" value="${esc(s.contact)}">
        <label>Server location</label><input class="field" name="location" maxlength="120" placeholder="optional, e.g. Maine, USA" value="${esc(s.location)}">
        <label>Policy date</label><input class="field" name="updated" type="date" value="${esc(s.updated)}" style="width:160px">
        <label></label><div class="row"><button class="btn primary">Save</button><span class="small" id="site-msg"></span></div></form>`;
    $('#site').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('/api/admin/site', { method: 'PUT', body: { operator: f.operator.value, contact: f.contact.value, location: f.location.value, updated: f.updated.value } }); $('#site-msg').textContent = 'Saved'; }
      catch (er) { $('#site-msg').textContent = er.message; }
    };
  }
  go(tab);
}
