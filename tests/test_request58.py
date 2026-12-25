"""Request 58: photos on a project, and what's typed while a save is on its way (the browser's workspace.js and toolbox.js, run in Node)."""
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest
import zipfile

import _env
import carshare
import store
from test_request54 import JPEG


class ProjectPhotos(unittest.TestCase):
    def test_hand_over(self):
        """a project's photos go along with the projects, and stay when the projects do"""
        _env.fresh_data()
        store.create_user("seller", "password 1")
        cid = store.create_car("seller", {"name": "Fleetwood"})["id"]
        f = store.save_file("seller", cid, "before.jpg", io.BytesIO(JPEG), len(JPEG))["id"]
        store.put_workspace("seller", cid, {"projects": [{"id": "p1", "title": "Front brakes"}],
                                            "photos": [{"id": "ph1", "file": f, "project": "p1", "caption": "Old pads"}]}, 0)
        for kinds, n in ((["projects", "photos"], 1), (["history", "photos"], 0)):
            out, _, _ = carshare.export_zip("seller", cid, kinds=kinds)
            z = zipfile.ZipFile(io.BytesIO(out.read()))
            photos = json.loads(z.read("peeg-car.json"))["workspace"]["photos"]
            self.assertEqual(len(photos), n, kinds)
            self.assertEqual(f"files/{f}.jpg" in z.namelist(), bool(n))
        self.assertEqual(carshare.export_zip("seller", cid, kinds=["projects", "photos"])[0].read()[:2], b"PK")


# a tiny server: fetch() answers like store.put_workspace / the toolbox do, one step at a time, so a test can type in between
JS = r"""
globalThis.window = { addEventListener() {}, removeEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const copy = (x) => JSON.parse(JSON.stringify(x));
const srv = { rev: 1, doc: null, down: false, puts: 0, now: 0, most: 0, hold: null };
const LIST = { ws: 'notes', tb: 'tools' };
let kind = 'ws';
const merge = (a, b) => { const k = LIST[kind], m = new Map(a[k].map(x => [x.id, x])); for (const x of b[k]) if (!m.has(x.id) || (x.updated || '') >= (m.get(x.id).updated || '')) m.set(x.id, x); return { ...a, ...b, [k]: [...m.values()] }; };
globalThis.fetch = async (url, o) => {
  if (o?.method !== 'PUT') return { ok: true, headers: { get: () => null }, json: async () => (String(url).endsWith('/rev') ? { rev: srv.rev } : { ...copy(srv.doc), rev: srv.rev, role: 'owner' }) };
  srv.puts++; srv.now++; srv.most = Math.max(srv.most, srv.now);
  const b = JSON.parse(o.body);
  try {
    if (srv.hold) await srv.hold;
    if (srv.down) throw new TypeError('no connection');
    const same = b.rev === srv.rev;
    srv.doc = same ? b.doc : merge(srv.doc, b.doc);
    srv.rev++;
    return { ok: true, json: async () => (same ? { rev: srv.rev } : { rev: srv.rev, merged: { ...copy(srv.doc), rev: srv.rev } }) };
  } finally { srv.now--; }
};
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const out = {};
const { Workspace, into } = await import('./workspace.js');
const { Toolbox } = await import('./toolbox.js');

// 1. typed while a save that gets merged is on its way
srv.doc = { notes: [{ id: 'n1', title: 'a', body: 'one', updated: '1' }], checklists: [], shopping: [], history: [], seeded: true };
const ws = await new Workspace({ id: 'c', role: 'owner' }, 'me').load();
const held = ws.note('n1');
srv.doc.notes.push({ id: 'other', title: 'from the phone', updated: '2' }); srv.rev++;
let go; srv.hold = new Promise(r => (go = r));
ws.updateNote('n1', { body: 'two' });
const first = ws.save();
await wait(5);
ws.updateNote('n1', { body: 'three' });
const second = ws.save();
await wait(5);
srv.hold = null; go();
await Promise.all([first, second]);
out.typed = { server: srv.doc.notes.find(n => n.id === 'n1').body, here: ws.note('n1').body, other: !!ws.note('other'), status: ws.status, pending: ws.hasPending, most: srv.most };
// 2. a page holding on to a record can still change it
held.body = 'four'; ws.updateNote('n1', {}); await ws.save();
out.held = [held === ws.note('n1'), srv.doc.notes.find(n => n.id === 'n1').body];
// 3. no connection: kept, sent later
srv.down = true; ws.updateNote('n1', { body: 'five' }); await ws.save();
out.down = [ws.status, ws.hasPending]; srv.down = false; await ws.save();
out.up = [ws.status, ws.hasPending, srv.doc.notes.find(n => n.id === 'n1').body];
ws.stopSync();

// 4. rows inside a record keep their identity, removed ones go
const c = { id: 'c', items: [{ id: 1, t: 'a' }, { id: 2, t: 'b' }], gone: 1 }, row = c.items[1], list = c.items;
into(c, { id: 'c', items: [{ id: 2, t: 'B' }, { id: 3, t: 'c' }], more: [1, 2] });
out.into = [c.items === list, c.items[0] === row, c];

// 5. the toolbox: a change that didn't get through isn't loaded over, and goes later
kind = 'tb'; srv.rev = 5; srv.doc = { tools: [{ id: 't0', name: 'Jack' }], deleted: {} };
const tb = new Toolbox('me');
tb.loadGroups = tb.loadLocations = async () => {};
await tb.load();
srv.down = true; tb.add({ id: 't1', name: 'Ratchet' }); await tb.save();
srv.doc.tools.push({ id: 't2', name: 'From the phone' }); srv.rev++;
await tb.refresh();
out.tbDown = [!!tb.tool('t1'), tb.dirty];
srv.down = false; await tb.save();
out.tbUp = [srv.doc.tools.map(t => t.id).sort(), !!tb.tool('t2'), tb.dirty];
console.log(JSON.stringify(out));
process.exit(0);
"""


@unittest.skipUnless(shutil.which("node"), "no Node here")
class Saving(unittest.TestCase):
    def test_nothing_typed_is_lost(self):
        with tempfile.TemporaryDirectory() as d:   # copies next to a package.json: every Node reads them as modules, without flags
            with open(os.path.join(d, "package.json"), "w") as f:
                f.write('{"type": "module"}')
            for n in ("num.js", "workspace.js", "toolbox.js"):
                shutil.copy(os.path.join(_env.ROOT, "app", "js", n), d)
            with open(os.path.join(d, "run.js"), "w", encoding="utf-8") as f:
                f.write(JS)
            r = subprocess.run(["node", "run.js"], cwd=d, capture_output=True, text=True, encoding="utf-8", timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])
        o = json.loads(r.stdout)
        self.assertEqual(o["typed"], {"server": "three", "here": "three", "other": True, "status": "saved", "pending": False, "most": 1})
        self.assertEqual(o["held"], [True, "four"])
        self.assertEqual((o["down"], o["up"]), (["offline", True], ["saved", False, "five"]))
        self.assertEqual(o["into"], [True, True, {"id": "c", "items": [{"id": 2, "t": "B"}, {"id": 3, "t": "c"}], "more": [1, 2]}])
        self.assertEqual((o["tbDown"], o["tbUp"]), ([True, True], [["t0", "t1", "t2"], True, False]))


if __name__ == "__main__":
    unittest.main()
