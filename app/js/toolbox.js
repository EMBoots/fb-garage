// Toolbox: the tools a person owns, shared by all of their cars (data/users/<user>/toolbox.json).
// Saved like a car workspace: each save carries the revision it started from and the server merges if
// another tab saved in between. Tools marked bought (ordered / have) on a car's shopping list are imported
// into the buyer's toolbox automatically (the item's `buyer`, else the car's owner), so a project that needs
// them later doesn't pay for them again.
// Sharing: `shareAll` lists accounts that see the whole toolbox, a tool's `shares` lists accounts that see that
// tool. Tools others share with you arrive read-only in `shared` (each with `owner`, the person who has it).
// Parts (`kind: 'part'`) live here too when they're owned together: a shopping item with `owners` (people who own it with
// the buyer) and `keptAt` (whose garage it's in, or 'floats') becomes a co-owned entry in the buyer's toolbox. Parts are
// kept out of every tool list / hint (`tools`, `all`, `owned`) and listed apart (`parts`).
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const isPart = (t) => t.kind === 'part';
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'set', 'kit', 'tool', 'tools', 'piece', 'pc']);

export class Toolbox extends EventTarget {
  constructor() {
    super();
    this.data = { tools: [], deleted: {}, shareAll: [] };
    this.shared = [];      // other people's tools you can use (read-only), each with .owner
    this.sharedSig = '';
    this.groups = [];      // groups you're in: { id, name, owner, members }
    this.rev = 0;
    this.saveTimer = null;
    this.loaded = false;
  }
  async load() {
    try {
      const r = await fetch('/api/toolbox');
      if (!r.ok) throw new Error((await r.json()).error);
      this._adopt(await r.json());
      await this.loadGroups();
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
        await this.loadGroups();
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

  async loadGroups() {
    try { this.groups = await fetch('/api/groups').then(r => r.json()); } catch { /* offline */ }
  }
  /** create a group / change one ({ name?, members? } or { leave: true }) / delete one; the toolbox is reloaded after */
  async groupSave(id, body) {
    const r = await fetch(id ? `/api/groups/${id}` : '/api/groups', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    await this._reload();
    return id ? j.group : j;
  }
  async groupDelete(id) {
    const r = await fetch(`/api/groups/${id}`, { method: 'DELETE' });
    if (!r.ok) throw new Error((await r.json()).error);
    await this._reload();
  }
  async _reload() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); await this.save(); }
    this._adopt(await fetch('/api/toolbox').then(r => r.json()));
    await this.loadGroups();
    this.dispatchEvent(new CustomEvent('remote'));
  }
  group(id) { return this.groups.find(g => g.id === id); }
  /** the tools in a group's toolbox: yours shared into it (whole toolbox or that tool), and everyone else's */
  groupTools(id) {
    const key = 'group:' + id;
    const mine = (this.data.shareAll || []).includes(key) ? this.tools : this.tools.filter(t => (t.shares || []).includes(key));
    return [...mine, ...this.shared.filter(t => !isPart(t) && (t.groups || []).includes(id))];
  }
  /** your own tools (not the ones hidden because someone else turned out to have bought them), parts left out */
  get tools() { return this.data.tools.filter(t => !t.gone && !isPart(t)); }
  /** your tools, then ones you co-own with someone, then ones only shown to you */
  get all() { return [...this.tools, ...this.coOwned, ...this.seeOnly]; }
  /** tools kept in someone else's toolbox that you own together with them (`co`); you can edit them */
  get coOwned() { return this.shared.filter(t => t.co && !isPart(t)); }
  /** other people's tools you can just see */
  get seeOnly() { return this.shared.filter(t => !t.co && !isPart(t)); }
  /** parts owned together: yours (with co-owners), then ones kept in someone else's toolbox that you co-own */
  get parts() { return [...this.data.tools.filter(t => !t.gone && isPart(t)), ...this.shared.filter(t => t.co && isPart(t))]; }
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
  /** one of your tools / parts, or one shared with you */
  tool(id) { return this.data.tools.find(t => t.id === id && !t.gone) || this.shared.find(t => t.id === id); }
  _own(id) { return this.data.tools.find(t => t.id === id); }
  /** who can see this tool of yours: everyone you share the whole toolbox with + the tool's own list ("group:<id>" for a group) */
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
   *  or by nobody in particular on `me`'s own car), and the parts / supplies `me` bought and owns with someone (`owners`).
   *  A tool imported earlier whose buyer was changed to someone else (or a part nobody else owns any more)
   *  is hidden (`gone`), and comes back if that's undone. The item's `owners` / `keptAt` are copied to the entry's
   *  `coowners` / `keptAt` when they change on the list (`from.sync` = what was copied last), so a change made in the
   *  toolbox stays until the list changes again. Returns the newly added entries. */
  importBought(car, shopping, projects = [], me = car.owner) {
    const added = [];
    let touched = false;
    for (const s of shopping) {
      if (!s.name) continue;
      const owners = (s.owners || []).filter(u => u !== me);
      const wanted = s.kind === 'tool' || owners.length > 0;
      const id = Toolbox.shopId(car.id, s.id);
      const ex = this._own(id);
      const hide = () => { if (ex && !ex.gone) { ex.gone = true; ex.updated = now(); touched = true; } };
      if (!wanted || (s.buyer && s.buyer !== me)) { hide(); continue; }
      if (s.status === 'need' || (s.buyer || car.owner) !== me) continue;
      const kind = s.kind === 'tool' ? 'tool' : 'part';
      const sync = JSON.stringify([owners, s.keptAt || '']);
      if (ex) {
        if (ex.gone) { ex.gone = false; ex.updated = now(); touched = true; added.push(ex); }
        if ((ex.kind || 'tool') !== kind) { ex.kind = kind; ex.updated = now(); touched = true; }
        if ((ex.from?.sync || JSON.stringify([[], ''])) !== sync) {
          Object.assign(ex, { coowners: owners, keptAt: s.keptAt || '', updated: now() });
          ex.from = { ...(ex.from || {}), sync };
          touched = true;
        }
        continue;
      }
      if (this.data.deleted[id]) continue;
      const pj = s.project && projects.find(p => p.id === s.project);
      const t = { id, kind, name: s.name, brand: '', pn: s.pn || '', price: s.price || '', url: s.url || '', img: s.img || '', source: s.source || '', notes: s.notes || '',
        acquired: (s.updated || now()).slice(0, 10), coowners: owners, keptAt: s.keptAt || '',
        from: { car: car.id, carName: car.name, shop: s.id, project: s.project || null, projectTitle: pj?.title || '', sync },
        created: now(), updated: now() };
      this.data.tools.unshift(t);
      added.push(t);
    }
    if (added.length || touched) this.changed();
    return added;
  }
}
