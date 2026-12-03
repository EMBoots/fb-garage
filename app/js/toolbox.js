// Toolbox: the tools a person owns, shared by all of their cars (data/users/<user>/toolbox.json).
// Saved like a car workspace: each save carries the revision it started from and the server merges if
// another tab saved in between. Tools marked bought (ordered / have) on a car's shopping list are imported
// into the buyer's toolbox automatically (the item's `buyer`, else the car's owner), so a project that needs
// them later doesn't pay for them again.
// Sharing: `shareAll` lists accounts that see the whole toolbox, a tool's `shares` lists accounts that see that
// tool. Tools others share with you arrive read-only in `shared` (each with `owner`, the person who has it).
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'set', 'kit', 'tool', 'tools', 'piece', 'pc']);

export class Toolbox extends EventTarget {
  constructor() {
    super();
    this.data = { tools: [], deleted: {}, shareAll: [] };
    this.shared = [];      // other people's tools you can use (read-only), each with .owner
    this.sharedSig = '';
    this.rev = 0;
    this.saveTimer = null;
    this.loaded = false;
  }
  async load() {
    try {
      const r = await fetch('/api/toolbox');
      if (!r.ok) throw new Error((await r.json()).error);
      this._adopt(await r.json());
      this.loaded = true;
    } catch { /* offline: stays empty until the next refresh */ }
    return this;
  }
  _adopt(d) {
    this.rev = d.rev || 0;
    if (d.shared) this.shared = d.shared;
    delete d.rev;
    delete d.shared;
    d.tools ||= [];
    d.deleted ||= {};
    d.shareAll ||= [];
    this.data = d;
  }
  /** pick up changes made in another tab / device (called on window focus) */
  async refresh() {
    if (this.saveTimer) return;
    try {
      const { rev, shared } = await fetch('/api/toolbox/rev').then(r => r.json());
      if (rev > this.rev || (shared && shared !== this.sharedSig)) {
        this._adopt(await fetch('/api/toolbox').then(r => r.json()));
        this.sharedSig = shared || '';
        this.dispatchEvent(new CustomEvent('remote'));
      }
    } catch { /* offline */ }
  }
  changed() {
    this.dispatchEvent(new CustomEvent('change'));
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }
  async save() {
    this.saveTimer = null;
    try {
      const r = await fetch('/api/toolbox', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rev: this.rev, doc: this.data }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (j.merged) { this._adopt(j.merged); this.dispatchEvent(new CustomEvent('remote')); } else this.rev = j.rev;
    } catch (e) {
      this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
    }
  }

  /** your own tools (not the ones hidden because someone else turned out to have bought them) */
  get tools() { return this.data.tools.filter(t => !t.gone); }
  /** your tools, then ones you co-own with someone, then ones only shown to you */
  get all() { return [...this.tools, ...this.coOwned, ...this.shared.filter(t => !t.co)]; }
  /** tools kept in someone else's toolbox that you own together with them (`co`); you can edit them */
  get coOwned() { return this.shared.filter(t => t.co); }
  /** who co-owns this tool of yours */
  coOwners(t) { return t.coowners || []; }
  /** edit a tool you co-own (fields: name, brand, pn, price, url, img, notes, acquired), or stop co-owning it (leave) */
  async coUpdate(owner, id, fields, leave = false) {
    try {
      const r = await fetch(`/api/toolbox/co/${encodeURIComponent(owner)}/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(leave ? { leave: true } : { fields }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const i = this.shared.findIndex(t => t.owner === owner && t.id === id);
      if (i >= 0) { if (leave) this.shared.splice(i, 1); else this.shared[i] = j; }
      this.dispatchEvent(new CustomEvent('remote'));
    } catch (e) {
      this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
    }
  }
  /** one of your tools, or one shared with you */
  tool(id) { return this.tools.find(t => t.id === id) || this.shared.find(t => t.id === id); }
  _own(id) { return this.data.tools.find(t => t.id === id); }
  /** who can see this tool of yours: everyone you share the whole toolbox with + the tool's own list */
  sharedWith(t) { return [...new Set([...(this.data.shareAll || []), ...(t.shares || [])])]; }
  setShareAll(users) { this.data.shareAll = users; this.changed(); }
  add(fields = {}) {
    const t = { id: uid(), name: '', brand: '', pn: '', price: '', url: '', img: '', source: '', notes: '', acquired: today(), from: null, created: now(), updated: now(), ...fields };
    this.data.tools.unshift(t);
    this.changed();
    return t;
  }
  update(id, fields) {
    const t = this._own(id);
    if (!t) return;
    Object.assign(t, fields, { updated: now() });
    this.changed();
  }
  remove(id) {
    if (!this._own(id)) return;
    this.data.deleted[id] = now();
    this.data.tools = this.data.tools.filter(t => t.id !== id);
    this.changed();
  }
  /** the tool (yours first, then shared with you) that a name like "brake bleeder" refers to: every meaningful word of the name is in the tool's name */
  owned(name) {
    const q = words(name).filter(w => !STOP.has(w));
    if (!q.length) return null;
    return this.all.find(t => { const tw = new Set(words(t.name + ' ' + (t.brand || ''))); return q.every(w => tw.has(w) || tw.has(w.replace(/s$/, ''))); }) || null;
  }
  /** id of the toolbox entry made from a car's shopping item (fixed, so a deleted one isn't imported again) */
  static shopId(carId, shopId) { return `shop-${carId}-${shopId}`; }
  fromShop(carId, shopId) { const t = this._own(Toolbox.shopId(carId, shopId)); return t && !t.gone ? t : null; }
  /** add the car's tools that `me` bought (shopping items of kind "tool" that are ordered or in hand, bought by `me`,
   *  or by nobody in particular on `me`'s own car). A tool imported earlier whose buyer was changed to someone else
   *  is hidden (`gone`), and comes back if the buyer is changed back. Returns the newly added tools. */
  importBought(car, shopping, projects = [], me = car.owner) {
    const added = [];
    let touched = false;
    for (const s of shopping) {
      if (s.kind !== 'tool' || !s.name) continue;
      const id = Toolbox.shopId(car.id, s.id);
      const ex = this._own(id);
      if (s.buyer && s.buyer !== me) {
        if (ex && !ex.gone) { ex.gone = true; ex.updated = now(); touched = true; }
        continue;
      }
      if (s.status === 'need' || (s.buyer || car.owner) !== me) continue;
      if (ex) {
        if (ex.gone) { ex.gone = false; ex.updated = now(); touched = true; added.push(ex); }
        continue;
      }
      if (this.data.deleted[id]) continue;
      const pj = s.project && projects.find(p => p.id === s.project);
      const t = { id, name: s.name, brand: '', pn: s.pn || '', price: s.price || '', url: s.url || '', img: s.img || '', source: s.source || '', notes: s.notes || '',
        acquired: (s.updated || now()).slice(0, 10), from: { car: car.id, carName: car.name, shop: s.id, project: s.project || null, projectTitle: pj?.title || '' },
        created: now(), updated: now() };
      this.data.tools.unshift(t);
      added.push(t);
    }
    if (added.length || touched) this.changed();
    return added;
  }
}
