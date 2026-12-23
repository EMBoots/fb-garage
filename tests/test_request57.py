"""Request 57: typed prices and readings, parts linked to finished jobs, paperwork that runs out (Discord, calendar), rough dates for
mileage items, the All cars overview and the store run."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from datetime import date, datetime, timedelta

import _env
import calfeed
import locations
import notify
import overview
import store
import test_notify
from test_notify import FRANK, day

setUpModule, tearDownModule = test_notify.setUpModule, test_notify.tearDownModule
_R = test_notify.Reminders   # only its helpers: its tests run in test_notify
_link, _sends, _click, _set_up = _R.link, _R.sends, _R.click, _R.setUp
del _R

TYPED = {"$40-60": (40, 40), "$89 (was $120)": (89, 89), "2 x $14.07": (14.07, 2), "2 x 14.07": (14.07, 2), "$1,299.99": (1299.99, 1299), "14.07/ea": (14.07, 14),
         "": (0, None), "free": (0, None), "$.99": (.99, 99), "142,530.5": (142530.5, 142530), "142850.5": (142850.5, 142850), "142.530": (142.53, 142530),
         "142k": (142, 142000), "5000-7500": (5000, 5000), "about 90,000 mi": (90000, 90000), "40$": (40, 40)}


class Numbers(unittest.TestCase):
    def test_typed(self):
        for s, want in TYPED.items():
            self.assertEqual((store.money_of(s), store.miles_of(s)), want, s)
        self.assertEqual((store.money_of(None), store.miles_of(142530)), (0, 142530))

    @unittest.skipUnless(shutil.which("node"), "no Node here")
    def test_browser_agrees(self):
        js = "const m = await import(process.argv[1]); console.log(JSON.stringify(JSON.parse(process.argv[2]).map(v => [m.moneyOf(v), m.milesOf(v)])))"
        with tempfile.TemporaryDirectory() as d:   # a copy named .mjs: every Node reads that as a module, without flags that come and go (Node 24 dropped one)
            shutil.copy(os.path.join(_env.ROOT, "app", "js", "num.js"), os.path.join(d, "num.mjs"))
            out = subprocess.run(["node", "--input-type=module", "-e", js, "./num.mjs", json.dumps(list(TYPED))], cwd=d, capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual([tuple(x) for x in json.loads(out.stdout)], list(TYPED.values()))


class Fitted(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("frank", "password frank", admin=True)
        self.car = store.create_car("frank", {"year": 1994, "make": "Cadillac", "model": "Fleetwood"})["id"]
        T = store.now()
        ws = store.get_workspace(self.car)
        part = lambda i, **k: {"id": i, "name": i, "kind": "part", "status": "have", "updated": T, **k}
        ws["shopping"] = [part("alt"), part("belt"), part("pads", place="x" * 10), part("hose", fitJob="")]
        ws["history"] = [{"id": "j1", "title": "Alternator", "status": "done", "date": day(-3), "shop": ["alt", "pads", "hose"], "updated": T},
                         {"id": "j2", "title": "Belt", "status": "planned", "date": day(3), "shop": ["belt"], "updated": T}]
        store.put_workspace("frank", self.car, ws, ws["rev"])

    def states(self):
        return {p["id"]: p["state"] for p in locations.parts_for("frank")}

    def test_linked_to_a_finished_job(self):
        st = self.states()
        self.assertEqual((st["alt"], st["belt"], st["hose"]), ("fitted", "loose", "loose"))   # hose: somebody said it isn't fitted after all
        self.assertEqual(st.get("pads", "spare"), "spare")   # put away: the job used one of them, the rest is on the shelf
        self.assertEqual(next(p for p in locations.parts_for("frank") if p["id"] == "alt")["fitted"], day(-3))

    def test_back_in_the_toolbox(self):
        locations.patch_part("frank", self.car, "alt", {"fitted": ""})
        self.assertEqual(self.states()["alt"], "loose")


class Papers(unittest.TestCase):
    link, sends, click = _link, _sends, _click

    def setUp(self):
        _set_up(self)
        self.put([self.gb("reg", "Registration", day(12)), self.gb("ins", "Insurance", day(200)), self.gb("radio", "Radio code", "")])
        with store._lock:
            d = notify._data()
            d["users"]["frank"]["watch"] = {self.car: ["reg", "ins"]}
            notify._save(d)

    def gb(self, i, title, expires):
        return {"id": i, "kind": "registration", "title": title, "value": "SECRET-99", "secret": True, "expires": expires, "updated": store.now()}

    def put(self, entries):
        ws = store.get_workspace(self.car)
        ws["glovebox"] = entries
        store.put_workspace("frank", self.car, ws, ws["rev"])

    def test_status(self):
        now = datetime.now().replace(hour=15)
        for n, st, text in ((-1, "overdue", "expired 1 day ago"), (0, "soon", "expires today"), (1, "soon", "expires in 1 day"), (30, "soon", "expires in 30 days"), (31, "ok", "expires in 31 days")):
            s = notify.paper_status({"expires": (now.date() + timedelta(days=n)).isoformat()}, now)
            self.assertEqual((s["st"], s["leftDays"], notify.due_text(s)), (st, n, text))
        for bad in ("", None, "soon", "2027-02-31", 5):
            self.assertEqual(notify.paper_status({"expires": bad})["st"], "unknown")

    def test_reminder_never_says_the_number(self):
        self.assertEqual(notify.run()["sent"], 1)
        body = self.sends()[0][3]
        self.assertIn("Registration expires in 12 days", body["content"])
        self.assertNotIn("SECRET", json.dumps(body))
        b = body["components"][0]["components"]
        self.assertEqual((b[0]["label"], b[0]["custom_id"]), ("Renewed", f"pg:d:{self.car}:reg"))
        self.assertEqual(notify.run()["sent"], 0)

    def test_renewed(self):
        notify.run()
        who = {"member": {"user": {"id": FRANK}}, "message": {"content": "x", "components": []}}
        code, a = self.click(dict(who, type=3, data={"custom_id": f"pg:d:{self.car}:reg"}))
        a = json.loads(a) if isinstance(a, (str, bytes)) else a
        self.assertEqual(a["type"], 9)
        old = date.fromisoformat(day(12))
        self.assertEqual(a["data"]["components"][0]["components"][0]["value"][:4], str(old.year + 1))

        def submit(v):
            _, r = self.click(dict(who, type=5, data={"custom_id": f"pg:dm:{self.car}:reg", "components": [{"type": 1, "components": [{"type": 4, "custom_id": "exp", "value": v}]}]}))
            return json.dumps(json.loads(r) if isinstance(r, (str, bytes)) else r)
        self.assertIn("isn't a date", submit("next year"))
        self.assertIn("already past", submit(day(-1)))
        self.assertIn("good until", submit(day(377)))
        x = next(g for g in store.get_workspace(self.car)["glovebox"] if g["id"] == "reg")
        self.assertEqual((x["expires"], x["value"]), (day(377), "SECRET-99"))
        self.assertEqual(notify.run()["sent"], 0)

    def test_typed_dates(self):
        for s in ("2027-12-31", "12/31/2027", "12-31-27", " 12.31.2027 "):
            self.assertEqual(notify._new_date(s), date(2027, 12, 31), s)
        for s in ("", "31/12/2027", "2027-02-30", "soon", None):
            self.assertIsNone(notify._new_date(s))

    def test_calendar(self):
        calfeed.make("frank")
        ev = {e["uid"].split("-", 1)[1]: e for e in calfeed.events("frank")}
        self.assertEqual(ev["g-reg"]["day"], date.fromisoformat(day(12)))
        self.assertNotIn("SECRET", calfeed.ics("frank").decode())
        self.assertNotIn("g-radio", ev)
        calfeed.save("frank", {"kinds": []})   # nothing ticked = an empty calendar, not everything
        self.assertEqual(calfeed.events("frank"), [])
        with store._lock:   # a link from before this kind existed gets it by itself
            d = calfeed._data()
            d["frank"].pop("known")
            d["frank"]["kinds"] = ["projects"]
            store.write_json(os.path.join(store.DATA, "calendars.json"), d)
        self.assertEqual(calfeed._kinds(calfeed._rec("frank")), ["papers", "projects"])


class Rough(unittest.TestCase):
    CAR = {"mileage": "106000"}

    def ws(self, a=-200, b=-10, m0=100000, m1=106000):
        return {"fuel": [{"id": "a", "date": day(a), "mileage": str(m0)}, {"id": "b", "date": day(b), "mileage": str(m1)}], "history": []}

    def st(self, item, ws, car=None):
        return notify.status(dict({"id": "s1"}, **item), ws, car or self.CAR)

    def test_from_the_pace(self):
        s = self.st({"miles": 3000, "start": {"date": "", "mileage": 105000}}, self.ws())   # 6000 mi in 190 days, 2000 to go
        self.assertEqual(s["rough"], day(-10 + round(2000 / (6000 / 190))))
        self.assertRegex(notify.due_text(s), r"^in 2,000 mi \(around \w+( \d+)?\)")

    def test_when_it_cant_be_told(self):
        item = {"miles": 3000, "start": {"date": "", "mileage": 105000}}
        self.assertIsNone(self.st(item, self.ws(a=-20))["rough"])            # under a month of readings
        self.assertIsNone(self.st(item, self.ws(m0=106000))["rough"])        # not driven
        self.assertIsNone(self.st(item, {"fuel": [], "history": []})["rough"])
        self.assertIsNone(self.st({"miles": 90000, "start": {"date": "", "mileage": 105000}}, self.ws())["rough"])   # years off
        self.assertIsNone(self.st({"miles": 500, "start": {"date": "", "mileage": 105000}}, self.ws())["rough"])     # already over
        self.assertGreaterEqual(self.st({"miles": 1010, "start": {"date": "", "mileage": 105000}}, self.ws(b=-90))["rough"], day(0))   # never in the past

    def test_words(self):
        self.assertEqual(notify.due_text({"st": "soon", "leftMi": 0, "leftDays": None, "dueMiles": 1, "dueDate": None}), "right about now")
        self.assertEqual(notify.due_text({"st": "soon", "leftMi": None, "leftDays": 0, "dueMiles": None, "dueDate": day(0)}), "today")


class Overview(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        for u in ("frank", "bob", "eve"):
            store.create_user(u, "password " + u, admin=u == "frank")
        self.car = store.create_car("frank", {"year": 1994, "make": "Cadillac", "model": "Fleetwood", "mileage": "103412", "pjCols": [{"id": "c-wait12", "name": "Waiting on parts", "like": "blocked"}]})["id"]
        car = store.load_car(self.car)
        car["shares"] = [{"user": "bob", "role": "edit"}, {"user": "eve", "role": "view"}]
        store.save_car(car)
        T = store.now()
        ws = store.get_workspace(self.car)
        ws["schedule"] = [{"id": "oil", "title": "Oil change", "miles": 3000, "start": {"mileage": 100000}, "updated": T}, {"id": "air", "title": "Air filter", "miles": 15000, "start": {"mileage": 100000}, "updated": T}]
        ws["glovebox"] = [{"id": "reg", "kind": "registration", "title": "Registration", "value": "PLATE-1", "expires": day(5), "updated": T}]
        ws["shopping"] = [{"id": "s1", "name": "Oil", "kind": "supply", "status": "need", "price": "$20-30", "qty": 2, "updated": T}, {"id": "s2", "name": "Ratchet", "kind": "tool", "status": "need", "price": "$15.00", "qty": 1, "updated": T},
                          {"id": "s3", "name": "Hub", "kind": "part", "status": "ordered", "updated": T}, {"id": "s4", "name": "Belt", "kind": "part", "status": "ordered", "updated": T}]
        ws["orders"] = [{"id": "o1", "number": "300", "status": "shipped", "items": [{"id": "l1", "name": "Hub", "shop": "s3"}], "tracking": [], "updated": T}, {"id": "o2", "number": "301", "status": "delivered", "items": [], "updated": T}]
        ws["projects"] = [{"id": "p1", "title": "Brakes", "status": "c-wait12", "updated": T}, {"id": "p2", "title": "Paint", "status": "done", "updated": T}, {"id": "p3", "title": "Someday", "status": "idea", "updated": T}]
        store.put_workspace("frank", self.car, ws, ws["rev"])

    def item(self, i):
        return next(s for s in store.get_workspace(self.car)["shopping"] if s["id"] == i)

    def test_view(self):
        c, = overview.view("frank")["cars"]
        self.assertEqual([(d["id"], d["st"]) for d in c["due"]], [("oil", "overdue"), ("reg", "soon")])
        self.assertEqual(([s["id"] for s in c["buy"]], c["est"]), (["s1", "s2"], 55.0))
        self.assertEqual([(w["title"], w.get("item")) for w in c["way"]], [("RockAuto #300", None), ("Belt", "s4")])   # the hub is on the order: once
        self.assertEqual([(p["id"], p["status"], p["like"]) for p in c["projects"]], [("p1", "Waiting on parts", "blocked")])
        self.assertNotIn("PLATE-1", json.dumps(c))
        self.assertEqual(overview.view("eve")["cars"][0]["role"], "view")
        store.create_user("stranger", "password stranger")
        self.assertEqual(overview.view("stranger")["cars"], [])

    def test_odd_records(self):
        """one bad record saved straight to disk mustn't take the page down"""
        ws = store.get_workspace(self.car)
        ws["shopping"] += [None, 5, {"id": 3, "status": "need"}, {"id": "s9", "status": "need", "name": ["x"], "qty": {}, "price": None}]
        ws["orders"] += ["x", {"id": 1, "status": "shipped", "items": ["x"], "tracking": ["y", {"number": 5}]}]
        ws["projects"] += [{"id": "p9", "status": ["x"], "title": 4}, 7]
        ws["schedule"] += [{"id": "z", "title": 5, "miles": "abc"}, None]
        store.write_json(os.path.join(store.car_dir(self.car), "workspace.json"), ws)
        self.assertEqual(len(overview.view("frank")["cars"]), 1)

    def test_tick(self):
        rev = store.get_workspace(self.car)["rev"]
        r = overview.tick("bob", self.car, "s1", {"have": True, "price": "$22.50", "date": day(-1)})
        self.assertEqual((r["status"], r["price"]), ("have", "$22.50"))
        s = self.item("s1")
        self.assertEqual((s["status"], s["buyer"], s["bought"], s["price"]), ("have", "bob", day(-1), "$22.50"))
        self.assertGreater(store.get_workspace(self.car)["rev"], rev)
        overview.tick("bob", self.car, "s1", {"have": True, "price": "$22.50", "date": day(0)})   # sent twice
        self.assertEqual(self.item("s1")["bought"], day(-1))
        overview.tick("bob", self.car, "s1", {"have": False, "price": "$20-30", "buyer": ""})
        s = self.item("s1")
        self.assertEqual((s["status"], s["buyer"], s["bought"], s["price"]), ("need", "", "", "$20-30"))

    def test_tick_puts_a_tool_in_the_toolbox(self):
        overview.tick("bob", self.car, "s2", {"have": True, "price": "$12"})
        self.assertEqual([t["name"] for t in store.get_toolbox("bob")["tools"]], ["Ratchet"])

    def test_who_may(self):
        for u in ("eve", "nobody"):
            with self.assertRaises(store.Denied):
                overview.tick(u, self.car, "s1", {"have": True})
        with self.assertRaises(KeyError):
            overview.tick("bob", self.car, "gone", {"have": True})
        self.assertEqual(self.item("s1")["status"], "need")



if __name__ == "__main__":
    unittest.main()
