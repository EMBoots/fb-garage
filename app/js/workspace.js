// Workspace: one car's notes, checklists, shopping list and service history, saved by the server
// (data/cars/<car>/workspace.json). Saves carry the revision they started from; if someone else saved
// in between, the server merges the two versions and sends the result back.
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const COLLECTIONS = ['notes', 'checklists', 'shopping', 'history'];

export class Workspace extends EventTarget {
  constructor(car) {
    super();
    this.car = car;
    this.base = `/api/cars/${car.id}`;
    this.data = { notes: [], checklists: [], shopping: [], history: [], deleted: {}, version: 1 };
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
      id: uid(), date: today.toISOString().slice(0, 10), time: '', end: '', mileage: '', title: '', by: 'me', who: '',
      status: 'done', kind: 'repair', cost: '', parts: [], notes: '', log: [], refs: {}, created: now(), updated: now(), ...fields,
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

  // ---- shopping
  get shopping() { return this.data.shopping; }
  addShop(fields = {}) {
    const s = { id: uid(), name: '', kind: 'part', part: null, url: '', price: '', qty: 1, status: 'need', source: '', pn: '', notes: '', img: '', created: now(), updated: now(), ...fields };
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
    Object.assign(s, fields, { updated: now() });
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
export function cleanUrl(url) {
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes('amazon.')) { const a = asin(url); if (a) return `https://${u.hostname}/dp/${a}`; }
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'ref'].forEach(k => u.searchParams.delete(k));
    return u.toString();
  } catch { return url.trim(); }
}
