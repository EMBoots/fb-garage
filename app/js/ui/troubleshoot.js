// troubleshoot: split out of main.js (owner request 38); shared helpers and state come from main.js
import { DSTATUS, KINDS, byId, node as diagNode, summary as diagSummary, asText as diagText, dropSubCheck, edge, edgeLabel, kids, loose, moveNode, newLabel, pathText, removeNode, rootOf, subCheck, suspects } from '../diag.js';
import { cleanUrl, sourceOf } from '../workspace.js';
import { $, $$, canEdit, car, closeTab, debounce, esc, fmtMoney, ic, manual, me, money, panel, pname, store, toast, ws } from '../main.js';
import { renderChecklist } from './checklists.js';
import { openHistory } from './history.js';
import { isLink, linkFields, lookupLink, openShopping, partPicker } from './shopping.js';
import { trashed } from './trash.js';

// ================================================================ troubleshooting: flowchart + suspect list (diag.js)
// t.sel = the selected box (edited in the panel beside the chart). Box kinds: check (answers), action (something you do, then
// on), group (several checks in one place, each OK / Bad) and possible cause. Click the answer you got on a check's line, tick an
// action done, mark a group's checks OK / Bad: the lines the answers lead down light up, the rest fade, and causes down faded
// lines count as ruled out. Boxes can be dragged: onto a box = hang it under that box; onto a line's label = put it in that
// line (moving just that step in the timeline); onto Start = make it the first step. The panel's Move menu does the same.
const DG_NEW = { test: 'Next check', action: 'Next action', group: 'Group of checks', cause: 'Possible cause' };
const DG_TEXT = { test: 'What to check', action: 'What to do', group: 'Where (several checks in one place)', cause: 'What it could be' };
const DG_HOLD = { test: 'e.g. Fuse #12 (instrument lamps) OK?', action: 'e.g. Take the cluster out of the dash', group: 'e.g. Fuse & relay panel (under the dash cover)', cause: 'e.g. Bad relay' };
const SHOP_ST = [['need', 'To buy'], ['ordered', 'Ordered'], ['have', 'Have it']];
// shopping items linked to a possible cause or an action (n.shop = shopping ids; ones deleted from the list are skipped)
const nodeShop = (n) => (n?.shop || []).map(id => ws.shopping.find(x => x.id === id)).filter(Boolean);
const shopAvail = (n) => ws.shopping.filter(x => !(n?.shop || []).includes(x.id))
  .sort((a, b) => (a.status === 'have') - (b.status === 'have') || String(a.name).localeCompare(String(b.name)));
