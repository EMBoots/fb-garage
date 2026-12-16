"""Peeg Wrapped (wrapped.py, owner request 45): when it's out, and what it counts for one person over one year."""
import calendar
import datetime
import unittest

import _env
import store
import wrapped


def ts(y, m, d, hh, mm):
    return calendar.timegm((y, m, d, hh, mm, 0, 0, 0, 0))


class Window(unittest.TestCase):
    def test_out_in_december_and_january_from_2027(self):
        D = datetime.date
        self.assertIsNone(wrapped.current_year(D(2026, 12, 15)))   # starts at the end of 2027
        self.assertIsNone(wrapped.current_year(D(2027, 1, 10)))
        self.assertIsNone(wrapped.current_year(D(2027, 11, 30)))
        self.assertEqual(wrapped.current_year(D(2027, 12, 1)), 2027)
        self.assertEqual(wrapped.current_year(D(2028, 1, 31)), 2027)
        self.assertIsNone(wrapped.current_year(D(2028, 2, 1)))
        self.assertTrue(wrapped.available(2027, D(2027, 12, 24)))
        self.assertFalse(wrapped.available(2026, D(2027, 12, 24)))
        self.assertFalse(wrapped.available(2028, D(2027, 12, 24)))


class Compute(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "owner password")
        store.create_user("friend", "friend password")
        self.car = store.create_car("owner", {"name": "Fleetwood", "paint": {"body": "#6d1a2a"}})
        self.other = store.create_car("friend", {"name": "Friend's car"})
        cid = self.car["id"]
        doc = {
            "history": [
                {"id": "h1", "title": "Oil change", "date": "2027-03-02", "mileage": "100000", "by": "me", "status": "done", "cost": "$40", "parts": ["oil-system"], "buyer": "owner"},
                {"id": "h2", "title": "Brakes", "date": "2027-06-10", "mileage": "104000", "by": "shop", "status": "done", "cost": "$300.50", "parts": ["front-calipers", "oil-system"], "buyer": "friend"},
                {"id": "h3", "title": "Planned", "date": "2027-07-01", "status": "planned", "cost": "$999"},
                {"id": "h4", "title": "Last year", "date": "2026-12-30", "status": "done", "cost": "$77", "by": "me"},
            ],
            "shopping": [
                {"id": "s1", "name": "Torque wrench", "kind": "tool", "status": "have", "price": "$89.99", "qty": "1", "source": "Harbor Freight", "bought": "2027-02-01"},
                {"id": "s2", "name": "Pads", "kind": "part", "part": "front-calipers", "status": "ordered", "price": "$20", "qty": "2", "source": "RockAuto", "bought": "2027-06-01"},
                {"id": "s3", "name": "Still need", "status": "need", "price": "$5", "bought": ""},
                {"id": "s4", "name": "Friend bought", "status": "have", "price": "$500", "bought": "2027-05-01", "buyer": "friend"},
            ],
            "fuel": [
                {"id": "f1", "date": "2027-01-05", "mileage": "99000", "gallons": "15", "cost": "$45", "full": True},
                {"id": "f2", "date": "2027-01-20", "mileage": "99300", "gallons": "15", "cost": "$45", "full": True},
                {"id": "f3", "date": "2027-02-02", "mileage": "99500", "gallons": "5", "cost": "$15", "full": False},
                {"id": "f4", "date": "2027-02-10", "mileage": "99700", "gallons": "15", "cost": "$45", "full": True},
            ],
            "projects": [{"id": "p1", "title": "Brake job", "status": "done", "finished": "2027-06-11"}, {"id": "p2", "title": "Old", "status": "done", "finished": "2026-05-01"}],
            "notes": [{"id": "n1", "title": "x", "body": "", "created": "2027-04-01T10:00:00Z", "updated": "2027-04-01T10:00:00Z"}],
            "checklists": [{"id": "c1", "title": "Brakes", "created": "2027-06-01T10:00:00Z", "items": [{"id": "i1", "text": "a", "done": True}, {"id": "i2", "text": "b", "done": False}]},
                           {"id": "c2", "title": "No start", "kind": "diag", "symptom": "Cranks, no start", "created": "2027-08-01T10:00:00Z", "items": [],
                            "nodes": [{"id": "x", "type": "cause", "text": "Fuel pump relay", "status": "found"}]}],
        }
        store.put_workspace("owner", cid, doc, 0)
        store.write_json(store.activity_path(cid), [
            {"at": "", "t": ts(2027, 3, 2, 23, 40), "user": "owner", "kind": "history", "action": "added", "id": "h1", "title": "Oil change", "n": 3},
            {"at": "", "t": ts(2027, 3, 3, 1, 15), "user": "owner", "kind": "notes", "action": "added", "id": "n1", "title": "Late note", "n": 1},
            {"at": "", "t": ts(2027, 6, 10, 15, 0), "user": "friend", "kind": "history", "action": "added", "id": "h2", "title": "Brakes", "n": 1},
            {"at": "", "t": ts(2026, 6, 10, 15, 0), "user": "owner", "kind": "history", "action": "added", "id": "h4", "title": "Old", "n": 1},
        ])

    def test_counts(self):
        s = wrapped.compute("owner", 2027)
        self.assertEqual((s["jobs"], s["diy"], s["shopJobs"]), (2, 1, 1))
        self.assertEqual(s["jobCost"], 40.0)                          # the shop job was the friend's money
        self.assertEqual(sorted(map(tuple, s["topParts"][:2])), [("front-calipers", 2), ("oil-system", 2)])   # jobs + shopping items
        self.assertEqual((s["bought"], s["tools"], s["spend"]), (2, 1, 129.99))
        self.assertEqual(s["biggest"]["name"], "Torque wrench")
        self.assertIn(s["topStore"], ("Harbor Freight", "RockAuto"))
        self.assertEqual((s["fills"], s["gallons"], s["fuelCost"]), (4, 50.0, 150.0))
        self.assertEqual(s["bestMpg"]["mpg"], 20.0)                   # 300 mi / 15 gal (the second tank: 400 / 20 = 20.0 too)
        self.assertEqual(s["miles"], 5000)                            # 99000 → 104000 over the year's fill-ups and jobs
        self.assertEqual(s["projectsDone"], 1)
        self.assertEqual((s["notes"], s["checklists"], s["steps"]), (1, 2, 1))
        self.assertEqual(s["found"], [{"cause": "Fuel pump relay", "symptom": "Cranks, no start"}])
        self.assertEqual(s["saves"], 4)                               # the 2027 entries of this person (n counts folded saves)
        self.assertEqual(s["busyMonth"], "March")
        self.assertEqual(s["latest"]["time"], "01:15")                # past midnight counts as late
        self.assertEqual(s["topCar"]["name"], "Fleetwood")
        self.assertEqual(s["total"], round(40 + 129.99 + 150, 2))
        self.assertTrue(s["persona"]["name"])

    def test_list_items_in_a_job_count_once(self):
        shop = {"s1": {"price": "$89.99", "qty": "1", "status": "have"}, "s2": {"price": "$20", "qty": "2", "status": "ordered"}, "s3": {"price": "$5", "status": "need"}}
        self.assertEqual(wrapped._job_extra({"cost": "$100", "shop": ["s2", "s3"]}, shop), 60.0)                 # $100 includes $40 of pads
        self.assertEqual(wrapped._job_extra({"cost": "$100", "shop": ["s2"], "shopIn": False}, shop), 100.0)    # labour on top of the parts
        self.assertEqual(wrapped._job_extra({"cost": "", "shop": ["s1", "s2", "s2"]}, shop), 0.0)               # just the parts
        self.assertEqual(wrapped._job_extra({"cost": "$30", "shop": ["gone"]}, shop), 30.0)
        ws = store.get_workspace(self.car["id"])
        ws["history"][0].update(cost="$129.99", shop=["s1"])   # the oil change's $129.99 included the torque wrench
        store.put_workspace("owner", self.car["id"], ws, ws["rev"])
        s = wrapped.compute("owner", 2027)
        self.assertEqual((s["jobCost"], s["spend"]), (40.0, 129.99))
        self.assertEqual(s["total"], round(40 + 129.99 + 150, 2))   # not 129.99 twice

    def test_time_zone(self):
        s = wrapped.compute("owner", 2027, tz_minutes=300)           # UTC-5: 01:15 UTC is 20:15 the evening before
        self.assertEqual((s["latest"]["time"], s["latest"]["date"]), ("20:15", "2027-03-02"))
        self.assertEqual(s["busyHour"], 18)

    def test_other_people_and_cars(self):
        s = wrapped.compute("friend", 2027)                           # can't open the owner's car
        self.assertEqual((s["jobs"], s["bought"], s["saves"]), (0, 0, 0))
        self.assertEqual(s["persona"]["key"], "rookie")
        store.set_shares("owner", self.car["id"], [{"user": "friend", "role": "view"}])
        s = wrapped.compute("friend", 2027)
        self.assertEqual(s["jobs"], 2)                                # jobs count on every car you can open
        self.assertEqual((s["jobCost"], s["bought"], s["spend"]), (300.5, 1, 500.0))   # money only when it's yours
        self.assertEqual(s["fills"], 0)                               # no name on them, and it isn't the friend's car


if __name__ == "__main__":
    unittest.main()
