// Troubleshooting checklists: a checklist record with kind 'diag' holds a flowchart instead of steps (HANDOFF §5).
// Boxes ("nodes") come in four kinds:
//   test   – a check with answers ("Fuse #12 OK?" → Blown / OK); you pick the answer you got (`pick`)
//   action – something you do to get at things ("Take the cluster out of the dash"); ticked `done`, then the line goes on
//   group  – several checks done in the same place ("Fuse & relay panel": fuse #12, lamp relay); each is OK / Bad (`checks`).
//            A child with `via: <checkId>` is what that check being bad points to; a child without `via` is the way on
//            when all of them are OK
//   cause  – something it could be; its status is set by hand or follows from the answers
// A line into a box is 'on' (the answers lead down it), 'off' (they lead elsewhere) or 'open' (not decided yet). Causes down an
// 'off' line count as ruled out. A cause with `parent: null` (not the root) is a suspect not placed in the chart yet.
// Pure data helpers only: the page is drawn by renderDiag() in main.js.

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const DSTATUS = { '': 'Untested', likely: 'Likely', 'ruled-out': 'Ruled out', found: 'Found' };
export const KINDS = { test: 'Check', action: 'Action', group: 'Group of checks', cause: 'Possible cause' };
export const isDiag = (c) => c?.kind === 'diag';

export const node = (f = {}) => ({ id: uid(), type: 'test', text: '', notes: '', parent: null, label: '', pick: null, status: '', ...f });
export const subCheck = (text = '') => ({ id: uid(), text, res: '' });

/** fields for ws.addChecklist() that make a new troubleshooting checklist */
export function newDiag(symptom = '') {
  const root = node({ text: 'First check' });
  return { kind: 'diag', items: [], nodes: [root], root: root.id, symptom };
}

export const byId = (c, id) => (id ? (c.nodes || []).find(n => n.id === id) : undefined);
export const kids = (c, id) => (c.nodes || []).filter(n => n.parent === id);
export const rootOf = (c) => byId(c, c.root) || (c.nodes || []).find(n => !n.parent && n.type !== 'cause');
/** causes not hung anywhere in the chart yet (the suspect list's "not in the flowchart yet") */
export const loose = (c) => (c.nodes || []).filter(n => !n.parent && n.id !== rootOf(c)?.id);
/** a box's way on: its children that aren't causes and don't hang off one of a group's checks */
export const wayOn = (c, n) => kids(c, n.id).filter(k => k.type !== 'cause' && !k.via);
/** the label on the line from p into k */
export function edgeLabel(c, p, k) {
  if (p.type === 'group') {
    if (k.via) { const s = (p.checks || []).find(x => x.id === k.via); return `${s?.text || '?'}: bad`; }
    return k.label || 'All OK';
  }
  return k.label || (p.type === 'action' ? 'Then' : '?');
}
/** the default label for a new line out of p */
export const newLabel = (p) => (p.type === 'action' ? 'Then' : p.type === 'group' ? 'All OK' : 'Answer');

/** is the line from p into k on, off or open */
export function edge(c, p, k) {
  if (p.type === 'test') return !p.pick ? 'open' : p.pick === k.id ? 'on' : 'off';
  if (p.type === 'action') return p.done ? 'on' : 'open';
  if (p.type === 'group') {
    const cs = p.checks || [];
    if (k.via) { const s = cs.find(x => x.id === k.via); return s?.res === 'bad' ? 'on' : s?.res === 'ok' ? 'off' : 'open'; }
    if (cs.some(x => x.res === 'bad')) return 'off';
    return cs.length && cs.every(x => x.res === 'ok') ? 'on' : 'open';
  }
  return 'open';
}

/** the boxes above a node, root first: [{ test: parent box, label, node }] */
export function path(c, n) {
  const out = [], seen = new Set();
  for (let x = n; x?.parent && !seen.has(x.id); x = byId(c, x.parent)) {
    seen.add(x.id);
    const p = byId(c, x.parent);
    if (!p) break;
    out.unshift({ test: p, label: edgeLabel(c, p, x), node: x });
  }
  return out;
}

/** 'off' = a line above leads elsewhere, 'on' = every line above leads to it, 'open' = not decided yet.
 *  An action not ticked done doesn't hold things up: if checks under it have answers, it was done. */
