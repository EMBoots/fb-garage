"""Request 54: the library proxy (libs.py), the calendar feed (calfeed.py) and handing a car over (carshare.py)."""
import io
import json
import os
import unittest
import zipfile
from datetime import date

import _env
import calfeed
import carshare
import libs
import store

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200


class Libs(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()

    def test_resolve(self):
        local, url, fonts = libs.resolve("/lib/npm/three@0.160.0/build/three.module.js")
        self.assertEqual(url, "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js")
        self.assertTrue(local.startswith(libs.folder()) and not fonts)
        self.assertTrue(libs.resolve("/lib/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz")[1].endswith("eng.traineddata.gz"))
        _, url, fonts = libs.resolve("/lib/fonts.css", "family=Inter:wght@400;500;600&display=swap")
        self.assertTrue(fonts and url.startswith("https://fonts.googleapis.com/"))
        for bad in ("/lib/npm/three@0.161.0/build/three.module.js", "/lib/npm/left-pad@1.0.0/index.js", "/lib/npm/three@0.160.0/../../x.js",
                    "/lib/npm/three@0.160.0//x.js", "/lib/npm/three@0.160.0/", "/lib/other/x.js", "/lib/gstatic/..%2fx"):
            with self.assertRaises(libs.NotFound, msg=bad):
                libs.resolve(bad)
        with self.assertRaises(libs.NotFound):
            libs.resolve("/lib/fonts.css", "family=Inter&x=<script>")

    def test_kept_file_is_served_without_fetching(self):
        local, _, _ = libs.resolve("/lib/npm/marked@12.0.2/lib/marked.esm.js")
        os.makedirs(os.path.dirname(local), exist_ok=True)
        with open(local, "wb") as f:
            f.write(b"export const marked = 1;")
        data, ctype = libs.get("/lib/npm/marked@12.0.2/lib/marked.esm.js")
        self.assertEqual((data, ctype), (b"export const marked = 1;", "text/javascript; charset=utf-8"))


class Calendar(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "password 1")
        store.create_user("friend", "password 2")
        self.cid = store.create_car("owner", {"name": "Fleetwood", "year": 1994, "make": "Cadillac", "model": "Fleetwood"})["id"]
        store.set_shares("owner", self.cid, [{"user": "friend", "role": "view"}])
        doc = {"schedule": [{"id": "s1", "title": "Coolant flush", "months": 24, "start": {"date": "2024-11-01"}},
                            {"id": "s2", "title": "Oil change", "months": 6, "start": {"date": "2026-10-01"}, "notes": "Mobil 1; 5 qt, 5W-30"}],
               "projects": [{"id": "p1", "title": "Brake refresh, rear", "status": "active", "target": "2027-01-15"},
                            {"id": "p2", "title": "Done thing", "status": "done", "target": "2027-01-20"}],
               "history": [{"id": "h1", "title": "Alignment", "status": "planned", "date": "2027-01-03", "time": "09:00", "who": "Tire Kingdom"}]}
        store.put_workspace("owner", self.cid, doc, 0)

    def test_events_and_link(self):
        today = date(2026, 12, 21)
        ev = {e["uid"].split("-", 1)[1]: e for e in calfeed.events("owner", today)}
        self.assertEqual(ev["m-s1"]["day"], today, "overdue shows on today")
        self.assertTrue(ev["m-s1"]["title"].startswith("Overdue: Coolant flush") and ev["m-s1"]["late"])
        self.assertEqual(ev["m-s2"]["day"], date(2027, 4, 1))
        self.assertIn("p-p1", ev)
        self.assertNotIn("p-p2", ev, "done projects stay out")
        self.assertEqual(ev["j-h1"]["day"], date(2027, 1, 3))
        self.assertIsNone(calfeed.user_of("x" * 43))
        calfeed.make("owner")
        tok = calfeed._rec("owner")["token"]
        self.assertEqual(calfeed.user_of(tok), "owner")
        ics = calfeed.ics("owner", "https://garage.example").decode()
        self.assertTrue(ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n"))
        self.assertIn("SUMMARY:Target: Brake refresh\\, rear · Fleetwood", ics)
        self.assertIn("Mobil 1\\; 5 qt\\, 5W-30", ics.replace("\r\n ", ""))
        self.assertTrue(all(len(line.encode()) <= 75 for line in ics.split("\r\n")), "folded at 75 bytes")
        calfeed.save("owner", {"kinds": ["projects"]})
        self.assertEqual({e["uid"].split("-")[1] for e in calfeed.events("owner", today)}, {"p"})
        calfeed.make("owner")
        self.assertIsNone(calfeed.user_of(tok), "a new link stops the old one")
        calfeed.forget("owner")
        self.assertIsNone(calfeed._rec("owner"))
        self.assertEqual(len(calfeed.events("friend", today)), 4, "a view-only person gets the shared car too")
        with self.assertRaises(ValueError):
            calfeed.save("friend", {"kinds": []})


class HandOver(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("seller", "password 1")
        store.create_user("buyer", "password 2")
        self.cid = store.create_car("seller", {"name": "Fleetwood", "year": 1994, "make": "Cadillac", "model": "Fleetwood", "vin": "1G6DW52P0RR700001",
                                               "torque": {"front-calipers": [{"id": "a", "what": "Caliper bolts", "v": "38 N·m"}]}})["id"]
        self.f1 = store.save_file("seller", self.cid, "receipt.jpg", io.BytesIO(JPEG), len(JPEG))["id"]
        self.f2 = store.save_file("seller", self.cid, "caliper.jpg", io.BytesIO(JPEG), len(JPEG))["id"]
        self.f3 = store.save_file("seller", self.cid, "radio.jpg", io.BytesIO(JPEG), len(JPEG))["id"]
        doc = {"history": [{"id": "h1", "title": "Front brakes", "status": "done", "date": "2026-11-02", "buyer": "seller",
                            "docs": [{"id": self.f1, "name": "receipt.jpg", "type": "image/jpeg"}]}],
               "notes": [{"id": "n1", "title": "Caliper", "body": f"![c](/api/cars/{self.cid}/files/{self.f2})"}],
               "shopping": [{"id": "s1", "name": "Pads", "status": "have", "buyer": "seller", "place": "loc123", "bin": "b1"}],
               "glovebox": [{"id": "g1", "kind": "radio", "title": "Radio code", "value": "1234", "secret": True}],
               "photos": [{"id": "ph1", "file": self.f3, "glove": "g1"}]}
        store.put_workspace("seller", self.cid, doc, 0)

    def zip_of(self, **kw):
        f, size, name = carshare.export_zip("seller", self.cid, **kw)
        data = f.read()
        self.assertEqual(len(data), size)
        return data, name

    def test_export(self):
        data, name = self.zip_of(record_html=f'<img src="/api/cars/{self.cid}/files/{self.f1}">')
        self.assertEqual(name, "Fleetwood-peeg.zip")
        z = zipfile.ZipFile(io.BytesIO(data))
        info = json.loads(z.read("peeg-car.json"))
        self.assertEqual(info["format"], "peeg-car")
        self.assertNotIn("glovebox", info["workspace"], "the glovebox is off unless picked")
        self.assertEqual(info["workspace"]["photos"], [], "its photos stay too")
        self.assertEqual(sorted(info["files"]), sorted([self.f1, self.f2]))
        self.assertIn(f"files/{self.f1}.jpg", z.namelist())
        self.assertNotIn(f"files/{self.f3}.jpg", z.namelist())
        self.assertIn(f'src="files/{self.f1}.jpg"', z.read("record.html").decode())
        s = info["workspace"]["shopping"][0]
        self.assertFalse({"buyer", "place", "bin"} & set(s), "names and places are taken out")
        self.assertNotIn("owner", info["car"])
        with self.assertRaises(store.Denied):
            carshare.export_zip("buyer", self.cid)
        data, _ = self.zip_of(kinds=["history", "glovebox", "photos"], people=True)
        info = json.loads(zipfile.ZipFile(io.BytesIO(data)).read("peeg-car.json"))
        self.assertEqual(info["workspace"]["history"][0]["buyer"], "seller")
        self.assertIn(self.f3, info["files"])

    def test_import(self):
        data, _ = self.zip_of()
        path = os.path.join(store.DATA, "in.zip")
        with open(path, "wb") as f:
            f.write(data)
        car = carshare.import_zip("buyer", path)
        self.assertEqual((car["owner"], car["name"], car["vin"]), ("buyer", "Fleetwood", "1G6DW52P0RR700001"))
        self.assertNotEqual(car["id"], self.cid)
        self.assertEqual(car["torque"]["front-calipers"][0]["v"], "38 N·m")
        ws = store.get_workspace(car["id"])
        self.assertEqual(ws["notes"][0]["body"], f"![c](/api/cars/{car['id']}/files/{self.f2})")
        self.assertTrue(os.path.exists(store.file_for("buyer", car["id"], self.f1)[0]))
        self.assertEqual(store.access("seller", store.load_car(car["id"])), None, "the seller has no access to the new car")
        for bad, msg in ((b"not a zip", "isn't a zip"), (self._zip({"x.txt": "hi"}), "wasn't made by Peeg"),
                         (self._zip({"peeg-car.json": json.dumps({"format": "peeg-car", "version": 99})}), "newer Peeg")):
            with open(path, "wb") as f:
                f.write(bad)
            with self.assertRaisesRegex(ValueError, msg):
                carshare.import_zip("buyer", path)

    def test_import_skips_bad_files(self):
        info = {"format": "peeg-car", "version": 1, "car": {"name": "X", "owner": "seller", "shares": [{"user": "seller", "role": "edit"}]},
                "workspace": {"notes": [{"id": "n1", "title": "a", "body": "b"}]},
                "files": {"0123456789abcdef": {"type": "image/jpeg"}, "../../evil": {"type": "image/jpeg"}, "fedcba9876543210": {"type": "image/jpeg"}}}
        path = os.path.join(store.DATA, "in2.zip")
        with open(path, "wb") as f:
            f.write(self._zip({"peeg-car.json": json.dumps(info), "files/0123456789abcdef.jpg": JPEG, "files/fedcba9876543210.jpg": b"<script>"}))
        car = carshare.import_zip("buyer", path)
        self.assertEqual((car["owner"], car["shares"]), ("buyer", []))
        idx = store._files_index(car["id"])
        self.assertEqual(list(idx), ["0123456789abcdef"], "only real photos / PDFs with good ids come in")

    @staticmethod
    def _zip(files):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            for n, v in files.items():
                z.writestr(n, v)
        return b.getvalue()


if __name__ == "__main__":
    unittest.main()
