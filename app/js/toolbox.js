// Toolbox: the tools a person owns, shared by all of their cars (data/users/<user>/toolbox.json).
// Saved like a car workspace: each save carries the revision it started from and the server merges if
// another tab saved in between. Tools marked bought (ordered / have) on the person's own cars' shopping
// lists are imported automatically, so a project that needs them later doesn't pay for them again.
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'set', 'kit', 'tool', 'tools', 'piece', 'pc']);

export class Toolbox extends EventTarget {
  constructor() {
    super();
    this.data = { tools: [], deleted: {} };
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
    delete d.rev;
    d.tools ||= [];
    d.deleted ||= {};
    this.data = d;
  }
  /** pick up changes made in another tab / device (called on window focus) */
  async refresh() {
    if (this.saveTimer) return;
    try {
      const { rev } = await fetch('/api/toolbox/rev').then(r => r.json());
      if (rev > this.rev) { this._adopt(await fetch('/api/toolbox').then(r => r.json())); this.dispatchEvent(new CustomEvent('remote')); }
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

  get tools() { return this.data.tools; }
  tool(id) { return this.data.tools.find(t => t.id === id); }
  add(fields = {}) {
    const t = { id: uid(), name: '', brand: '', pn: '', price: '', url: '', img: '', source: '', notes: '', acquired: today(), from: null, created: now(), updated: now(), ...fields };
    this.data.tools.unshift(t);
    this.changed();
    return t;
  }
  update(id, fields) {
    const t = this.tool(id);
    if (!t) return;
    Object.assign(t, fields, { updated: now() });
    this.changed();
  }
  remove(id) {
    this.data.deleted[id] = now();
    this.data.tools = this.data.tools.filter(t => t.id !== id);
    this.changed();
  }
  /** the owned tool that a name like "brake bleeder" refers to: every meaningful word of the name is in the tool's name */
  owned(name) {
    const q = words(name).filter(w => !STOP.has(w));
    if (!q.length) return null;
    return this.tools.find(t => { const tw = new Set(words(t.name + ' ' + (t.brand || ''))); return q.every(w => tw.has(w) || tw.has(w.replace(/s$/, ''))); }) || null;
  }
  /** id of the toolbox entry made from a car's shopping item (fixed, so a deleted one isn't imported again) */
  static shopId(carId, shopId) { return `shop-${carId}-${shopId}`; }
  fromShop(carId, shopId) { return this.tool(Toolbox.shopId(carId, shopId)); }
  /** add the car's bought tools (shopping items of kind "tool" that are ordered or in hand). Returns the new tools. */
  importBought(car, shopping, projects = []) {
    const added = [];
    for (const s of shopping) {
      if (s.kind !== 'tool' || s.status === 'need' || !s.name) continue;
      const id = Toolbox.shopId(car.id, s.id);
      if (this.tool(id) || this.data.deleted[id]) continue;
      const pj = s.project && projects.find(p => p.id === s.project);
      const t = { id, name: s.name, brand: '', pn: s.pn || '', price: s.price || '', url: s.url || '', img: s.img || '', source: s.source || '', notes: s.notes || '',
        acquired: (s.updated || now()).slice(0, 10), from: { car: car.id, carName: car.name, shop: s.id, project: s.project || null, projectTitle: pj?.title || '' },
        created: now(), updated: now() };
      this.data.tools.unshift(t);
      added.push(t);
    }
    if (added.length) this.changed();
    return added;
  }
}
