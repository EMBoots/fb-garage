// Troubleshooting checklists: a checklist record with kind 'diag' holds a decision tree instead of steps (HANDOFF §5).
// Tests ("12 V at cluster pin B with the lights on?") have answers; each answer leads to another test or to a possible cause.
// Picking the answer you got lights that branch up; causes on branches you didn't take count as ruled out unless you set
// their status yourself. The suspect list sums up every cause, including ones not placed in the tree yet (parent null).
// Pure data helpers only: the page is drawn by renderDiag() in main.js.

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const DSTATUS = { '': 'Untested', likely: 'Likely', 'ruled-out': 'Ruled out', found: 'Found' };
export const isDiag = (c) => c?.kind === 'diag';

export const node = (f = {}) => ({ id: uid(), type: 'test', text: '', notes: '', parent: null, label: '', pick: null, status: '', ...f });

/** fields for ws.addChecklist() that make a new troubleshooting checklist */
export function newDiag(symptom = '') {
  const root = node({ text: 'First check' });
  return { kind: 'diag', items: [], nodes: [root], root: root.id, symptom };
}

export const byId = (c, id) => (c.nodes || []).find(n => n.id === id);
export const kids = (c, id) => (c.nodes || []).filter(n => n.parent === id);
export const rootOf = (c) => byId(c, c.root) || (c.nodes || []).find(n => !n.parent && n.type === 'test');
/** causes not hung under any test yet (the suspect list's "not in the flowchart yet") */
export const loose = (c) => (c.nodes || []).filter(n => !n.parent && n.id !== rootOf(c)?.id);

/** the tests above a node, root first: [{ test, label, node }] (label = the answer that leads on towards it) */
export function path(c, n) {
  const out = [], seen = new Set();
  for (let x = n; x?.parent && !seen.has(x.id); x = byId(c, x.parent)) {
    seen.add(x.id);
    const p = byId(c, x.parent);
    if (!p) break;
    out.unshift({ test: p, label: x.label, node: x });
  }
  return out;
}

/** 'off' = a test above was answered another way, 'on' = every test above was answered towards it, 'open' = not decided yet */
export function reach(c, n) {
  let st = 'on';
  for (const s of path(c, n)) {
    if (!s.test.pick) st = 'open';
    else if (s.test.pick !== s.node.id) return 'off';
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

/** for lists, post-its and progress bars */
export function summary(c) {
  const S = suspects(c), tests = (c.nodes || []).filter(n => n.type === 'test');
  const found = S.filter(s => s.st === 'found'), out = S.filter(s => s.st === 'ruled-out').length, answered = tests.filter(t => t.pick).length;
  return {
    found, out, total: S.length, tests: tests.length, answered,
    pct: found.length ? 1 : S.length ? out / S.length : 0,
    text: found.length ? 'Found: ' + found.map(s => s.n.text).join(', ') : S.length ? `${out} of ${S.length} ruled out` : `${answered}/${tests.length} checks answered`,
  };
}

/** "Fuse #12 OK? → OK › 12 V at pin B? → Yes" */
export const pathText = (c, n) => path(c, n).map(s => `${s.test.text || '?'} → ${s.label || '?'}`).join(' › ');

/** delete a node and everything under it */
export function removeNode(c, id) {
  const gone = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of c.nodes) if (n.parent && gone.has(n.parent) && !gone.has(n.id)) { gone.add(n.id); grew = true; }
  }
  c.nodes = c.nodes.filter(n => !gone.has(n.id));
  for (const n of c.nodes) if (gone.has(n.pick)) n.pick = null;
}

/** the checks answered (down the path taken) and the causes, for the service history's notes */
export function asText(c) {
  const lines = [];
  for (let t = rootOf(c), seen = new Set(); t && !seen.has(t.id); seen.add(t.id), t = byId(c, t.pick)) {
    if (t.type !== 'test') break;
    const a = byId(c, t.pick);
    if (a) lines.push(`- ${t.text} → ${a.label || '?'}${t.notes ? ` (${t.notes})` : ''}`);
  }
  const S = suspects(c), name = (s) => s.n.text + (s.n.notes ? ` (${s.n.notes})` : '');
  const found = S.filter(s => s.st === 'found'), out = S.filter(s => s.st === 'ruled-out');
  return [
    lines.length ? 'Checks:\n' + lines.join('\n') : '',
    found.length ? 'Found: ' + found.map(name).join(', ') : '',
    out.length ? 'Ruled out: ' + out.map(name).join(', ') : '',
  ].filter(Boolean).join('\n\n');
}
