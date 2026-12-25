// Workspace: one car's notes, checklists, shopping list and service history, saved by the server
// (data/cars/<car>/workspace.json). Saves carry the revision they started from; if someone else saved
// in between, the server merges the two versions and sends the result back.
import { milesOf, moneyOf } from './num.js';
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
/** local date YYYY-MM-DD */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const COLLECTIONS = ['notes', 'checklists', 'shopping', 'history', 'projects', 'schedule', 'photos', 'trash', 'fuel', 'glovebox', 'quotes', 'orders', 'wear'];
// what can go to the trash (and come back): collection → what to call it
export const TRASHABLE = { notes: 'Note', checklists: 'Checklist', shopping: 'Shopping item', history: 'History entry', projects: 'Project', schedule: 'Maintenance item', photos: 'Photo', fuel: 'Fill-up',
  glovebox: 'Glovebox entry', quotes: 'Quote check', orders: 'RockAuto order', wear: 'Wear measurement' };
export const TRASH_DAYS = 30;
// item collections that can belong to a project (their items carry `project: <projectId>`)
export const PROJECT_LINKS = ['checklists', 'shopping', 'notes', 'history'];

const num = moneyOf;
/** a shopping item's money: price × qty */
export const itemAmount = (s) => num(s?.price) * (parseFloat(s?.qty) || 1);
/**
 * a service-history job's money with the shopping items linked to it (`e.shop`, request 52 follow-up) counted once.
 * Only bought items count (not "need"). `e.shopIn` !== false: the typed cost already includes them (it's at least their total);
 * false: the cost is the rest (labour, shop fees) and they add to it.
 * → { cost, parts, total (the job in all), extra (what the shopping list doesn't already count), items, counted }
 * `shopping` = an array or a Map id → item. With `seen` (a Set of item ids, shared over several jobs / the items already counted):
 * `items` = the linked items not counted yet (added to `seen`), `counted` = extra + those = what this job adds to a running total.
 * Keep in step with wrapped.py `_job_extra`.
 */
export function jobMoney(e, shopping, seen) {
  const get = shopping instanceof Map ? (id) => shopping.get(id) : (id) => (shopping || []).find(s => s.id === id);
  const cost = num(e?.cost);
  const linked = [...new Set(e?.shop || [])].map(get).filter(s => s && s.status !== 'need');
  const parts = linked.reduce((a, s) => a + itemAmount(s), 0);
  const total = !linked.length ? cost : e.shopIn === false ? cost + parts : Math.max(cost, parts);
  const items = linked.filter(s => !seen?.has(s.id));
  items.forEach(s => seen?.add(s.id));
  return { cost, parts, total, extra: total - parts, items, counted: total - parts + items.reduce((a, s) => a + itemAmount(s), 0) };
}

/**
 * when a part from the list went on the car ('' = it hasn't): marked by hand, or linked to a finished job (request 57). Linking marks it
 * (`fitted` + `fitJob`, Workspace._fitLinked); a part linked before that, or that arrived after the job, has no `fitJob` yet and counts
 * too as long as nobody put it away. locations.py `fitted_on` does the same: keep them in step.
 */
export function fittedOn(s, history) {
  if (s.fitted || s.fitJob != null || s.status !== 'have' || s.kind === 'tool' || s.place || s.shelf || s.loc) return s.fitted || '';
  const e = (history || []).find(e => e.status === 'done' && (e.shop || []).includes(s.id));
  return e ? e.date || String(e.created || '').slice(0, 10) || today() : '';
}

/** bring `o` up to `x` without making new objects: records and their rows (by id) stay the ones an open page is holding, so what it
 *  changes after a newer copy came in still ends up in the workspace */
export function into(o, x) {
  if (!o || !x || typeof o !== 'object' || typeof x !== 'object' || Array.isArray(o) !== Array.isArray(x)) return x;
  if (Array.isArray(x)) {
    const had = new Map(o.filter(v => v?.id != null).map(v => [v.id, v]));
    const next = x.map(v => (v?.id != null && had.has(v.id) ? into(had.get(v.id), v) : v));
    o.length = 0;
    for (const v of next) o.push(v);
    return o;
  }
  for (const k of Object.keys(o)) if (!Object.hasOwn(x, k)) delete o[k];
  for (const k of Object.keys(x)) o[k] = into(o[k], x[k]);
  return o;
}