export function reach(c, n) {
  let st = 'on';
  for (const s of path(c, n)) {
    const e = s.test.type === 'action' ? 'on' : edge(c, s.test, s.node);
    if (e === 'off') return 'off';
    if (e === 'open') st = 'open';
  }
  return n.parent ? st : n.id === rootOf(c)?.id ? 'on' : 'open';
}

/** a cause's status: the one you set, else ruled out when the answers lead away from it, likely when they all lead to it */
export function causeStatus(c, n) {
  if (n.status) return n.status;
  const r = reach(c, n);
  return r === 'off' ? 'ruled-out' : r === 'on' && n.parent ? 'likely' : '';
}

export const suspects = (c) => (c.nodes || []).filter(n => n.type === 'cause').map(n => ({ n, st: causeStatus(c, n), auto: !n.status }));

/** steps = checks (a group's count one each) + actions; done = answered / ticked */
function steps(c) {
  let all = 0, done = 0;
  for (const n of c.nodes || []) {
    if (n.type === 'test') { all++; if (n.pick) done++; }
    else if (n.type === 'action') { all++; if (n.done) done++; }
    else if (n.type === 'group') for (const s of n.checks || []) { all++; if (s.res) done++; }
  }
  return [done, all];
}

/** for lists, post-its and progress bars */
export function summary(c) {
  const S = suspects(c), [answered, tests] = steps(c);
  const found = S.filter(s => s.st === 'found'), out = S.filter(s => s.st === 'ruled-out').length;
  return {
    found, out, total: S.length, tests, answered,
    pct: found.length ? 1 : S.length ? out / S.length : 0,
    text: found.length ? 'Found: ' + found.map(s => s.n.text).join(', ') : S.length ? `${out} of ${S.length} ruled out` : `${answered}/${tests} checks done`,
  };
}

/** "Fuse #12 OK? → OK › 12 V at pin B? → Yes" */
export const pathText = (c, n) => path(c, n).map(s => `${s.test.text || '?'} → ${s.label}`).join(' › ');

/** delete a node and everything under it */
export function removeNode(c, id) {
  const gone = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of c.nodes) if (n.parent && gone.has(n.parent) && !gone.has(n.id)) { gone.add(n.id); grew = true; }
  }
  c.nodes = c.nodes.filter(n => !gone.has(n.id));
  for (const n of c.nodes) if (gone.has(n.pick)) n.pick = null;
  if (gone.has(c.root)) c.root = rootOf(c)?.id || null;
}

/** a group lost one of its checks: what hung off it becomes part of the way on */
export function dropSubCheck(c, g, sid) {
  g.checks = (g.checks || []).filter(s => s.id !== sid);
  for (const k of kids(c, g.id)) if (k.via === sid) { k.via = null; k.label = k.label || 'All OK'; }
}

// ---- moving boxes (drag and drop in the chart, or the Move menu)
const isUnder = (c, id, anc) => { for (let x = byId(c, id), i = 0; x && i < 9999; x = byId(c, x.parent), i++) if (x.id === anc) return true; return false; };
function detach(c, d) {
  const p = byId(c, d.parent);
  if (p?.pick === d.id) p.pick = null;
  d.parent = null;
}
/** take a box out of its line on its own: its one way on takes its place (its causes stay with it). False when it has
 *  more than one way on (then it moves with everything under it). */
function liftOut(c, d) {
  const on = wayOn(c, d);
  if (on.length > 1) return false;
  const p = byId(c, d.parent);
  if (on.length) {
    const k = on[0];
    k.parent = d.parent; k.label = d.label; k.via = d.via || null;
    if (p?.pick === d.id) p.pick = k.id;
    if (c.root === d.id) c.root = k.id;
  } else if (c.root === d.id) return false;   // the only box: nothing could take its place
  else if (p?.pick === d.id) p.pick = null;
  d.parent = null; d.via = null;
  return true;
}
/** every box reaches the root (or is a loose cause), no loops, causes have no children */
function sane(c) {
  const root = byId(c, c.root);
  if (!root || root.parent || root.type === 'cause') return false;
  for (const n of c.nodes) {
    if (n.parent && !byId(c, n.parent)) return false;
    if (n.parent && byId(c, n.parent).type === 'cause') return false;
    let x = n, i = 0;
    while (x.parent && i++ < c.nodes.length) x = byId(c, x.parent);
    if (x.parent) return false;                                     // a loop
    if (x.id !== root.id && (x !== n || n.type !== 'cause')) return false; // cut off from the chart (only loose causes may be)
  }
  return true;
}
/**
 * Move box `id`. `to`:
 *   { kind: 'under', id, via? } – hang it (and everything under it) under that box (a group's check with `via`)
 *   { kind: 'line', parent, child } – put it into the line parent → child: it goes there on its own (its way on closes up behind
 *                                     it); with several ways on it brings them along
 *   { kind: 'start' } – make it the first box
 * Returns false (and changes nothing) when the move makes no sense (into its own branch, under a cause…).
 */
