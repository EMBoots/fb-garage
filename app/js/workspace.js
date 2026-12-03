// Workspace: one car's notes, checklists, shopping list and service history, saved by the server
// (data/cars/<car>/workspace.json). Saves carry the revision they started from; if someone else saved
// in between, the server merges the two versions and sends the result back.
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const COLLECTIONS = ['notes', 'checklists', 'shopping', 'history', 'projects'];
// item collections that can belong to a project (their items carry `project: <projectId>`)
export const PROJECT_LINKS = ['checklists', 'shopping', 'notes', 'history'];

export class Workspace extends EventTarget {
  constructor(car, me = '') {
    super();
    this.car = car;
    this.me = me;   // signed-in account: the default buyer of things marked bought / paid
    this.base = `/api/cars/${car.id}`;
    this.data = { notes: [], checklists: [], shopping: [], history: [], projects: [], deleted: {}, version: 1 };
    this.rev = 0;
    this.readOnly = car.role === 'view';
    this.saveTimer = null;
    this.status = 'loading';
    this.pollTimer = null;
  }
  async load() {
    try {
      const r = await fetch(this.base + '/workspace');
      if (!r.ok) throw new Error((await r.json()).error);
      const d = await r.json();
      this.readOnly = d.role === 'view';
      delete d.role;
      this._adopt(d);
      if (!this.readOnly && !this.data.notes.length && !this.data.checklists.length && !this.data.shopping.length && !this.data.history.length && !this.data.seeded) this._seed();
      this._setStatus(this.readOnly ? 'readonly' : 'saved');
    } catch (e) {
      this._setStatus('offline');
    }
    return this;
  }
  _adopt(d) {
    this.rev = d.rev || 0;
    delete d.rev;
    COLLECTIONS.forEach(k => (d[k] ||= []));
    d.deleted ||= {};
    this.data = d;
  }
  /** check every few seconds whether someone else saved this car; reload if so */
  startSync(ms = 8000) {
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      if (document.hidden || ['unsaved', 'saving'].includes(this.status)) return;
      try {
        const { rev } = await fetch(this.base + '/rev').then(r => r.json());
        if (rev > this.rev) {
          const d = await fetch(this.base + '/workspace').then(r => r.json());
          if (['unsaved', 'saving'].includes(this.status)) return;
          this.readOnly = d.role === 'view';
          delete d.role;
          this._adopt(d);
          this.dispatchEvent(new CustomEvent('remote'));
        }
      } catch { /* offline for a moment */ }
    }, ms);
  }
  stopSync() { clearInterval(this.pollTimer); clearTimeout(this.saveTimer); }
  _tomb(id) { this.data.deleted ||= {}; this.data.deleted[id] = now(); }
  _seed() {
    const c = this.car;
    this.data.seeded = true;
    this.data.notes.push({
      id: uid(), title: `${c.name} – car info`, tags: ['info'], parts: [], created: now(), updated: now(), pinned: true,
      body: `# ${c.name}${c.nickname ? ' "' + c.nickname + '"' : ''}

- VIN: ${c.vin || ''}
- Mileage: ${c.mileage || ''}
- Engine: ${c.engine || ''}
- Transmission: ${c.trans || ''}

Type \`[[\` to link a part, manual page or another note. Notes linked to a part show up as post-its in the 3D view when you click that part.
`,
    });
    this.changed('notes');
  }
  /** items sent from the browser clipper (Amazon / Harbor Freight / any site) */
  async pullInbox() {
    try {
      const items = await fetch(this.base + '/inbox').then(r => r.json());
      if (!Array.isArray(items) || !items.length) return 0;
      for (const it of items) {
        const { id, ...f } = it;
        this.addShop({ ...f, kind: f.kind || 'part', part: f.part || null, qty: 1, clipped: true });
      }
      await fetch(this.base + '/inbox?ids=' + items.map(i => i.id).join(','), { method: 'DELETE' });
      return items.length;
    } catch { return 0; }
  }
  _setStatus(s) {
    this.status = s;
    this.dispatchEvent(new CustomEvent('status', { detail: s }));
  }
  changed(kind) {
    if (this.readOnly) {
      this.dispatchEvent(new CustomEvent('readonly', { detail: kind }));
      return;
    }
    this.dispatchEvent(new CustomEvent('change', { detail: kind }));
    this._setStatus('unsaved');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 600);
  }
  async save() {
    if (this.readOnly) return;
    try {
      this._setStatus('saving');
      const r = await fetch(this.base + '/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rev: this.rev, doc: this.data }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (j.merged) {
        // someone else saved in between: take the merged version (it includes our edits)
        this._adopt(j.merged);
        this.dispatchEvent(new CustomEvent('remote'));
      } else this.rev = j.rev;
      this._setStatus(this.status === 'saving' ? 'saved' : this.status);
      if (this.status === 'unsaved') { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.save(), 600); }
    } catch (e) {
      this._setStatus('error');
      this.lastError = e.message;
    }
  }

  // ---- notes
  get notes() { return this.data.notes; }
  note(id) { return this.data.notes.find(n => n.id === id); }
  addNote(fields = {}) {
    const n = { id: uid(), title: 'Untitled note', body: '', tags: [], parts: [], created: now(), updated: now(), ...fields };
    this.data.notes.unshift(n);
    this.changed('notes');
    return n;
  }
  updateNote(id, fields) {
    const n = this.note(id);
    if (!n) return;
    Object.assign(n, fields, { updated: now() });
    this.changed('notes');
  }
  deleteNote(id) {
    this._tomb(id);
    this.data.notes = this.data.notes.filter(n => n.id !== id);
    this.changed('notes');
  }
  notesForPart(partId) {
    return this.data.notes.filter(n => n.parts?.includes(partId) || (n.body || '').includes(`[[part:${partId}`));
  }

  // ---- checklists
  get checklists() { return this.data.checklists; }
  checklist(id) { return this.data.checklists.find(c => c.id === id); }
  addChecklist(fields = {}) {
    const c = { id: uid(), title: 'New checklist', part: null, items: [], created: now(), updated: now(), ...fields };
    c.items = (c.items || []).map(it => (typeof it === 'string' ? { id: uid(), text: it, done: false } : { id: uid(), done: false, ...it }));
    this.data.checklists.unshift(c);
    this.changed('checklists');
    return c;
  }
  updateChecklist(id, fields) {
    const c = this.checklist(id);
    if (!c) return;
    Object.assign(c, fields, { updated: now() });
    this.changed('checklists');
  }
  addItem(cid, text) {
    const c = this.checklist(cid);
    c.items.push({ id: uid(), text, done: false });
    this.updateChecklist(cid, {});
  }
  deleteChecklist(id) {
    this._tomb(id);
    this.data.checklists = this.data.checklists.filter(c => c.id !== id);
    this.changed('checklists');
  }

  // ---- service history (shops, previous owners, my own jobs and projects)
  get history() { return (this.data.history ||= []); }
  addHistory(fields = {}) {
    const today = new Date();
    const e = {
      id: uid(), date: new Date(today - today.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), time: '', end: '', mileage: '', title: '', by: 'me', who: '',
      status: 'done', kind: 'repair', cost: '', parts: [], notes: '', log: [], refs: {}, created: now(), updated: now(),
      buyer: fields.by === 'previous-owner' ? '' : this.me, ...fields,
    };
    this.history.unshift(e);
    this.changed('history');
    return e;
  }
  updateHistory(id, fields) {
    const e = this.history.find(x => x.id === id);
    if (!e) return;
    Object.assign(e, fields, { updated: now() });
    this.changed('history');
  }
  addHistoryLog(id, text) {
    const e = this.history.find(x => x.id === id);
    if (!e || !text.trim()) return;
    (e.log ||= []).push({ at: now(), text: text.trim() });
    this.updateHistory(id, {});
  }
  deleteHistory(id) {
    this._tomb(id);
    this.data.history = this.history.filter(x => x.id !== id);
    this.changed('history');
  }
  historyForPart(partId) { return this.history.filter(e => e.parts?.includes(partId)); }
  /** newest first by date (then time, then creation) */
  historySorted() {
    return [...this.history].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '') || b.created.localeCompare(a.created));
  }

  // ---- projects: what's being worked towards. Checklists, shopping items, notes and history entries
  // join a project by carrying `project: <id>`; progress and money are worked out from them.
  get projects() { return (this.data.projects ||= []); }
  project(id) { return this.projects.find(p => p.id === id); }
  addProject(fields = {}) {
    const p = { id: uid(), title: 'New project', goal: '', status: 'planned', priority: 'normal', target: '', budget: '', parts: [], log: [], created: now(), updated: now(), ...fields };
    this.projects.unshift(p);
    this.changed('projects');
    return p;
  }
  updateProject(id, fields) {
    const p = this.project(id);
    if (!p) return;
    Object.assign(p, fields, { updated: now() });
    this.changed('projects');
  }
  addProjectLog(id, text) {
    const p = this.project(id);
    if (!p || !String(text).trim()) return;
    (p.log ||= []).push({ at: now(), text: String(text).trim() });
    this.updateProject(id, {});
  }
  deleteProject(id) {
    this._tomb(id);
    this.data.projects = this.projects.filter(p => p.id !== id);
    for (const k of PROJECT_LINKS) for (const it of this.data[k] || []) if (it.project === id) { it.project = null; it.updated = now(); }
    this.changed('projects');
  }
  /** put an item (checklist, shopping item, note, history entry) into a project, or out of it with pid = null */
  setProject(kind, itemId, pid) {
    const it = (this.data[kind] || []).find(x => x.id === itemId);
    if (!it) return;
    it.project = pid || null;
    it.updated = now();
    this.changed(kind);
  }
  /** manual pages (articles) kept on a project: p.manuals = [{ m, p, title, added }] */
  toggleProjectManual(pid, ref) {
    const p = this.project(pid);
    if (!p) return false;
    const has = (p.manuals || []).some(x => x.m === ref.m && +x.p === +ref.p);
    const manuals = has ? p.manuals.filter(x => !(x.m === ref.m && +x.p === +ref.p)) : [...(p.manuals || []), { m: ref.m, p: +ref.p, title: ref.title || '', added: now() }];
    this.updateProject(pid, { manuals });
    return !has;
  }
  projectsWithPage(m, pg) { return this.projects.filter(p => (p.manuals || []).some(x => x.m === m && +x.p === +pg)); }
  linked(pid) { return Object.fromEntries(PROJECT_LINKS.map(k => [k, (this.data[k] || []).filter(x => x.project === pid)])); }
  /** steps done (checklist items) + parts in hand, money spent / still to spend */
  projectStats(pid) {
    const p = this.project(pid), l = this.linked(pid);
    const steps = l.checklists.flatMap(c => c.items || []);
    const stepsDone = steps.filter(i => i.done).length;
    const price = (s) => { const n = parseFloat(String(s.price).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n * (+s.qty || 1); };
    const cost = (e) => { const n = parseFloat(String(e.cost).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; };
    const have = l.shopping.filter(s => s.status === 'have').length;
    const total = steps.length + l.shopping.length, done = stepsDone + have;
    return {
      steps: steps.length, stepsDone, items: l.shopping.length, have,
      toBuy: l.shopping.filter(s => s.status === 'need').length,
      toBuyCost: l.shopping.filter(s => s.status === 'need').reduce((a, s) => a + price(s), 0),
      // history entries count too, except the wrap-up entry made when the project is finished (it repeats the parts total)
      spent: l.shopping.filter(s => s.status !== 'need').reduce((a, s) => a + price(s), 0) + l.history.filter(e => !e.refs?.projectSummary).reduce((a, e) => a + cost(e), 0),
      // the same money as [buyer, amount] pairs ('' = nobody named), for "who spent what" on shared cars
      spentBy: [...l.shopping.filter(s => s.status !== 'need').map(s => [s.buyer || '', price(s)]), ...l.history.filter(e => !e.refs?.projectSummary).map(e => [e.buyer || '', cost(e)])],
      pct: p?.status === 'done' ? 1 : total ? done / total : 0, total, done,
    };
  }

  // ---- shopping
  get shopping() { return this.data.shopping; }
  addShop(fields = {}) {
    const s = { id: uid(), name: '', kind: 'part', part: null, url: '', price: '', qty: 1, status: 'need', source: '', pn: '', notes: '', img: '', created: now(), updated: now(), ...fields };
    if (s.status !== 'need' && !s.buyer && this.me) s.buyer = this.me;
    if (s.url) s.url = cleanUrl(s.url);
    if (!s.source && s.url) s.source = sourceOf(s.url);
    if (!s.pn && s.source === 'Amazon') s.pn = asin(s.url);
    this.data.shopping.unshift(s);
    this.changed('shopping');
    return s;
  }
  updateShop(id, fields) {
    const s = this.data.shopping.find(x => x.id === id);
    if (!s) return;
    // owned together: a new buyer moves out of `owners` and the old one stays an owner (it's still theirs too)
    const was = s.buyer;
    if ('buyer' in fields && (s.owners || []).length && fields.buyer !== was && !('owners' in fields)) {
      fields = { ...fields, owners: [...new Set([...s.owners, was].filter(u => u && u !== fields.buyer))] };
    }
    Object.assign(s, fields, { updated: now() });
    // whoever marks it ordered / in hand bought it, unless someone was already named
    if (fields.status && fields.status !== 'need' && !s.buyer && !('buyer' in fields) && this.me) s.buyer = this.me;
    if ('url' in fields && fields.url) { s.url = cleanUrl(fields.url); if (!fields.source) s.source = sourceOf(s.url); }
    this.changed('shopping');
  }
  deleteShop(id) {
    this._tomb(id);
    this.data.shopping = this.data.shopping.filter(s => s.id !== id);
    this.changed('shopping');
  }
}

export function sourceOf(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    if (h.includes('rockauto')) return 'RockAuto';
    if (h.includes('partsgeek')) return 'PartsGeek';
    if (h.includes('harborfreight')) return 'Harbor Freight';
    if (h.includes('amazon')) return 'Amazon';
    if (h.includes('autozone')) return 'AutoZone';
    if (h.includes('oreilly')) return "O'Reilly";
    if (h.includes('advanceauto')) return 'Advance Auto';
    if (h.includes('napaonline')) return 'NAPA';
    if (h.includes('ebay')) return 'eBay';
    if (h.includes('summitracing')) return 'Summit';
    if (h.includes('gmpartsdirect') || h.includes('gmparts')) return 'GM Parts';
    return h;
  } catch { return ''; }
}

export const harborFreightUrl = (q) => `https://www.harborfreight.com/search?q=${encodeURIComponent(q)}`;
export const summitUrl = (q) => `https://www.summitracing.com/search?keyword=${encodeURIComponent(q)}`;
export const amazonUrl = (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`;

/** Amazon product id from a product link */
export function asin(url) {
  const m = String(url).match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/ASIN\/)([A-Z0-9]{10})/i);
  return m ? m[1].toUpperCase() : '';
}
/** strip tracking junk from shop links (Amazon links become amazon.com/dp/ASIN) */
/** the link if it's a web (http / https) link, else '' – used wherever a stored link becomes a clickable href,
 *  so a `javascript:` link (e.g. in a tool someone shares with you) can never run */
export function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\/\S+$/i.test(s) ? s : '';
}
/** tidy a pasted link: adds https:// to a bare "www.site.com/…", drops tracking parameters, shortens Amazon links,
 *  and returns '' for anything that isn't a web link */
export function cleanUrl(url) {
  let s = String(url || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.hostname.includes('amazon.')) { const a = asin(s); if (a) return `https://${u.hostname}/dp/${a}`; }
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'ref'].forEach(k => u.searchParams.delete(k));
    return u.toString();
  } catch { return ''; }
}