export class Workspace extends EventTarget {
  constructor(car, me = '') {
    super();
    this.car = car;
    this.me = me;   // signed-in account: the default buyer of things marked bought / paid
    this.base = `/api/cars/${car.id}`;
    this.data = { notes: [], checklists: [], shopping: [], history: [], projects: [], schedule: [], photos: [], trash: [], fuel: [], glovebox: [], quotes: [], orders: [], wear: [], deleted: {}, version: 1 };
    this.rev = 0;
    this.readOnly = car.role === 'view';
    this.saveTimer = null;
    this.status = 'loading';
    this.pollTimer = null;
  }
  // ---- offline (owner request 37): edits not yet saved are also kept in this browser (localStorage 'peeg:pending:<car>')
  // until the server has them. Opening the car again (even with no connection) picks them up; they're sent as a save
  // from the revision they started from, so the server merges them with whatever others saved in between.
  get _pendKey() { return 'peeg:pending:' + this.car.id; }
  _pending() { try { return JSON.parse(localStorage.getItem(this._pendKey) || 'null'); } catch { return null; } }
  _keepPending() {
    try { localStorage.setItem(this._pendKey, JSON.stringify({ rev: this.rev, doc: this.data, at: now(), by: this.me })); } catch { /* full: the save still runs */ }
  }
  _dropPending() { try { localStorage.removeItem(this._pendKey); } catch { /* ignore */ } }
  get hasPending() { return !!this._pending(); }
  async load() {
    const pend = this._pending();
    try {
      const r = await fetch(this.base + '/workspace');
      if (!r.ok) throw new Error((await r.json()).error);
      this.cached = r.headers.get('X-Peeg-Cache') === '1';   // the service worker's last copy: no connection
      const d = await r.json();
      this.readOnly = d.role === 'view';
      delete d.role;
      this._adopt(d);
      if (pend && pend.by === this.me && !this.readOnly) {
        // edits from a visit that couldn't save: send them (merged by the server) or keep holding them while offline
        this._adopt({ ...pend.doc, rev: pend.rev || 0 });
        this._setStatus('unsaved');
        if (!this.cached) await this.save(); else this._setStatus('offline');
      } else {
        if (pend) this._dropPending();
        if (!this.readOnly && !this.cached && !this.data.notes.length && !this.data.checklists.length && !this.data.shopping.length && !this.data.history.length && !this.data.seeded) this._seed();
        this._setStatus(this.cached ? 'offline' : this.readOnly ? 'readonly' : 'saved');
      }
    } catch (e) {
      if (pend && pend.by === this.me) this._adopt({ ...pend.doc, rev: pend.rev || 0 });
      this._setStatus('offline');
    }
    if (!this._onOnline) {
      this._onOnline = () => { if (['offline', 'error', 'unsaved'].includes(this.status) && !this.readOnly && this.hasPending) this.save(); };
      window.addEventListener('online', this._onOnline);
    }
    return this;
  }
  _adopt(d) {
    this.rev = d.rev || 0;
    delete d.rev;
    COLLECTIONS.forEach(k => (d[k] ||= []));
    d.deleted ||= {};
    this.data = into(this.data, d);
  }
  /** check every few seconds whether someone else saved this car; reload if so */
  startSync(ms = 8000) {
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      if (document.hidden || ['unsaved', 'saving'].includes(this.status)) return;
      if (this.hasPending && !this.readOnly) {   // a save that didn't get through (no connection): try again, never load over it
        if (navigator.onLine !== false) this.save();
        return;
      }
      try {
        const { rev } = await fetch(this.base + '/rev').then(r => r.json());
        if (this.status === 'offline') this._setStatus(this.readOnly ? 'readonly' : 'saved');   // back online
        if (rev > this.rev) {
          const r = await fetch(this.base + '/workspace');
          if (!r.ok) return;
          const d = await r.json();
          // edited meanwhile, or an older copy (saved here meanwhile, or the service worker's on a slow connection)
          if (['unsaved', 'saving'].includes(this.status) || !(d.rev > this.rev)) return;
          this.readOnly = d.role === 'view';
          delete d.role;
          this._adopt(d);
          this.dispatchEvent(new CustomEvent('remote'));
        }
      } catch { /* offline for a moment */ }
    }, ms);
  }
  stopSync() { clearInterval(this.pollTimer); clearTimeout(this.saveTimer); if (this._onOnline) window.removeEventListener('online', this._onOnline); this._onOnline = null; }
  _tomb(id) { this.data.deleted ||= {}; this.data.deleted[id] = now(); }
  /** keep a copy of a deleted record for TRASH_DAYS so it can be put back (extra: e.g. the items a project had) */
  _trash(kind, rec, extra = {}) {
    if (!rec) return;
    const tid = 't-' + rec.id;
    this.data.trash = [{ id: tid, kind, rec: JSON.parse(JSON.stringify(rec)), at: now(), by: this.me, updated: now(), ...extra }, ...this.trash.filter(x => x.id !== tid)];
    delete this.data.deleted[tid];
  }
  get trash() { return (this.data.trash ||= []); }
  /** put a trashed record back (with a fresh `updated`, which also lifts its tombstone on the server) */
  restore(tid) {
    const t = this.trash.find(x => x.id === tid);
    if (!t || !TRASHABLE[t.kind]) return null;
    const rec = { ...t.rec, updated: now() };
    const list = (this.data[t.kind] ||= []);
    if (!list.some(x => x.id === rec.id)) list.unshift(rec);
    if (t.kind === 'history') this._fitLinked(null, rec);
    delete this.data.deleted[rec.id];
    if (t.kind === 'projects') for (const [k, ids] of Object.entries(t.links || {})) for (const it of this.data[k] || []) if (ids.includes(it.id) && !it.project) { it.project = rec.id; it.updated = now(); }
    this.data.trash = this.trash.filter(x => x.id !== tid);
    this._tomb(tid);
    this.changed(t.kind);
    return rec;
  }
  /** delete for good; returns the entry (its files can go then) */
  forget(tid) {
    const t = this.trash.find(x => x.id === tid);
    this.data.trash = this.trash.filter(x => x.id !== tid);
    this._tomb(tid);
    this.changed('trash');
    return t;
  }
  /** entries older than TRASH_DAYS, taken out of the trash */
  purgeTrash() {
    const cut = new Date(Date.now() - TRASH_DAYS * 864e5).toISOString();
    const old = this.trash.filter(x => (x.at || '') < cut);
    if (!old.length || this.readOnly) return [];
    old.forEach(x => this._tomb(x.id));
    this.data.trash = this.trash.filter(x => !old.includes(x));
    this.changed('trash');
    return old;
  }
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
    this._keepPending();
    this._setStatus('unsaved');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 600);
  }
  /** one save at a time: two on their way at once would come back as each other's "someone else saved" */
  async save() {
    if (this.readOnly) return;
    while (this._saving) {
      await this._saving;
      if (!['unsaved', 'saving'].includes(this.status)) return;   // that one took everything along (or couldn't get through)
    }
    clearTimeout(this.saveTimer);
    this._saving = this._save().finally(() => { this._saving = null; });
    return this._saving;
  }
  async _save() {
    try {
      this._setStatus('saving');
      const sent = JSON.stringify({ rev: this.rev, doc: this.data });
      let r;
      try { r = await fetch(this.base + '/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: sent }); }
      catch { this._keepPending(); this._setStatus('offline'); return; }   // no connection: kept here, sent later
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (this.status === 'saving') this._dropPending(); else this._keepPending();   // edited again while saving: keep the newer copy
      if (j.merged && this.status !== 'saving') {
        // edited here while the save was on its way: the merged version doesn't have that yet. Keep ours (and its old revision), the next save merges again
      } else if (j.merged) {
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
    this._trash('notes', this.note(id));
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
    this._trash('checklists', this.checklist(id));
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
    this._fitLinked(null, e);
    this.changed('history');
    return e;
  }
  updateHistory(id, fields) {
    const e = this.history.find(x => x.id === id);
    if (!e) return;
    const was = { ...e };
    Object.assign(e, fields, { updated: now() });
    this._fitLinked(was, e);
    this.changed('history');
  }
  /** parts linked to a finished job are on the car: mark them fitted. Ones taken off it, or whose job isn't finished after all, go back.
   *  Several of something that's put away stay where they are (one may have been used, the rest is still on the shelf). */
  _fitLinked(was, e) {
    const on = (x) => (x?.status === 'done' ? x.shop || [] : []), a = on(was), b = on(e), id = (e || was)?.id;
    for (const s of this.data.shopping) {
      if (s.status !== 'have' || s.kind === 'tool') continue;
      const put = s.place || s.shelf || s.loc;
      let f = null;
      if (b.includes(s.id)) {
        if (s.fitJob === id ? s.fitted !== e.date : !a.includes(s.id) && !s.fitted && !(put && parseFloat(s.qty) > 1)) f = { fitted: e.date || today(), fitJob: id };
      } else if (a.includes(s.id) && s.fitJob === id) f = { fitted: '', fitJob: null };
      if (f) Object.assign(s, f, { updated: now() });
    }
  }
  addHistoryLog(id, text) {
    const e = this.history.find(x => x.id === id);
    if (!e || !text.trim()) return;
    (e.log ||= []).push({ at: now(), text: text.trim() });
    this.updateHistory(id, {});
  }
  deleteHistory(id) {
    const was = this.history.find(x => x.id === id);
    this._trash('history', was);
    this._tomb(id);
    this.data.history = this.history.filter(x => x.id !== id);
    this._fitLinked(was, null);
    this.changed('history');
  }
  historyForPart(partId) { return this.history.filter(e => e.parts?.includes(partId)); }
  /** newest first by date (then time, then creation) */
  historySorted() {
    return [...this.history].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '') || (b.created || '').localeCompare(a.created || ''));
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
    const links = {};
    for (const k of PROJECT_LINKS) links[k] = (this.data[k] || []).filter(it => it.project === id).map(it => it.id);
    this._trash('projects', this.project(id), { links });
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
    const price = itemAmount;
    const have = l.shopping.filter(s => s.status === 'have').length;
    const total = steps.length + l.shopping.length, done = stepsDone + have;
    // money as [buyer, amount] pairs ('' = nobody named), for "who spent what" on shared cars: the project's bought items, then its
    // history entries (not the wrap-up entry made when the project is finished: it repeats the parts total) with the list items
    // linked to them counted once (jobMoney)
    const seen = new Set(), byId = new Map(this.data.shopping.map(s => [s.id, s]));
    const spentBy = l.shopping.filter(s => s.status !== 'need').map(s => { seen.add(s.id); return [s.buyer || '', price(s)]; });
    for (const e of l.history.filter(e => !e.refs?.projectSummary)) {
      const m = jobMoney(e, byId, seen);
      spentBy.push([e.buyer || '', m.extra], ...m.items.map(s => [s.buyer || '', price(s)]));
    }
    return {
      steps: steps.length, stepsDone, items: l.shopping.length, have,
      toBuy: l.shopping.filter(s => s.status === 'need').length,
      toBuyCost: l.shopping.filter(s => s.status === 'need').reduce((a, s) => a + price(s), 0),
      spent: spentBy.reduce((a, [, n]) => a + n, 0),
      spentBy,
      pct: p?.status === 'done' ? 1 : total ? done / total : 0, total, done,
    };
  }

  // ---- shopping
  get shopping() { return this.data.shopping; }
  addShop(fields = {}) {
    const s = { id: uid(), name: '', kind: 'part', part: null, url: '', price: '', qty: 1, status: 'need', source: '', pn: '', notes: '', img: '', created: now(), updated: now(), ...fields };
    if (s.status !== 'need' && !s.buyer && this.me) s.buyer = this.me;
    if (s.status !== 'need' && !s.bought) s.bought = today();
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
    if ('fitted' in fields && !('fitJob' in fields)) fields = { ...fields, fitJob: '' };   // decided by hand: a linked job doesn't count any more
    // owned together: a new buyer moves out of `owners` and the old one stays an owner (it's still theirs too)
    const was = s.buyer;
    if ('buyer' in fields && (s.owners || []).length && fields.buyer !== was && !('owners' in fields)) {
      fields = { ...fields, owners: [...new Set([...s.owners, was].filter(u => u && u !== fields.buyer))] };
    }
    Object.assign(s, fields, { updated: now() });
    // whoever marks it ordered / in hand bought it, unless someone was already named
    if (fields.status && fields.status !== 'need' && !s.buyer && !('buyer' in fields) && this.me) s.buyer = this.me;
    // the day it was bought (spending report); back to "to buy" forgets it
    if (fields.status && fields.status !== 'need' && !s.bought && !('bought' in fields)) s.bought = today();
    if (fields.status === 'need' && !('bought' in fields)) s.bought = '';
    if ('url' in fields && fields.url) { s.url = cleanUrl(fields.url); if (!fields.source) s.source = sourceOf(s.url); }
    this.changed('shopping');
  }
  deleteShop(id) {
    this._trash('shopping', this.data.shopping.find(s => s.id === id));
    this._tomb(id);
    this.data.shopping = this.data.shopping.filter(s => s.id !== id);
    this.changed('shopping');
  }

  // ---- maintenance schedule: things done every N miles / months; history entries with `sched: [id]` count as done
  get schedule() { return (this.data.schedule ||= []); }
  schedItem(id) { return this.schedule.find(x => x.id === id); }
  addSched(fields = {}) {
    const x = { id: uid(), title: 'Maintenance', part: null, miles: '', months: '', notes: '', start: null, created: now(), updated: now(), ...fields };
    this.schedule.push(x);
    this.changed('schedule');
    return x;
  }
  updateSched(id, fields) {
    const x = this.schedItem(id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('schedule');
  }
  deleteSched(id) {
    this._trash('schedule', this.schedItem(id));
    this._tomb(id);
    this.data.schedule = this.schedule.filter(x => x.id !== id);
    this.changed('schedule');
  }
  /** done history entries that count for a schedule item, newest first */
  schedDone(id) { return this.historySorted().filter(e => e.status === 'done' && (e.sched || []).includes(id)); }

  // ---- fuel log (owner request 38): fill-ups with odometer, gallons and cost; MPG between full tanks (main.js ui/fuel.js)
  get fuel() { return (this.data.fuel ||= []); }
  fill(id) { return this.fuel.find(x => x.id === id); }
  /** oldest first by odometer, then date */
  fuelSorted() {
    const mi = (x) => milesOf(x.mileage) || 0;
    return [...this.fuel].sort((a, b) => mi(a) - mi(b) || (a.date || '').localeCompare(b.date || ''));
  }
  addFill(fields = {}) {
    const x = { id: uid(), date: today(), mileage: '', gallons: '', cost: '', full: true, station: '', notes: '', by: this.me, created: now(), updated: now(), ...fields };
    this.fuel.push(x);
    this.changed('fuel');
    return x;
  }
  updateFill(id, fields) {
    const x = this.fill(id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('fuel');
  }
  deleteFill(id) {
    this._trash('fuel', this.fill(id));
    this._tomb(id);
    this.data.fuel = this.fuel.filter(x => x.id !== id);
    this.changed('fuel');
  }

  // ---- wear log (owner request 55): brake pads, tire tread and rotors measured over time (ui/wear.js)
  get wear() { return (this.data.wear ||= []); }
  addWear(fields = {}) {
    const x = { id: uid(), kind: 'pads', date: today(), mileage: '', v: {}, notes: '', by: this.me, created: now(), updated: now(), ...fields };
    this.wear.push(x);
    this.changed('wear');
    return x;
  }
  updateWear(id, fields) {
    const x = this.wear.find(y => y.id === id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('wear');
  }
  deleteWear(id) {
    this._trash('wear', this.wear.find(x => x.id === id));
    this._tomb(id);
    this.data.wear = this.wear.filter(x => x.id !== id);
    this.changed('wear');
  }

  // ---- glovebox (owner request 45): radio code, key code, paint code, warranty, how-tos… (ui/glovebox.js)
  get glovebox() { return (this.data.glovebox ||= []); }
  glove(id) { return this.glovebox.find(x => x.id === id); }
  addGlove(fields = {}) {
    const x = { id: uid(), kind: 'other', title: 'Entry', value: '', notes: '', secret: false, by: this.me, created: now(), updated: now(), ...fields };
    this.glovebox.push(x);
    this.changed('glovebox');
    return x;
  }
  updateGlove(id, fields) {
    const x = this.glove(id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('glovebox');
  }
  deleteGlove(id) {
    this._trash('glovebox', this.glove(id));
    this._tomb(id);
    this.data.glovebox = this.glovebox.filter(x => x.id !== id);
    this.changed('glovebox');
  }

  // ---- dealer quote checks (owner request 45, ui/quotes.js): a quote's lines checked against the history, schedule, manual and recalls
  get quotes() { return (this.data.quotes ||= []); }
  quote(id) { return this.quotes.find(x => x.id === id); }
  addQuote(fields = {}) {
    const x = { id: uid(), title: 'Dealer quote', shop: '', date: today(), mileage: '', text: '', lines: [], by: this.me, created: now(), updated: now(), ...fields };
    this.quotes.push(x);
    this.changed('quotes');
    return x;
  }
  updateQuote(id, fields) {
    const x = this.quote(id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('quotes');
  }
  deleteQuote(id) {
    this._trash('quotes', this.quote(id));
    this._tomb(id);
    this.data.quotes = this.quotes.filter(x => x.id !== id);
    this.changed('quotes');
  }

  // ---- RockAuto orders (owner request 52, ui/orders.js): read from the confirmation email / order page; lines link to shopping items (`shop`)
  get orders() { return (this.data.orders ||= []); }
  order(id) { return this.orders.find(x => x.id === id); }
  addOrder(fields = {}) {
    const x = { id: uid(), store: 'RockAuto', title: 'RockAuto order', number: '', date: today(), status: 'ordered', items: [], shipping: '', tax: '', total: '',
      tracking: [], notes: '', text: '', by: this.me, created: now(), updated: now(), ...fields };
    this.orders.push(x);
    this.changed('orders');
    return x;
  }
  updateOrder(id, fields) {
    const x = this.order(id);
    if (!x) return;
    Object.assign(x, fields, { updated: now() });
    this.changed('orders');
  }
  deleteOrder(id) {
    this._trash('orders', this.order(id));
    this._tomb(id);
    this.data.orders = this.orders.filter(x => x.id !== id);
    this.changed('orders');
  }

  // ---- photos on parts, notes and checklist steps (the files are in the car's files folder)
  get photos() { return (this.data.photos ||= []); }
  photosFor(where) {
    return this.photos.filter(p => Object.entries(where).every(([k, v]) => p[k] === v)).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
  }
  addPhoto(fields) {
    const p = { id: uid(), file: '', thumb: null, view: null, name: '', caption: '', part: null, note: null, checklist: null, step: null, project: null, by: this.me, created: now(), updated: now(), ...fields };
    this.photos.push(p);
    this.changed('photos');
    return p;
  }
  updatePhoto(id, fields) {
    const p = this.photos.find(x => x.id === id);
    if (!p) return;
    Object.assign(p, fields, { updated: now() });
    this.changed('photos');
  }
  /** take photos out for good (no trash: their note / checklist left the trash); returns them so their files can go */
  dropPhotos(pred) {
    const gone = this.photos.filter(pred);
    if (!gone.length) return [];
    gone.forEach(x => this._tomb(x.id));
    this.data.photos = this.photos.filter(x => !gone.includes(x));
    this.changed('photos');
    return gone;
  }
  deletePhoto(id) {
    this._trash('photos', this.photos.find(x => x.id === id));
    this._tomb(id);
    this.data.photos = this.photos.filter(x => x.id !== id);
    this.changed('photos');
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
