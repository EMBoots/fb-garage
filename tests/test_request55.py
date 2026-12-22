"""Request 55, the server side: the wear log is saved, merged, trashed and handed over like the other collections."""
import io
import json
import unittest
import zipfile

import _env
import carshare
import store


class Wear(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("frank", "password frank", admin=True)
        self.car = store.create_car("frank", {"year": 1994, "make": "Cadillac", "model": "Fleetwood", "wearLimits": {"pads": {"f": "4", "r": "4"}}})["id"]

    def add(self, rec, rev=None):
        ws = store.get_workspace(self.car)
        doc = json.loads(json.dumps(ws))
        doc["wear"] = [rec]
        return store.put_workspace("frank", self.car, doc, ws["rev"] if rev is None else rev)

    def test_merge_and_activity(self):
        rev = store.get_workspace(self.car)["rev"]
        a = {"id": "w1", "kind": "pads", "title": "Brake pads: FL 7", "date": "2026-12-01", "mileage": "100000", "v": {"fl": "7"}, "updated": store.now()}
        self.add(a, rev)
        self.add(dict(a, id="w2", v={"fl": "6"}), rev)       # another tab that hadn't seen w1
        self.assertEqual({x["id"] for x in store.get_workspace(self.car)["wear"]}, {"w1", "w2"})
        self.assertIn(("wear", "added", "Brake pads: FL 7"), [(e["kind"], e["action"], e["title"]) for e in store.get_activity(self.car)])

    def test_handed_over(self):
        self.add({"id": "w1", "kind": "tires", "title": "Tire tread", "date": "2026-12-01", "v": {"fl": "7"}, "by": "frank", "updated": store.now()})
        f, _, _ = carshare.export_zip("frank", self.car)
        with zipfile.ZipFile(io.BytesIO(f.read())) as z:
            doc = json.loads(z.read("peeg-car.json"))
        f.close()
        self.assertEqual(doc["workspace"]["wear"][0]["v"], {"fl": "7"})
        self.assertNotIn("by", doc["workspace"]["wear"][0])
        self.assertEqual(doc["car"]["wearLimits"], {"pads": {"f": "4", "r": "4"}})


if __name__ == "__main__":
    unittest.main()