export function moveNode(c, id, to) {
  const keep = JSON.stringify({ nodes: c.nodes, root: c.root });
  const undo = () => { const k = JSON.parse(keep); c.nodes = k.nodes; c.root = k.root; return false; };
  const d = byId(c, id);
  if (!d) return false;
  if (to.kind === 'under') {
    const t = byId(c, to.id);
    if (!t || t.id === d.id || t.type === 'cause') return false;
    if (d.parent === t.id && (d.via || null) === (to.via || null)) return false;
    if (c.root === d.id && !liftOut(c, d)) return undo();
    if (isUnder(c, t.id, d.id)) return undo();
    detach(c, d);
    d.parent = t.id; d.via = t.type === 'group' ? to.via || null : null;
    d.label = d.via ? '' : newLabel(t);
  } else if (to.kind === 'line' || to.kind === 'start') {
    const y = to.kind === 'start' ? rootOf(c) : byId(c, to.child);
    const x = to.kind === 'start' ? null : byId(c, to.parent);
    if (!y || y.id === d.id || x?.id === d.id || (to.kind === 'line' && (!x || y.parent !== x.id))) return false;
    if (d.type === 'cause') return false;   // a cause ends a line; drop it on a box instead
    if (!liftOut(c, d)) { detach(c, d); d.via = null; }
    if ((x && isUnder(c, x.id, d.id)) || isUnder(c, y.id, d.id)) return undo();
    d.parent = x ? x.id : null; d.label = y.label; d.via = y.via || null;
    if (x?.pick === y.id) x.pick = d.id;
    y.parent = d.id; y.via = null; y.label = newLabel(d);
    if (!x) c.root = d.id;
  } else return false;
  return sane(c) ? true : undo();
}

/** what was done, the checks answered (down the path taken) and the causes, for the service history's notes;
 *  parts(n) = names of the parts linked to a box (shopping items): after a done action and after the found causes */
export function asText(c, parts = () => []) {
  const lines = [], seen = new Set();
  for (let n = rootOf(c); n && !seen.has(n.id); ) {
    seen.add(n.id);
    if (n.type === 'test') {
      const a = byId(c, n.pick);
      if (!a) break;
      lines.push(`- ${n.text} → ${edgeLabel(c, n, a)}${n.notes ? ` (${n.notes})` : ''}`);
      n = a;
    } else if (n.type === 'action') {
      if (n.done) { const p = parts(n); lines.push(`- Did: ${n.text}${p.length ? ` (used: ${p.join(', ')})` : ''}`); }   // not ticked: carry on (answers below show it was done anyway)
      n = wayOn(c, n)[0];
    } else if (n.type === 'group') {
      const cs = (n.checks || []).filter(s => s.res);
      if (!cs.length) break;
      lines.push(`- ${n.text}: ${cs.map(s => `${s.text} ${s.res === 'ok' ? 'OK' : 'bad'}`).join(', ')}`);
      n = kids(c, n.id).find(k => k.type !== 'cause' && edge(c, n, k) === 'on');
    } else break;
  }
  const S = suspects(c), name = (s) => s.n.text + (s.n.notes ? ` (${s.n.notes})` : '');
  const found = S.filter(s => s.st === 'found'), out = S.filter(s => s.st === 'ruled-out');
  const fix = found.flatMap(s => parts(s.n));
  return [
    lines.length ? 'Checks:\n' + lines.join('\n') : '',
    found.length ? 'Found: ' + found.map(name).join(', ') + (fix.length ? '\nParts: ' + fix.join(', ') : '') : '',
    out.length ? 'Ruled out: ' + out.map(name).join(', ') : '',
  ].filter(Boolean).join('\n\n');
}
