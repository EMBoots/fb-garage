"""Request 56: what the pen test found (calendar feed, one person's odd data breaking others, imports, /lib/, manual files, SSRF)."""
import _env  # noqa: F401  (first: temp data folder)
import json
import os
import unittest
import zipfile
from datetime import date
from unittest import mock

import calfeed
import carshare
import libs
import locations
import notify
import server
import store


def people(*names):
    _env.fresh_data()
    for n in names:
        store.create_user(n, "test-password-1", admin=n == names[0])


class Clean(unittest.TestCase):
    def setUp(self):
        people("ann", "bob")
        self.car = store.create_car("bob", {"name": "Bob's car"})["id"]
        store.set_shares("bob", self.car, [{"user": "ann", "role": "edit"}])

    def test_workspace_shapes(self):
        for bad in ("x", {"notes": "abc"}, {"shopping": {"a": 1}}, {"wear": 5}):
            with self.assertRaises(ValueError, msg=bad):
                store.put_workspace("bob", self.car, bad, None)
        store.put_workspace("bob", self.car, {"shopping": [5, None, {"id": ["x"]}, {
            "id": "s1", "name": "Pads", "status": "have", "owners": 5, "fits": ["zz", 5, {}], "place": {"x": 1}, "shelf": True, "core": "x",
            "updated": 5}], "deleted": {"a": 5}}, None)
        ws = store.get_workspace(self.car)
        self.assertEqual([s["id"] for s in ws["shopping"]], ["s1"])
        s = ws["shopping"][0]
        self.assertEqual((s["owners"], s["fits"], s["place"], s["core"], s["updated"]), ([], ["zz"], "", None, "5"))
        self.assertEqual(ws["deleted"], {})
        self.assertEqual([x["id"] for x in locations.parts_for("ann")], ["s1"])

    def test_real_records_are_kept_as_they_are(self):
        doc = {"notes": [{"id": "n1", "title": "T", "body": "b", "tags": ["a"], "parts": ["battery"], "pinned": True, "updated": "2026-01-01T00:00:00Z"}],
               "checklists": [{"id": "c1", "kind": "diag", "items": [], "nodes": [{"id": "x", "checks": [{"id": "k", "res": "ok"}]}], "codes": ["P0300"], "part": None}],
               "shopping": [{"id": "s1", "name": "Pads", "price": "$5.00", "qty": 2, "owners": ["ann"], "core": {"amt": "$1.00", "st": "owed"}, "warranty": {"life": True}}],
               "history": [{"id": "h1", "sched": ["m1"], "shop": ["s1"], "refs": {"projectSummary": True}, "log": [{"at": "x", "text": "y"}]}],
               "quotes": [{"id": "q1", "shop": "Dealer", "lines": [{"id": "l", "price": None}]}],
               "wear": [{"id": "w1", "kind": "pads", "v": {"fl": 5.5}, "fresh": True}],
               "schedule": [{"id": "m1", "miles": 3000, "months": "", "start": None, "season": {"on": None}}]}
        self.assertEqual({k: v for k, v in store.clean_workspace(doc).items() if k != "deleted"}, doc)

    def test_an_odd_record_already_on_disk(self):
        path = os.path.join(store.car_dir(self.car), "workspace.json")
        store.write_json(path, {"rev": 1, "shopping": [{"id": "x", "status": "have", "owners": 5}, {"id": "ok", "name": "Y", "status": "have", "shelf": True}]})
        self.assertEqual([x["id"] for x in locations.parts_for("ann")], ["ok"])

    def test_car_fields(self):
        store.create_car("ann", {"name": "Mine"})
        store.update_car("bob", self.car, {"name": ["x"], "specs": 5, "manuals": ["v8", 5], "pjCols": None, "mileage": 1200, "owner": "ann"})
        car = store.load_car(self.car)
        self.assertEqual((car["name"], car["manuals"], car["mileage"], car["owner"]), ("Bob's car", ["v8"], 1200, "bob"))
        self.assertNotIn("specs", car)
        store.update_car("bob", self.car, {"name": 5})
        self.assertEqual(len(store.cars_for("ann")["cars"]), 2)

    def test_too_deep(self):
        deep = json.loads("[" * 200 + "]" * 200)
        self.assertTrue(store.too_deep(deep))
        self.assertFalse(store.too_deep({"a": [{"b": [1]}]}))
        with self.assertRaises(ValueError):
            store.put_workspace("bob", self.car, {"notes": [{"id": "n", "x": deep}]}, None)


class Calendar(unittest.TestCase):
    def test_a_feed_line_cant_be_added(self):
        people("ann")
        cid = store.create_car("ann", {"name": "Car"})["id"]
        store.put_workspace("ann", cid, {"projects": [
            {"id": "p\r\nATTENDEE:x", "title": "a\rURL:https://evil.example", "goal": "g\r\nEND:VEVENT\x0b\u2028", "status": "active", "target": "2027-01-05"},
            {"id": "far", "title": "Far", "status": "active", "target": "9999-12-31"}]}, None)
        text = calfeed.ics("ann").decode()
        self.assertEqual(text.count("BEGIN:VEVENT"), 1)
        self.assertEqual(text.count("END:VEVENT\r\n"), 1)
        for line in text.split("\r\n"):
            self.assertNotRegex(line, r"[\r\n\x0b\u2028]")
            self.assertFalse(line.startswith(("ATTENDEE", "URL:https://evil")))
        self.assertIsNone(calfeed._day("9999-12-31"))
        self.assertEqual(calfeed._day("2027-01-05"), date(2027, 1, 5))


