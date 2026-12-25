// Toolbox: the tools a person owns, shared by all of their cars (data/users/<user>/toolbox.json).
// Saved like a car workspace: each save carries the revision it started from and the server merges if
// another tab saved in between. Tools marked bought (ordered / have) on a car's shopping list are imported
// into the buyer's toolbox automatically (the item's `buyer`, else the car's owner), so a project that needs
// them later doesn't pay for them again.
// Sharing goes by location (owner request 40, locations.py): every tool is kept in one of its owner's locations (`loc`, '' = their
// own garage) and an optional `bin`; everyone in that location sees it. Tools others let you see arrive in `shared` (each with
// `owner`, `co` = you co-own it, `at` = the location of yours it's kept in). Older per-person `shares` still count ("also shared
// with"). Spare parts stay on their car's shopping list; `spares` = the ones you can see on every car (GET /api/locations).
// Entries with `kind: 'part'` are the old "parts owned together" copies, hidden since.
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
    this.groups = [];      // groups you're in: { id, name, owner, members } (only to name old "group:<id>" shares)
    this.locs = [];        // your locations: { id, name, kind, owner, members, bins: [{ id, name }], home, own, canRemove, canDelete }
    this.spares = [];      // spare parts you can see, every car: { car, carName, id, name, place, bin, state: spare|loose|fitted, can, alsoFits… }
    this.locLimit = null;  // how many locations you may make (null = no limit, admins)
    this.locMade = 0;
    this.rev = 0;
    this.saveTimer = null;
    this.loaded = false;
    this.dirty = false;   // something here isn't on the server yet
    window.addEventListener('online', () => { if (this.dirty) this.save(); });
  }
  async load() {
    try {
      const r = await fetch('/api/toolbox');
      if (!r.ok) throw new Error((await r.json()).error);
      this._adopt(await r.json());
      await Promise.all([this.loadGroups(), this.loadLocations()]);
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
    if (this.dirty) { if (!this.saveTimer) this.save(); return; }   // never load over changes that didn't get through
    try {
      const { rev, shared } = await fetch('/api/toolbox/rev').then(r => r.json());
      if (rev > this.rev || (shared && shared !== this.sharedSig)) {
        if (!await this._fetch()) return;
        await Promise.all([this.loadGroups(), this.loadLocations()]);
        this.sharedSig = shared || '';
        this.dispatchEvent(new CustomEvent('remote'));
      }
    } catch { /* offline */ }
  }
  /** the server's copy, unless something was changed here meanwhile or it's an older one (the service worker's, on a slow connection) */
  async _fetch() {
    const r = await fetch('/api/toolbox');
    if (!r.ok) return false;
    const d = await r.json();
    if (this.dirty || (d.rev || 0) < this.rev) return false;
    this._adopt(d);
    return true;
  }
  changed() {
    this.dirty = true;
    this.edits = (this.edits || 0) + 1;
    this.dispatchEvent(new CustomEvent('change'));
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }
  /** one save at a time (like Workspace.save) */
  async save() {
    while (this._saving) { await this._saving; if (!this.dirty) return; }
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this._saving = this._save().finally(() => { this._saving = null; });
    return this._saving;
  }
  async _save() {
    const at = this.edits;
    try {
      let r;
      try { r = await fetch('/api/toolbox', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rev: this.rev, doc: this.data }) }); }
      catch { this.saveTimer ||= setTimeout(() => this.save(), 15000); throw new Error('no connection: your toolbox changes are sent when it\'s back (keep Peeg open)'); }
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (at !== this.edits) { if (!j.merged) this.rev = j.rev; return; }   // changed again meanwhile: the next save (its timer runs) sends or merges that
      this.dirty = false;
      if (j.merged) { this._adopt(j.merged); this.dispatchEvent(new CustomEvent('remote')); } else this.rev = j.rev;
    } catch (e) {
      this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
    }
  }

  async loadGroups() {
    try { this.groups = await fetch('/api/groups').then(r => r.json()); } catch { /* offline */ }
  }
  group(id) { return this.groups.find(g => g.id === id); }
  async loadLocations() {
    try {
      const j = await fetch('/api/locations').then(r => r.json());
      if (!Array.isArray(j.locations)) return;
      this.locs = j.locations; this.spares = j.parts || []; this.locLimit = j.limit; this.locMade = j.made || 0;
    } catch { /* offline */ }
  }
  loc(id) { return this.locs.find(l => l.id === id); }
  /** your own garage (every account has one) */
  get home() { return this.locs.find(l => l.own) || this.locs[0] || null; }
  /** where one of your tools is: your own garage when it has no location, '' when it's kept somewhere you aren't in (e.g. a friend's garage) */
  locOf(t) { return !t.loc ? this.home?.id || '' : this.loc(t.loc) ? t.loc : ''; }
  get canMakeLoc() { return this.locLimit == null || this.locMade < this.locLimit; }
  async _call(url, method, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'failed');
    return j;
  }
  /** make a location ({ name, kind, members, owned }) / change one ({ name?, kind?, bins?, members?, owner? } or { leave: true }) */
  async locSave(id, body) {
    const j = await this._call(id ? `/api/locations/${id}` : '/api/locations', id ? 'PUT' : 'POST', body);
    await this._reload();
    return id ? j.location : j;
  }
  async locDelete(id) { await this._call(`/api/locations/${id}`, 'DELETE'); await this._reload(); }
  /** move a tool: yours through your own file, someone else's (co-owner: anywhere you're in; member: another bin) on the server */
  async placeTool(x, fields) {
    if (!x.owner) { this.update(x.id, fields); return; }
    try { await this._call(`/api/locations/tool/${encodeURIComponent(x.owner)}/${encodeURIComponent(x.id)}`, 'PUT', fields); await this._reload(); }
    catch (e) { this.dispatchEvent(new CustomEvent('error', { detail: e.message })); }
  }
  /** move a spare part of a car that isn't open (or that you can only re-bin): { place?, bin?, fitted?, fits? } */
  async patchSpare(p, fields) {
    try { await this._call(`/api/locations/parts/${encodeURIComponent(p.car)}/${encodeURIComponent(p.id)}`, 'PUT', fields); await this.loadLocations(); this.dispatchEvent(new CustomEvent('remote')); }
    catch (e) { this.dispatchEvent(new CustomEvent('error', { detail: e.message })); }
  }
  async _reload() {
    if (this.dirty) await this.save();
    await this._fetch();
    await Promise.all([this.loadGroups(), this.loadLocations()]);
    this.dispatchEvent(new CustomEvent('remote'));
  }
  /** your own tools (not the ones hidden because someone else turned out to have bought them), parts left out */
  get tools() { return this.data.tools.filter(t => !t.gone && !isPart(t)); }
  /** your tools, then ones you co-own with someone, then ones only shown to you */
  get all() { return [...this.tools, ...this.coOwned, ...this.seeOnly]; }
  /** tools kept in someone else's toolbox that you own together with them (`co`); you can edit them */
  get coOwned() { return this.shared.filter(t => t.co && !isPart(t)); }
  /** other people's tools you can just see */
  get seeOnly() { return this.shared.filter(t => !t.co && !isPart(t)); }
  /** who co-owns this tool of yours */
  coOwners(t) { return t.coowners || []; }
  /** edit a tool you co-own (fields: name, brand, pn, price, url, img, notes, acquired), or stop co-owning it (leave); moving it: placeTool */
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
  /** who else can see this tool of yours apart from the people in its location ("also shared with"; "group:<id>" for a group) */
  sharedWith(t) { return [...new Set([...(this.data.shareAll || []), ...(t.shares || [])])]; }
  add(fields = {}) {
    const t = { id: uid(), name: '', brand: '', pn: '', price: '', url: '', img: '', source: '', notes: '', acquired: today(), loc: '', bin: '', from: null, created: now(), updated: now(), ...fields };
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
   *  or by nobody in particular on `me`'s own car). A tool imported earlier whose buyer was changed to someone else is hidden
   *  (`gone`), and comes back if that's undone; old "parts owned together" entries are hidden. The item's `owners` / `place`
   *  are copied to the entry's `coowners` / `loc` when they change on the list (`from.sync` = what was copied last), so a
   *  move made in the toolbox stays until the list changes again. Keep in step with store.import_bought. Returns the new entries. */
  importBought(car, shopping, projects = [], me = car.owner) {
    const added = [];
    let touched = false;
    for (const s of shopping) {
      if (!s.name) continue;
      const owners = (s.owners || []).filter(u => u !== me);
      const wanted = s.kind === 'tool';
      const id = Toolbox.shopId(car.id, s.id);
      const ex = this._own(id);
      const hide = () => { if (ex && !ex.gone) { ex.gone = true; ex.updated = now(); touched = true; } };
      if (!wanted || (s.buyer && s.buyer !== me)) { hide(); continue; }
      if (s.status === 'need' || (s.buyer || car.owner) !== me) continue;
      const kind = 'tool';
      const sync = JSON.stringify([owners, s.place || '']);
      if (ex) {
        if (ex.gone) { ex.gone = false; ex.updated = now(); touched = true; added.push(ex); }
        if ((ex.kind || 'tool') !== kind) { ex.kind = kind; ex.updated = now(); touched = true; }
        if ((ex.from?.sync || JSON.stringify([[], ''])) !== sync) {
          Object.assign(ex, { coowners: owners, updated: now() }, s.place ? { loc: s.place, bin: '' } : {});
          ex.from = { ...(ex.from || {}), sync };
          touched = true;
        }
        continue;
      }
      if (this.data.deleted[id]) continue;
      const pj = s.project && projects.find(p => p.id === s.project);
      const t = { id, kind, name: s.name, brand: '', pn: s.pn || '', price: s.price || '', url: s.url || '', img: s.img || '', source: s.source || '', notes: s.notes || '',
        acquired: (s.updated || now()).slice(0, 10), coowners: owners, loc: s.place || '', bin: '',
        from: { car: car.id, carName: car.name, shop: s.id, project: s.project || null, projectTitle: pj?.title || '', sync },
        created: now(), updated: now() };
      this.data.tools.unshift(t);
      added.push(t);
    }
    if (added.length || touched) this.changed();
    return added;
  }
}