// short badge for a cause's / action's linked parts: "[cart] Lamp relay $14.07" / "[cart] 3 parts $52.10 · 1 have"
function shopBadge(n) {
  const xs = nodeShop(n);
  if (!xs.length) return '';
  const sum = xs.reduce((a, x) => a + money(x.price) * (+x.qty || 1), 0), have = xs.filter(x => x.status === 'have').length;
  const st = have === xs.length ? 'have' : xs.some(x => x.status === 'need') ? 'need' : 'ordered';
  const what = xs.length === 1 ? (xs[0].name || 'Part').slice(0, 28) : `${xs.length} ${xs.every(x => (x.kind || 'part') === 'part') ? 'parts' : xs.every(x => x.kind === 'tool') ? 'tools' : 'items'}`;
  const tail = xs.length === 1 ? (st !== 'need' ? ' · ' + SHOP_ST.find(([k]) => k === st)[1].toLowerCase() : '') : have ? ` · ${have} have` : '';
  return `<span class="dg-buy b-${st}" title="${esc(xs.map(x => `${x.name || 'Part'}${x.price ? ' ' + x.price : ''} (${SHOP_ST.find(([k]) => k === x.status)?.[1] || x.status})`).join('\n'))}">${ic('shopping')}${esc(what)}${sum ? ' ' + fmtMoney(sum) : ''}${esc(tail)}</span>`;
}
export function renderDiag(el, t, c) {
  const ro = !canEdit();
  const root = rootOf(c);
  if (!byId(c, t.sel)) t.sel = root?.id || null;
  const sel = byId(c, t.sel);
  const S = suspects(c), sum = diagSummary(c), stOf = new Map(S.map(s => [s.n.id, s]));
  const stLabel = (s) => s.st ? DSTATUS[s.st] + (s.auto ? ' · by the answers' : '') : 'Untested';
  const ord = (p) => (k) => (p.type === 'group' && k.via ? (p.checks || []).findIndex(x => x.id === k.via) : 999);
  const kidsOf = (n) => n.type === 'cause' ? [] : kids(c, n.id).sort((a, b) => ord(n)(a) - ord(n)(b));
  const box = (n) => {
    const s = stOf.get(n.id);
    const cls = n.type + (n.type === 'cause' ? ' st-' + (s.st || 'open') : '') + (n.type === 'action' && n.done ? ' done' : '') + (t.sel === n.id ? ' sel' : '');
    const body = n.type === 'action' ? `<button class="dg-done${n.done ? ' on' : ''}" data-done="${esc(n.id)}" title="${n.done ? 'Not done after all' : 'Tick it once it\'s done'}">${n.done ? '✓ Done' : '○ Done?'}</button>`
      : n.type === 'group' ? `<div class="dg-subs">${(n.checks || []).map(x => `<div class="dg-subrow r-${esc(x.res || 'open')}" data-sub="${esc(n.id)}:${esc(x.id)}"><span class="grow">${esc(x.text) || '<span class="faint">(empty)</span>'}</span><button data-res="ok" title="It's fine">OK</button><button data-res="bad" title="It's bad">Bad</button></div>`).join('') || '<div class="faint">No checks yet: add them in the panel.</div>'}</div>`
      : '';
    return `<div class="dg-n ${esc(cls)}" data-n="${esc(n.id)}" draggable="${ro ? 'false' : 'true'}">
      <span class="dg-k">${n === root ? 'First: ' : ''}${esc(KINDS[n.type] || n.type)}</span>
      <div class="dg-t">${esc(n.text) || '<span class="faint">(empty)</span>'}</div>
      ${n.notes ? `<div class="dg-note">${esc(n.notes.slice(0, 160))}</div>` : ''}${body}
      ${n.type === 'cause' || n.type === 'action' ? shopBadge(n) : ''}${s ? `<span class="dg-st">${esc(stLabel(s))}</span>` : ''}</div>`;
  };
  const pill = (p, k) => {
    const e = edge(c, p, k), lb = esc(edgeLabel(c, p, k)), line = `data-line="${esc(p.id)}:${esc(k.id)}"`;
    if (p.type === 'test') return `<button class="dg-a" ${line} data-pick="${esc(p.id)}:${esc(k.id)}" title="${e === 'on' ? 'Undo this answer' : 'Pick this answer: it is what you got'}">${lb}</button>`;
    if (p.type === 'action') return `<button class="dg-a" ${line} data-done="${esc(p.id)}" title="${p.done ? 'Not done after all' : 'Done: carry on'}">${lb}</button>`;
    return `<span class="dg-a auto" ${line} title="Follows from the group's checks (OK / Bad)">${lb}</span>`;
  };
  const tree = (n, depth) => {
    const ks = depth < 60 ? kidsOf(n) : [];
    return box(n) + (ks.length ? `<ul>${ks.map(k => `<li class="${{ on: 'on', off: 'off' }[edge(c, n, k)] || ''}">${pill(n, k)}${tree(k, depth + 1)}</li>`).join('')}</ul>` : '');
  };
  const free = loose(c);
  const inChart = c.nodes.filter(n => n.parent || n === root);
  const short = (n) => esc((n.text || '(empty)').slice(0, 48));
  const moveMenu = () => {
    if (!sel) return '';
    const before = sel.type === 'cause' ? [] : inChart.filter(y => y !== sel && y.parent && y.parent !== sel.id);
    const under = inChart.filter(x => x !== sel && x.type !== 'cause');
    return `<select class="field" data-a="move"><option value="">Move it…</option>
      ${sel.type !== 'cause' && sel !== root ? `<option value="start">First, before “${short(root)}”</option>` : ''}
      ${before.length ? `<optgroup label="Into the line, just before">${before.map(y => `<option value="line:${esc(y.parent)}:${esc(y.id)}">${short(y)}</option>`).join('')}</optgroup>` : ''}
      <optgroup label="Under (as another answer / way on)">${under.map(x => `<option value="under:${esc(x.id)}">${short(x)}</option>${x.type === 'group' ? (x.checks || []).map(g => `<option value="under:${esc(x.id)}:${esc(g.id)}">${short(x)} › when “${esc((g.text || '?').slice(0, 30))}” is bad</option>`).join('') : ''}`).join('')}</optgroup></select>`;
  };
  const addForm = (p) => `<form class="dg-addans" autocomplete="off"><input class="field" name="label" placeholder="${p.type === 'test' ? 'Answer: Yes / 0 V / Blown' : p.type === 'action' ? 'Then' : 'All OK'}"><select class="field" name="to">
      <option value="test">→ check</option><option value="action">→ action</option><option value="group">→ group of checks</option><option value="cause">→ possible cause</option>
      ${free.map(f => `<option value="${esc(f.id)}">→ ${esc(f.text || '(empty)')}</option>`).join('')}</select>
      <input class="field" name="text" placeholder="What comes next"><button class="btn sm primary">Add</button></form>`;
  const kidRow = (p, k) => `<div class="dg-ans${edge(c, p, k) === 'on' ? ' on' : ''}" ${p.type === 'test' ? `data-pick="${esc(p.id)}:${esc(k.id)}"` : `data-go="${esc(k.id)}"`}><span class="dg-radio"></span><b>${esc(edgeLabel(c, p, k))}</b><span class="faint">→ ${esc(k.text || DG_NEW[k.type])}</span></div>`;
  const inspector = () => {
    if (!sel) return '';
    const ty = sel.type, ks = kidsOf(sel), s = stOf.get(sel.id), par = byId(c, sel.parent);
    const types = Object.entries(KINDS).filter(([k]) => !(sel === root && k === 'cause'));
    return `<div class="dg-insp">
      <div class="row" style="flex-wrap:wrap;gap:4px"><b>${esc(KINDS[ty])}</b><span class="spacer"></span>
        <span class="grp">${types.map(([k, v]) => `<button class="btn sm${ty === k ? ' on' : ''}" data-ty="${k}" ${k === 'cause' && ks.length ? 'disabled title="Take what\'s under it away first"' : `title="${esc(v)}"`}>${{ test: 'Check', action: 'Action', group: 'Group', cause: 'Cause' }[k]}</button>`).join('')}</span></div>
      ${par?.type === 'group' ? `<label>Comes from (in “${esc(par.text || '?')}”)<select class="field" data-i="via"><option value="">All OK: the way on</option>${(par.checks || []).map(g => `<option value="${esc(g.id)}" ${sel.via === g.id ? 'selected' : ''}>“${esc(g.text || '?')}” is bad</option>`).join('')}</select></label>` : ''}
      ${par && !(par.type === 'group' && sel.via) ? `<label>${par.type === 'test' ? 'Answer that leads here' : 'Label on the line'} (from “${esc(par.text || '?')}”)<input class="field" data-i="label" value="${esc(sel.label)}" placeholder="${par.type === 'test' ? 'Yes, No, 0 V, Blown…' : par.type === 'action' ? 'Then' : 'All OK'}"></label>` : ''}
      <label>${DG_TEXT[ty]}<input class="field" data-i="text" value="${esc(sel.text)}" placeholder="${DG_HOLD[ty]}"></label>
      <label>Notes<textarea class="field" data-i="notes" data-size="dg-notes:${esc(sel.id)}" rows="3" placeholder="${ty === 'cause' ? 'Why, part number, how it was fixed…' : 'How to do it, what you measured, the manual page…'}">${esc(sel.notes)}</textarea></label>
      ${ty === 'test' ? `<div class="dg-sub">Answers ${ks.length ? '<span class="faint">click the one you got</span>' : ''}</div>
        ${ks.map(k => kidRow(sel, k)).join('')}${addForm(sel)}${ks.length ? '' : '<button class="btn sm" data-a="yn">+ Yes / No</button>'}` : ''}
      ${ty === 'action' ? `<label class="dg-chk"><input type="checkbox" data-a="adone" ${sel.done ? 'checked' : ''}> Done</label>
        ${partsSec()}
        <div class="dg-sub">Then</div>${ks.map(k => kidRow(sel, k)).join('')}${addForm(sel)}` : ''}
      ${ty === 'group' ? `<div class="dg-sub">Checks done here <span class="faint">OK / Bad</span></div>
        ${(sel.checks || []).map(g => `<div class="dg-gc"><input class="field" data-gc="${esc(g.id)}" value="${esc(g.text)}" placeholder="What to check"><span class="grp"><button class="btn sm${g.res === 'ok' ? ' on' : ''}" data-gres="${esc(g.id)}:ok">OK</button><button class="btn sm${g.res === 'bad' ? ' on bad' : ''}" data-gres="${esc(g.id)}:bad">Bad</button></span><button class="hbtn" data-gcause="${esc(g.id)}" title="Add what it means when this is bad">+ cause</button><button class="hbtn" data-gdel="${esc(g.id)}" title="Remove this check">✕</button></div>`).join('')}
        <form class="ck-add dg-addgc" autocomplete="off" style="margin-top:2px"><input class="field" name="text" placeholder="Add a check here, e.g. Lamp relay clicks"><button class="btn sm primary">Add</button></form>
        <div class="dg-sub">When they're all OK</div>${ks.filter(k => !k.via).map(k => kidRow(sel, k)).join('')}${addForm(sel)}` : ''}
      ${ty === 'cause' ? `<div class="dg-sub">Status${s?.auto && s.st ? ` <span class="faint">now ${esc(DSTATUS[s.st])} by the answers</span>` : ''}</div>
        <div class="grp">${Object.entries(DSTATUS).map(([k, v]) => `<button class="btn sm${(sel.status || '') === k ? ' on' : ''}" data-cst="${k}">${k ? v : 'Auto'}</button>`).join('')}</div>
        ${partsSec()}` : ''}
      <div class="dg-foot">${moveMenu()}${sel === root ? '' : `<button class="btn sm danger" data-a="delnode" ${ks.length ? 'title="Delete this box and everything under it"' : ''}>Delete${ks.length ? ' with what\'s under it' : ''}</button>`}</div>
    </div>`;
  };
  // parts and tools for a cause (what fixes it) or an action (what it takes: a trim tool, new clips…): linked shopping items
  const partsSec = () => {
    const act = sel.type === 'action';
    return `<label><span>Car part <span class="faint">${act ? "it's done on" : "it's in"} (new parts to get are filed under it)</span></span><span id="dg-cpart"></span></label>
        <div class="dg-sub">${act ? 'Parts &amp; tools for it' : 'Parts to get'} <span class="faint">on the shopping list</span></div>
        ${nodeShop(sel).map(x => `<div class="dg-shop"><span class="grow" data-openshop title="Open the shopping list">${ic('shopping')}${esc(x.name || '(unnamed)')}<small>${[x.price, (+x.qty || 1) > 1 ? '×' + x.qty : '', x.source].filter(Boolean).map(esc).join(' · ')}</small></span>
          <select class="field" data-shst="${esc(x.id)}">${SHOP_ST.map(([k, v]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <button class="hbtn" data-unshop="${esc(x.id)}" title="Unlink it (it stays on the shopping list)">✕</button></div>`).join('')}
        ${shopAvail(sel).length ? `<select class="field" data-a="linkshop"><option value="">Link one already on the shopping list…</option>${shopAvail(sel).map(x => `<option value="${esc(x.id)}">${esc(x.name || '(unnamed)')}${x.price ? ' · ' + esc(x.price) : ''} (${esc(SHOP_ST.find(([k]) => k === x.status)?.[1] || x.status)})</option>`).join('')}</select>` : ''}
        <form class="ck-add dg-addshop" autocomplete="off" style="margin-top:2px"><input class="field" name="name" placeholder="${act ? 'Add a part or tool, e.g. Trim panel tool' : 'Add a part to get'}, or paste a link"><select class="field" name="kind" title="Part, tool or supply"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select><input class="field" name="price" placeholder="$" style="width:64px"><button class="btn sm primary">Add</button></form>`;
  };
  const scroll = [$('.dg-flow', el)?.scrollLeft || 0, $('.dg-flow', el)?.scrollTop || 0];
  el.innerHTML = `<div class="ck dg">
    <div class="row" style="flex-wrap:nowrap"><input class="title" value="${esc(c.title)}"><button class="btn" id="clog" title="Add this job to the car's service history, with the answers and what you found">Log in history</button><button class="btn danger" id="cdel">Delete</button></div>
    <div class="row small" style="margin-top:6px">
      <span>Part</span><span id="cpart" class="ck-part"></span>
      <span>Project</span><select id="cproj" class="field" style="width:auto;max-width:200px"><option value="">— none —</option>${ws.projects.map(pj => `<option value="${esc(pj.id)}" ${c.project === pj.id ? 'selected' : ''}>${esc(pj.title)}</option>`).join('')}</select>
      <span class="spacer"></span><span>${esc(sum.text)}</span><button class="hbtn" id="dg-reset" title="Forget every answer, tick and status (the flowchart stays)">Clear answers</button>
    </div>
    <label class="dg-sym">Symptom: what's wrong<textarea class="field" id="dg-sym" data-size="dg-sym" rows="2" placeholder="e.g. Cluster backlight dead; gauges work, dimmer does nothing">${esc(c.symptom || '')}</textarea></label>
    <div class="progress"><div style="width:${sum.pct * 100}%"></div></div>
    <div class="dg-wrap">
      <div class="dg-flow">${root ? `<div class="dg-start" title="Drop a box here to make it the first step">Start</div><ul class="dg-root"><li>${tree(root, 0)}</li></ul>` : ''}</div>
      <div class="dg-side">${inspector()}
        <div class="dg-sub">Possible causes <span class="faint">${S.length}</span></div>
        ${S.map(s => `<div class="dg-s st-${esc(s.st || 'open')}${t.sel === s.n.id ? ' sel' : ''}" data-n="${esc(s.n.id)}" draggable="${ro ? 'false' : 'true'}"><span class="dg-dot"></span>
          <span class="grow" title="${esc(pathText(c, s.n))}">${esc(s.n.text) || '<span class="faint">(empty)</span>'}<small>${s.n.parent ? esc(pathText(c, s.n).split(' › ').pop()) : 'not in the chart yet: drag it onto a box (or a group\'s check)'}</small>${shopBadge(s.n)}</span>
          <select class="field" data-sst="${esc(s.n.id)}">${Object.entries(DSTATUS).map(([k, v]) => `<option value="${k}" ${(s.n.status || '') === k ? 'selected' : ''}>${k ? v : s.auto && s.st ? DSTATUS[s.st] + ' (auto)' : 'Untested'}</option>`).join('')}</select></div>`).join('') || '<div class="empty">None yet. List what it could be here, then drag each onto the check that proves it.</div>'}
        <form class="ck-add" id="dg-newc" autocomplete="off"><input class="field" name="text" placeholder="Add a possible cause, e.g. Bad dimmer switch"><button class="btn sm primary">Add</button></form>
      </div>
    </div>
    <div class="small" style="margin-top:12px">Boxes: <b>check</b> (answers lead on), <b>action</b> (something you do to get at things, then on), <b>group</b> (several checks in one place, each OK / Bad) and <b>possible cause</b>. Click a box to edit it beside the chart. As you go, click the answer you got on the line under a check, tick actions done and mark a group's checks: those lines light up and the causes on the others are ruled out.
      <b>Drag</b> a box onto another box to hang it under it, onto a line's label to put that step there in the order (what came after it closes up), or onto Start to do it first. On a phone use Move it… in the box's panel.</div></div>`;
  // keep the chart where you scrolled it (per tab); the first time, centre it on the first box
  const flow = $('.dg-flow', el);
  if (t.dgScroll) [flow.scrollLeft, flow.scrollTop] = t.dgScroll;
  else if (scroll[0] || scroll[1]) [flow.scrollLeft, flow.scrollTop] = scroll;
  else { const rb = $('.dg-root > li > .dg-n', flow); if (rb) flow.scrollLeft = rb.offsetLeft + rb.offsetWidth / 2 - flow.clientWidth / 2; }
  flow.onscroll = () => { t.dgScroll = [flow.scrollLeft, flow.scrollTop]; };
  const rr = () => renderChecklist(el, t);
  const save = () => ws.updateChecklist(c.id, {});
  const change = (fn) => (e) => { e?.stopPropagation?.(); if (ro) return; fn(e); save(); rr(); };
  $('.title', el).oninput = debounce(e => ws.updateChecklist(c.id, { title: e.target.value }), 300);
  $('#cpart', el).replaceWith(partPicker({ value: c.part || '', placeholder: '— none — type to search', onChange: (id) => ws.updateChecklist(c.id, { part: id || null }) }));
  $('#cproj', el).onchange = (e) => ws.updateChecklist(c.id, { project: e.target.value || null });
  $('#cdel', el).onclick = () => { ws.deleteChecklist(c.id); closeTab(t.id); trashed(c.id, `“${c.title}”`); };
  $('#dg-sym', el).onchange = (e) => ws.updateChecklist(c.id, { symptom: e.target.value });
  $('#clog', el).onclick = () => openHistory({ draft: { title: c.title, parts: c.part ? [c.part] : [], by: 'me', kind: 'repair', status: sum.found.length ? 'done' : 'in-progress',
    notes: [c.symptom ? 'Symptom: ' + c.symptom : '', diagText(c, n => nodeShop(n).map(x => x.name + (x.price ? ' ' + x.price : '')))].filter(Boolean).join('\n\n'), refs: { checklist: c.id }, ...(c.project ? { project: c.project } : {}) } });
  $('#dg-reset', el).onclick = () => {
    if (!confirm('Forget every answer, tick and cause status? The boxes stay.')) return;
    c.nodes.forEach(n => { n.pick = null; n.status = ''; n.done = false; (n.checks || []).forEach(g => { g.res = ''; }); });
    save(); rr();
  };
  const select = (id) => { t.sel = id; rr(); $(`.dg-flow .dg-n[data-n="${CSS.escape(id)}"]`, el)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  $$('[data-n]', el).forEach(b => b.onclick = (e) => { if (!e.target.closest('select, button, input')) select(b.dataset.n); });
  $$('[data-go]', el).forEach(b => b.onclick = () => select(b.dataset.go));
  // answers, ticks and OK / Bad (in the chart and the panel)
  $$('[data-pick]', el).forEach(b => b.onclick = change(() => {
    const [tid, kid] = b.dataset.pick.split(':'), tn = byId(c, tid);
    if (tn) tn.pick = tn.pick === kid ? null : kid;
  }));
  $$('[data-done]', el).forEach(b => b.onclick = change(() => { const n = byId(c, b.dataset.done); if (n) n.done = !n.done; }));
  $$('[data-sub] [data-res]', el).forEach(b => b.onclick = change(() => {
    const [gid, sid] = b.closest('[data-sub]').dataset.sub.split(':'), g = (byId(c, gid)?.checks || []).find(x => x.id === sid);
    if (g) g.res = g.res === b.dataset.res ? '' : b.dataset.res;
  }));
  $$('[data-sst]', el).forEach(s => s.onchange = change(() => { const n = byId(c, s.dataset.sst); if (n) n.status = s.value; }));
  $('#dg-newc', el).onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text || ro) return;
    c.nodes.push(diagNode({ type: 'cause', text }));
    save(); rr();
    $('#dg-newc input', el)?.focus();
  };
  // ---- drag and drop: boxes in the chart and suspects in the list; targets = boxes, a group's checks, line labels, Start
  let dragId = null;
  const tried = new Map();
  const canGo = (to) => {
    const k = JSON.stringify(to);
    if (!tried.has(k)) { const copy = { nodes: JSON.parse(JSON.stringify(c.nodes)), root: c.root }; tried.set(k, moveNode(copy, dragId, to)); }
    return tried.get(k);
  };
  const target = (x) => {
    const sub = x.closest?.('[data-sub]');
    if (sub) { const [g, s] = sub.dataset.sub.split(':'); return { el: sub, to: { kind: 'under', id: g, via: s } }; }
    const ln = x.closest?.('[data-line]');
    if (ln) { const [p, k] = ln.dataset.line.split(':'); return { el: ln, to: { kind: 'line', parent: p, child: k } }; }
    const st = x.closest?.('.dg-start');
    if (st) return { el: st, to: { kind: 'start' } };
    const bx = x.closest?.('.dg-flow .dg-n');
    if (bx) return { el: bx, to: { kind: 'under', id: bx.dataset.n } };
    return null;
  };
  const unmark = (keep) => $$('.drop-ok', el).forEach(x => { if (x !== keep) x.classList.remove('drop-ok'); });
  $$('[data-n][draggable=true]', el).forEach(b => {
    b.ondragstart = (e) => {
      dragId = b.dataset.n; tried.clear();
      e.dataTransfer.setData('text/x-diag', dragId);
      e.dataTransfer.effectAllowed = 'move';
      b.classList.add('dragging'); flow.classList.add('dragging-on');
    };
    b.ondragend = () => { dragId = null; b.classList.remove('dragging'); flow.classList.remove('dragging-on'); unmark(); };
  });
  flow.ondragover = (e) => {
    if (!dragId) return;
    const tg = target(e.target);
    unmark(tg?.el);
    if (!tg || !canGo(tg.to)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    tg.el.classList.add('drop-ok');
  };
  flow.ondragleave = (e) => { if (!flow.contains(e.relatedTarget)) unmark(); };
  flow.ondrop = (e) => {
    e.preventDefault();
    const tg = target(e.target), id = dragId;
    dragId = null;
    if (!id || !tg) return;
    if (moveNode(c, id, tg.to)) { t.sel = id; save(); } else toast("It can't go there");
    rr();
  };
  if (sel) {
    const ins = $('.dg-insp', el);
    const saveSoon = debounce(save, 400);
    // redraw (suspect list, paths) once you leave the panel, but not while you're typing in another field of the page
    // (redrawing would replace the field you just clicked into)
    const done = () => {
      save();
      setTimeout(() => { const a = document.activeElement; if (ins.isConnected && !ins.contains(a) && !(el.contains(a) && a.matches('input, textarea, select, [contenteditable]'))) rr(); }, 0);
    };
    const live = (k, inp) => {
      inp.oninput = () => {
        sel[k] = inp.value;
        if (k === 'text') {
          const tx = $(`.dg-flow .dg-n[data-n="${CSS.escape(sel.id)}"] .dg-t`, el); if (tx) tx.textContent = inp.value;
          const row = $(`.dg-s[data-n="${CSS.escape(sel.id)}"] .grow`, el); if (row?.firstChild?.nodeType === 3) row.firstChild.textContent = inp.value;
        }
        if (k === 'label') { const a = $(`.dg-flow .dg-a[data-line$=":${CSS.escape(sel.id)}"]`, el); if (a) a.textContent = inp.value || '?'; }
        saveSoon();
      };
      inp.onchange = done;
    };
    $$('[data-i]', ins).forEach(inp => {
      if (inp.dataset.i === 'notes') inp.onchange = () => { sel.notes = inp.value; done(); };
      else if (inp.dataset.i === 'via') inp.onchange = change(() => { sel.via = inp.value || null; if (!sel.via) sel.label = sel.label || 'All OK'; });
      else live(inp.dataset.i, inp);
    });
    $$('[data-ty]', ins).forEach(b => b.onclick = change(() => {
      const ty = b.dataset.ty;
      if (ty === sel.type || (ty === 'cause' && (kids(c, sel.id).length || sel === root))) return;
      if (sel.type === 'group') kids(c, sel.id).forEach(k => { if (k.via) { k.label = edgeLabel(c, sel, k).replace(/: bad$/, ' bad'); k.via = null; } });
      sel.type = ty;
      sel.pick = null;
      if (ty !== 'cause') sel.status = '';
      if (ty === 'group') sel.checks ||= [];
    }));
    const addKid = (label, to, text, via) => {
      const was = byId(c, to);
      const lb = via ? '' : label || newLabel(sel);
      if (was) { was.parent = sel.id; was.label = lb; was.via = via || null; return; }
      if (!DG_NEW[to]) return;
      c.nodes.push(diagNode({ type: to, text: text || DG_NEW[to], parent: sel.id, label: lb, ...(via ? { via } : {}), ...(to === 'group' ? { checks: [] } : {}) }));
    };
    $$('.dg-addans', ins).forEach(fa => fa.onsubmit = (e) => {
      e.preventDefault();
      if (ro) return;
      addKid(fa.label.value.trim(), fa.to.value, fa.text.value.trim());
      save(); rr();
      $('.dg-addans input', el)?.focus();
    });
    const act = (a, fn) => { const b = $(`[data-a=${a}]`, ins); if (b) b[b.tagName === 'SELECT' || b.type === 'checkbox' ? 'onchange' : 'onclick'] = fn; };
    act('yn', change(() => { addKid('Yes', 'test', ''); addKid('No', 'test', ''); }));
    act('adone', change(() => { sel.done = !sel.done; }));
    // parts for a possible cause: the car part, and shopping items (linked from the list or added here)
    const cp = $('#dg-cpart', ins);
    if (cp) cp.replaceWith(partPicker({ value: sel.part || '', placeholder: c.part ? `— same as the checklist (${pname(c.part)}) —` : '— none — type to search',
      onChange: (id) => { if (ro) return; sel.part = id || null; save(); } }));
    const linkShop = (id) => { const n = byId(ws.checklists.find(x => x.id === c.id) || c, sel.id); if (n && id && !(n.shop ||= []).includes(id)) n.shop.push(id); };
    act('linkshop', change((e) => linkShop(e.target.value)));
    $$('[data-unshop]', ins).forEach(b => b.onclick = change(() => { sel.shop = (sel.shop || []).filter(x => x !== b.dataset.unshop); }));
    $$('[data-shst]', ins).forEach(x => x.onchange = () => { if (ro) return; ws.updateShop(x.dataset.shst, { status: x.value }); rr(); });
    $$('[data-openshop]', ins).forEach(x => x.onclick = () => openShopping());
    const as = $('.dg-addshop', ins);
    if (as) as.onsubmit = async (e) => {
      e.preventDefault();
      const v = as.name.value.trim() || sel.text.trim(), price = as.price.value.trim();   // empty = the cause's own name
      if (!v || ro) return;
      const base = { kind: as.kind.value || 'part', part: sel.part || c.part || null, notes: [c.title, sel.text].filter(Boolean).join(': '), ...(c.project ? { project: c.project } : {}) };
      let f = { name: v, price };
      if (isLink(v)) {
        as.name.disabled = true;
        const r = await lookupLink(v);
        const ok = !(r.error || r.blocked || r.note);
        const g = ok ? linkFields(r, r.choices?.length === 1 ? r.choices[0] : null) : null;
        f = { ...(g?.kind && g.kind !== 'part' ? { kind: g.kind } : {}), name: g?.name || sel.text || 'Part', price: price || g?.price || '', url: cleanUrl(v), source: g?.source || sourceOf(v) || '',
          ...(g ? { pn: g.pn, img: g.img } : {}), ...(g?.notes ? { notes: base.notes + ' · ' + g.notes } : {}) };
        if (!ok) toast(r.note || (r.blocked ? 'That store blocks lookups: fill in the name and price on the shopping list' : 'Link: ' + r.error));
      }
      const it = ws.addShop({ ...base, ...f });
      linkShop(it.id);
      save(); rr();
      $('.dg-addshop [name=name]', el)?.focus();
    };
    act('move', (e) => {
      const v = e.target.value;
      if (!v || ro) return;
      const [k, a, b] = v.split(':');
      const to = k === 'start' ? { kind: 'start' } : k === 'line' ? { kind: 'line', parent: a, child: b } : { kind: 'under', id: a, via: b || null };
      if (moveNode(c, sel.id, to)) save(); else toast("It can't go there");
      rr();
    });
    act('delnode', () => {
      const n = kids(c, sel.id).length;
      if (n && !confirm(`Delete “${sel.text || 'this box'}” and everything under it?`)) return;
      const up = sel.parent;
      removeNode(c, sel.id);
      t.sel = up || rootOf(c)?.id;
      save(); rr();
    });
    $$('[data-cst]', ins).forEach(b => b.onclick = change(() => { sel.status = b.dataset.cst; }));
    // a group's checks
    const gOf = (id) => (sel.checks || []).find(x => x.id === id);
    $$('[data-gc]', ins).forEach(inp => {
      inp.oninput = () => {
        const g = gOf(inp.dataset.gc); if (!g) return;
        g.text = inp.value;
        const r = $(`.dg-flow [data-sub="${CSS.escape(sel.id + ':' + g.id)}"] .grow`, el); if (r) r.textContent = inp.value;
        saveSoon();
      };
      inp.onchange = done;
    });
    $$('[data-gres]', ins).forEach(b => b.onclick = change(() => { const [id, r] = b.dataset.gres.split(':'), g = gOf(id); if (g) g.res = g.res === r ? '' : r; }));
    $$('[data-gcause]', ins).forEach(b => b.onclick = change(() => { const g = gOf(b.dataset.gcause); if (g) addKid('', 'cause', g.text ? `${g.text}: bad` : '', g.id); }));
    $$('[data-gdel]', ins).forEach(b => b.onclick = change(() => dropSubCheck(c, sel, b.dataset.gdel)));
    const ag = $('.dg-addgc', ins);
    if (ag) ag.onsubmit = (e) => {
      e.preventDefault();
      const text = ag.text.value.trim();
      if (!text || ro) return;
      (sel.checks ||= []).push(subCheck(text));
      save(); rr();
      $('.dg-addgc input', el)?.focus();
    };
  }
  if (ro) $$('.dg-side input, .dg-side select, .dg-side textarea, .dg-side button, .dg-a, .dg-done, [data-res], #dg-sym, #dg-reset', el).forEach(x => { x.disabled = true; });
}