class Due(unittest.TestCase):
    def test_impossible_intervals(self):
        for start, months in (("2026-01-01", 10 ** 12), ("2026-01-01", 96000), ("9999-12-31", 1), ("nonsense", 3)):
            s = notify.status({"id": "m", "months": months, "start": {"date": start}}, {}, {})
            self.assertEqual((s["st"], s["dueDate"]), ("unknown", None), (start, months))


class Import(unittest.TestCase):
    def zip(self, info, files=None):
        path = os.path.join(store.DATA, "t.zip")
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("peeg-car.json", info if isinstance(info, str) else json.dumps(info))
            for n, d in (files or {}).items():
                z.writestr(n, d)
        return path

    def test_a_damaged_zip_leaves_no_car(self):
        people("ann")
        fid = "a" * 16
        path = self.zip({"format": "peeg-car", "version": 1, "car": {"name": "C"}, "files": {fid: {"type": "image/png", "name": "x"}}},
                        {f"files/{fid}.png": b"\x89PNG\r\n\x1a\n" + b"q" * 500})
        data = bytearray(open(path, "rb").read())
        data[data.find(b"q" * 100)] ^= 1
        with open(path, "wb") as f:
            f.write(data)
        with self.assertRaisesRegex(ValueError, "damaged"):
            carshare.import_zip("ann", path)
        self.assertEqual((store.all_car_ids(), store.garage("ann")["order"]), ([], []))

    def test_odd_json(self):
        people("ann")
        for info in ("[" * 100000 + "]" * 100000, '{"format":"peeg-car","version":1,"car":{"name":"D"},"workspace":{"notes":[{"id":"n","x":' + "[" * 400 + "]" * 400 + "}]}}"):
            with self.assertRaises(ValueError):
                carshare.import_zip("ann", self.zip(info))
        self.assertEqual(store.all_car_ids(), [])
        car = carshare.import_zip("ann", self.zip({"format": "peeg-car", "version": 1, "car": {"name": ["x"], "make": "GM"}, "workspace": {"history": 7, "notes": {"a": 1}}}))
        self.assertEqual(car["owner"], "ann")


class Libs(unittest.TestCase):
    def test_strangers_cant_fill_the_disk(self):
        _env.fresh_data()
        css = b"@font-face{src:url(/lib/gstatic/s/inter/v1/a.woff2)}"
        local = libs.resolve("/lib/fonts.css", libs.FONTS)[0]
        os.makedirs(os.path.dirname(local), exist_ok=True)
        with open(local, "wb") as f:
            f.write(css)
        with mock.patch.object(libs, "_fetch", return_value=b"x") as fetch:
            for path, signed in (("/lib/gstatic/s/roboto/v1/a.woff2", True), ("/lib/npm/three@0.160.0/examples/none.js", False)):
                with self.assertRaises(libs.NotFound, msg=path):
                    libs.get(path, "", signed)
            with self.assertRaises(libs.NotFound):
                libs.get("/lib/fonts.css", "family=Roboto:wght@400&display=swap")
            fetch.assert_not_called()
            self.assertEqual(libs.get("/lib/gstatic/s/inter/v1/a.woff2", "", False)[0], b"x")
            self.assertEqual(libs.get("/lib/npm/marked@12.0.2/marked.min.js", "", False)[0], b"x")
            self.assertEqual(libs.get("/lib/npm/three@0.160.0/examples/jsm/x.js", "", True)[0], b"x")
            self.assertEqual(libs.get("/lib/npm/three@0.160.0/examples/jsm/x.js", "", False)[0], b"x")   # here now

    def test_pages_ask_for_the_allowed_fonts(self):
        app = os.path.join(_env.ROOT, "app")
        for n in os.listdir(app):
            if n.endswith(".html"):
                with open(os.path.join(app, n), encoding="utf-8") as f:
                    text = f.read()
                if "/lib/fonts.css?" in text:
                    self.assertIn(f'/lib/fonts.css?{libs.FONTS}"', text, n)


class Addresses(unittest.TestCase):
    def test_public_only(self):
        for a in ("127.0.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fe80::1%eth0", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:c0a8:101::", "224.0.0.1"):
            self.assertFalse(server.is_public(a), a)
        for a in ("1.1.1.1", "2606:4700:4700::1111", "64:ff9b::101:101"):
            self.assertTrue(server.is_public(a), a)

    def test_manual_folder_next_door(self):
        base = os.path.join(_env.TMP, "man", "base")
        h = server.Handler.__new__(server.Handler)
        with mock.patch.object(server, "manual_dirs", return_value={"base": base}):
            self.assertTrue(h.translate_path("/m/base/x.html").startswith(base + os.sep))
            for p in ("/m/base/../base2/x", "/m/base/%2e%2e/base2/x", "/m/base/../../x"):
                self.assertTrue(h.translate_path(p).endswith("__missing__"), p)


if __name__ == "__main__":
    unittest.main()
