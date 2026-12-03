// Manual data: tree navigation, part -> manual matching, page loading.
// labels come from data/manuals.json (filled by load)
export const MANUAL_LABEL = {};
export const MANUAL_SHORT = {};
export const MANUAL_NAME = {};  // the LEMON site's folder name, e.g. "1994 Cadillac Fleetwood V8-5.7L VIN P"

const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const MAKE_ALIAS = { volkswagen: 'vw', vw: 'volkswagen', chevrolet: 'chevy', chevy: 'chevrolet', mercedes: 'mercedes benz' };

/** Does installed manual `k` fit this car? Every word of the make (or a common alias) and of the model has to appear in the manual's
 *  label or LEMON folder name, and the manual's year (the first one in its name) has to fall in `years` ([first, last], the 3D model's
 *  generation) or, without that, within 2 years of `year`. A manual name without a year passes on make + model alone.
 *  With neither make nor model given, everything fits. */
export function manualFits(k, { year, make, model, years } = {}) {
  const mk = words(make), md = words(model);
  if (!mk.length && !md.length) return true;
  const text = ` ${words(MANUAL_NAME[k] + ' ' + MANUAL_LABEL[k]).join(' ')} `;
  const has = (ws) => ws.length && ws.every(w => text.includes(` ${w} `));
  if (mk.length && !has(mk) && !has(words(MAKE_ALIAS[mk.join(' ')]))) return false;
  if (md.length && !has(md)) return false;
  const my = +(`${MANUAL_NAME[k] || ''} ${MANUAL_LABEL[k] || ''}`.match(/\b(19[3-9]\d|20[0-4]\d)\b/) || [])[1];
  if (!my) return true;
  if (years) return my >= years[0] && my <= years[1];
  return !+year || Math.abs(my - +year) <= 2;
}

export class Manual {
  async load() {
    const [tree, reg] = await Promise.all([fetch('/data/tree.json', { cache: 'no-store' }).then(r => r.json()), fetch('/api/manuals').then(r => r.json())]);
    this.data = tree;
    for (const k of Object.keys(MANUAL_LABEL)) { delete MANUAL_LABEL[k]; delete MANUAL_SHORT[k]; delete MANUAL_NAME[k]; }
    for (const [k, v] of Object.entries(reg)) { MANUAL_LABEL[k] = v.label; MANUAL_SHORT[k] = v.short; MANUAL_NAME[k] = v.name || ''; }
    this.use(Object.keys(tree.manuals));
    return this;
  }

  /** restrict browsing / matching / search to one car's manuals */
  use(keys) {
    this.keys = (keys || []).filter(k => this.data.manuals[k]);
    this.flat = [];
    this.pageTitle = {};
    this._seen = new Set();
    for (const m of this.keys) {
      for (const root of this.data.manuals[m].roots) this._flatten(m, root, [root.t], root.t);
    }
  }
  get ms() { return this.keys.join(','); }

  subtree(m, p) {
    return this.data.sub[m]?.[String(p)] || null;
  }
  children(m, node) {
    return node.c || (node.p != null ? this.subtree(m, node.p) : null) || [];
  }

  _flatten(m, node, path, root, depth = 0) {
    if (depth > 14) return;
    const entry = { m, t: node.t, p: node.p, node, path, root, lt: node.t.toLowerCase() };
    if (depth > 0) this.flat.push(entry);
    if (node.p != null && !this.pageTitle[m + ':' + node.p]) this.pageTitle[m + ':' + node.p] = path.join(' › ');
    const kids = node.c || (node.p != null ? this.subtree(m, node.p) : null);
    // only descend into sub-tree pages once per page to avoid blowing up duplicates
    if (kids) {
      if (!node.c && node.p != null) {
        const key = m + ':' + node.p;
        if (this._seen.has(key)) return;
        this._seen.add(key);
      }
      for (const k of kids) this._flatten(m, k, [...path, k.t], root, depth + 1);
    }
  }

  /** find manual nodes relevant to a part */
  matchPart(part, limit = 80) {
    const terms = (part.terms || []).map(t => t.toLowerCase());
    const kws = (part.kw || []).map(t => t.toLowerCase());
    const out = [];
    const seen = new Set();
    for (const e of this.flat) {
      let score = 0;
      const ti = terms.indexOf(e.lt);
      if (ti >= 0) score = 100 - ti;
      else {
        for (const k of kws) {
          if (e.lt === k) { score = Math.max(score, 70); }
          else if (e.lt.startsWith(k + ' ') || e.lt.startsWith(k + ':') || e.lt.startsWith(k + 's')) score = Math.max(score, 50);
          else if (k.length > 3 && e.lt.includes(k)) score = Math.max(score, 30);
        }
      }
      if (!score) continue;
      // prefer component-level folders over deep leaves
      const kids = this.children(e.m, e.node);
      if (kids.length) score += 8;
      score -= e.path.length * 1.5;
      if (e.m === this.keys[0]) score += 4;
      // don't list the generic "General Information" / Quick Lookups unless strong
      if (/^(Quick Lookups|General Information|A L L)/.test(e.path[1] || '') && score < 60) score -= 25;
      out.push({ ...e, score });
    }
    out.sort((a, b) => b.score - a.score);
    // collapse duplicates (same manual + root + title) into one entry with "also" locations,
    // and drop matches nested inside an already-listed match
    const res = [];
    const byKey = new Map();
    for (const e of out) {
      if (res.some(o => o.m === e.m && e.path.length > o.path.length && o.path.every((x, i) => e.path[i] === x))) continue;
      const key = e.m + '|' + e.root + '|' + e.lt;
      if (byKey.has(key)) { byKey.get(key).also.push(e); continue; }
      const item = { ...e, also: [] };
      byKey.set(key, item);
      res.push(item);
      if (res.length >= limit) break;
    }
    return res;
  }

  /** title-only search over the tree */
  findNodes(q, limit = 50) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const out = [];
    for (const e of this.flat) {
      const hay = e.path.join(' ').toLowerCase();
      if (words.every(w => hay.includes(w)) && words.some(w => e.lt.includes(w))) {
        out.push(e);
        if (out.length > limit * 3) break;
      }
    }
    out.sort((a, b) => a.path.length - b.path.length);
    return out.slice(0, limit);
  }

  async page(m, p) {
    const r = await fetch(`/api/page?m=${m}&p=${p}`);
    if (!r.ok) throw new Error('page not found');
    return r.json();
  }
  async search(q, m) {
    if (!this.keys.length) return [];
    const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&ms=${m || this.ms}`);
    return r.json();
  }
  async partsInfo(q) {
    if (!this.keys.length) return [];
    const r = await fetch(`/api/partsinfo?q=${encodeURIComponent(q)}&ms=${this.ms}`);
    return r.json();
  }
}

/** pull numbered steps out of a rendered procedure page */
export function extractSteps(rootEl) {
  const text = rootEl.innerText.replace(/\t/g, ' ');
  const lines = text.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const steps = [];
  let section = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^[A-Z][A-Z &/,-]{3,}$/.test(l)) { section = l; continue; }
    let m = l.match(/^(\d{1,2})\.\s*(.+)$/);
    if (!m && /^\d{1,2}\.$/.test(l) && lines[i + 1]) { m = [l, l.slice(0, -1), lines[i + 1]]; i++; }
    if (m) steps.push((section ? section[0] + section.slice(1).toLowerCase() + ': ' : '') + m[2].trim());
  }
  return steps;
}
