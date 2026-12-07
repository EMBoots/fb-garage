"""Locations (owner request 40): who can do what, the 5-location limit, what members see, and the one-time move from
people / group sharing (locations.py)."""
import json
import os
import unittest

import _env
import store
import locations


def ws_put(user, cid, shopping):
    ws = store.get_workspace(cid)
    ws["shopping"] = shopping
    store.put_workspace(user, cid, ws, ws["rev"])


class Rules(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("admin", "admin pass", admin=True)
        for u in ("bob", "jim", "sam"):
            store.create_user(u, "password " + u)
        locations.migrate()   # a fresh install: nothing to move, just marks it done

    def test_everyone_has_a_home(self):
        ls = locations.list_for("bob")
        self.assertEqual(len(ls), 1)
        self.assertEqual(ls[0]["home"], "bob")
        self.assertEqual(ls[0]["owner"], "bob")
        self.assertFalse(ls[0]["canDelete"])
        with self.assertRaises(store.Denied):
            locations.update("bob", ls[0]["id"], {"leave": True})

    def test_limit_for_non_admins(self):
        for i in range(locations.LOC_MAX):
            locations.create("bob", {"name": f"Shop {i}"})
        with self.assertRaises(store.Denied):
            locations.create("bob", {"name": "One too many"})
        for i in range(locations.LOC_MAX + 1):   # admins have no limit
            locations.create("admin", {"name": f"Admin {i}"})
        # deleting one frees a slot
        lid = next(x["id"] for x in locations.list_for("bob") if x["name"] == "Shop 0")
        locations.delete("bob", lid)
        locations.create("bob", {"name": "Again"})

    def test_members_add_rename_bins_but_only_owner_removes(self):
        loc = locations.create("bob", {"name": "Bob's shop", "members": ["jim"]})
        lid = loc["id"]
        # any member: add people, rename, bins
        v = locations.update("jim", lid, {"members": ["bob", "jim", "sam"], "name": "The shop", "bins": [{"name": "Drawer 1"}]})
        self.assertEqual(v["members"], ["bob", "jim", "sam"])
        self.assertEqual(v["name"], "The shop")
        self.assertEqual(len(v["bins"]), 1)
        self.assertFalse(v["canRemove"])
        # but not take people out while bob owns it
        with self.assertRaises(store.Denied):
            locations.update("jim", lid, {"members": ["bob", "jim"]})
        with self.assertRaises(store.Denied):
            locations.delete("jim", lid)
        # the owner and admins can
        locations.update("bob", lid, {"members": ["bob", "jim"]})
        locations.update("admin", lid, {"members": ["bob"]})
        # strangers can't touch it
        with self.assertRaises(store.Denied):
            locations.update("sam", lid, {"name": "Mine now"})

    def test_ownerless_location(self):
        loc = locations.create("bob", {"name": "Storage unit", "members": ["jim"], "owned": False})
        self.assertIsNone(loc["owner"])
        lid = loc["id"]
        v = locations.update("jim", lid, {"members": ["jim"]})   # anyone in it can take people out
        self.assertEqual(v["members"], ["jim"])
        self.assertIsNone(locations.update("jim", lid, {"leave": True}))   # last one out: it's gone
        self.assertFalse(any(x["id"] == lid for x in locations.list_for("jim")))

    def test_bins_keep_ids(self):
        lid = locations.create("bob", {"name": "Shop"})["id"]
        b = locations.update("bob", lid, {"bins": [{"name": "A"}, {"name": "B"}]})["bins"]
        b2 = locations.update("bob", lid, {"bins": [{"id": b[1]["id"], "name": "B2"}, {"id": "made-up", "name": "C"}]})["bins"]
        self.assertEqual(b2[0]["id"], b[1]["id"])
        self.assertNotEqual(b2[1]["id"], "made-up")

    def test_tools_in_a_location_are_seen_by_members(self):
        lid = locations.create("bob", {"name": "Shop", "members": ["jim"]})["id"]
        store.put_toolbox("bob", {"tools": [{"id": "t1", "name": "Torque wrench", "loc": lid},
                                            {"id": "t2", "name": "Impact gun"}]}, 0)
        seen = {t["id"]: t for t in store.shared_tools("jim")}
        self.assertIn("t1", seen)
        self.assertEqual(seen["t1"]["at"], lid)
        self.assertNotIn("t2", seen)               # in bob's own garage, jim isn't in it
        self.assertEqual(store.shared_tools("sam"), [])
        # a member moves it to a bin, but can't take it to another location
        bid = locations.update("jim", lid, {"bins": [{"name": "Wall"}]})["bins"][0]["id"]
        self.assertEqual(locations.place_tool("jim", "bob", "t1", {"bin": bid})["bin"], bid)
        other = locations.create("jim", {"name": "Jim's shed"})["id"]
        with self.assertRaises(store.Denied):
            locations.place_tool("jim", "bob", "t1", {"loc": other})
        # bob's own garage: join it and t2 shows
        home = locations.home_of("bob")
        locations.update("bob", home, {"members": ["bob", "sam"]})
        self.assertIn("t2", {t["id"] for t in store.shared_tools("sam")})

    def test_delete_user_leaves_locations(self):
        lid = locations.create("bob", {"name": "Shop", "members": ["jim"]})["id"]
        store.delete_user("bob", "admin")
        loc = store._locations()["locations"][lid]
        self.assertEqual(loc["members"], ["jim"])
        self.assertIsNone(loc["owner"])
        self.assertFalse(any(x.get("home") == "bob" for x in store._locations()["locations"].values()))


class SpareParts(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("admin", "admin pass", admin=True)
        for u in ("bob", "jim"):
            store.create_user(u, "password " + u)
        locations.migrate()
        self.car = store.create_car("bob", {"name": "Fleetwood"})["id"]
        self.car2 = store.create_car("bob", {"name": "Roadmaster"})["id"]
        self.shop = locations.create("bob", {"name": "Shop", "members": ["jim"]})["id"]
        ws = store.get_workspace(self.car2)
        ws["history"] = [{"id": "h1", "title": "Oil filter PF-454 changed", "date": "2026-01-01"}]
        store.put_workspace("bob", self.car2, ws, ws["rev"])
        ws_put("bob", self.car, [
            {"id": "s1", "name": "Oil filter", "pn": "PF454", "status": "have", "kind": "part", "place": self.shop, "updated": _env.stamp(0)},
            {"id": "s2", "name": "Spark plugs", "status": "have", "kind": "part", "updated": _env.stamp(0)},
            {"id": "s3", "name": "Wrench", "status": "have", "kind": "tool", "updated": _env.stamp(0)}])

    def test_who_sees_what(self):
        mine = {x["id"]: x for x in locations.parts_for("bob")}
        self.assertEqual(mine["s1"]["state"], "spare")
        self.assertEqual(mine["s2"]["state"], "loose")   # bought, not put anywhere yet
        self.assertNotIn("s3", mine)                     # tools go to the toolbox
        self.assertEqual([f["car"] for f in mine["s1"]["alsoFits"]], [self.car2])   # same part number in the other car's history
        jims = {x["id"]: x for x in locations.parts_for("jim")}
        self.assertEqual(set(jims), {"s1"})              # kept in a location jim is in; no access to the car
        self.assertEqual(jims["s1"]["can"], "bin")
        self.assertEqual(jims["s1"]["alsoFits"], [])     # jim can't see bob's other car

    def test_patch_rules(self):
        bid = locations.update("bob", self.shop, {"bins": [{"name": "Shelf A"}]})["bins"][0]["id"]
        locations.patch_part("jim", self.car, "s1", {"bin": bid})
        with self.assertRaises(store.Denied):
            locations.patch_part("jim", self.car, "s1", {"fitted": "2026-12-01"})
        with self.assertRaises(ValueError):
            locations.patch_part("bob", self.car, "s1", {"bin": "nope"})
        locations.patch_part("bob", self.car, "s2", {"place": self.shop, "fits": [self.car2, "no-such-car"]})
        s2 = next(x for x in store.get_workspace(self.car)["shopping"] if x["id"] == "s2")
        self.assertEqual(s2["place"], self.shop)
        self.assertEqual(s2["fits"], [self.car2])
        jims = {x["id"] for x in locations.parts_for("jim")}
        self.assertEqual(jims, {"s1", "s2"})
        other = locations.create("jim", {"name": "Jim's"})["id"]
        with self.assertRaises(store.Denied):
            locations.patch_part("bob", self.car, "s2", {"place": other})   # not one of bob's locations


class BoughtTools(unittest.TestCase):
    """store.import_bought (the server copy of Toolbox.importBought): tools only, and the list's `place` becomes the tool's `loc`."""

    def setUp(self):
        _env.fresh_data()
        store.create_user("admin", "admin pass", admin=True)
        store.create_user("bob", "password bob")
        locations.migrate()
        self.car = store.create_car("bob", {"name": "Car"})
        self.shop = locations.create("bob", {"name": "Shop"})["id"]

    def test_place_and_parts(self):
        tb = store.get_toolbox("bob")
        shopping = [{"id": "a", "name": "Jack stands", "kind": "tool", "status": "have", "place": self.shop},
                    {"id": "b", "name": "Brake pads", "kind": "part", "status": "have", "owners": ["admin"]}]
        self.assertTrue(store.import_bought(tb, self.car, shopping, [], "bob"))
        got = {t["id"]: t for t in tb["tools"]}
        self.assertEqual(got[f"shop-{self.car['id']}-a"]["loc"], self.shop)
        self.assertNotIn(f"shop-{self.car['id']}-b", got)   # parts stay on the shopping list
        # moved in the toolbox: stays put until the list's place changes
        got[f"shop-{self.car['id']}-a"]["loc"] = ""
        self.assertFalse(store.import_bought(tb, self.car, shopping, [], "bob"))
        self.assertEqual(got[f"shop-{self.car['id']}-a"]["loc"], "")


class Migration(unittest.TestCase):
    """Old sharing → locations, without anyone losing sight of anything."""

    def setUp(self):
        _env.fresh_data()
        store.create_user("admin", "admin pass", admin=True)
        for u in ("bob", "jim", "sam", "tim"):
            store.create_user(u, "password " + u)
        self.group = store.create_group("bob", "The guys", ["jim", "sam"])["id"]
        tools = [
            {"id": "all", "name": "Seen by tim (whole toolbox)"},
            {"id": "grp", "name": "Group tool", "shares": [f"group:{self.group}"]},
            {"id": "ppl", "name": "Shared with sam", "shares": ["sam"]},
            {"id": "kept", "name": "Lives at jim's", "keptAt": "jim", "coowners": ["jim"]},
            {"id": "float", "name": "Floats", "keptAt": "floats", "coowners": ["sam"]},
            {"id": "mine", "name": "Private"},
            {"id": "part", "name": "Old co-owned part", "kind": "part", "coowners": ["jim"]},
        ]
        store.put_toolbox("bob", {"tools": tools, "shareAll": ["tim"]}, 0)
        self.car = store.create_car("bob", {"name": "Car"})["id"]
        ws_put("bob", self.car, [
            {"id": "p1", "name": "Belt", "status": "have", "kind": "part", "shelf": True, "loc": "Top shelf", "updated": _env.stamp(0)},
            {"id": "p2", "name": "Pads", "status": "have", "kind": "part", "owners": ["jim"], "keptAt": "jim", "updated": _env.stamp(0)},
            {"id": "p3", "name": "Not bought", "status": "need", "kind": "part", "updated": _env.stamp(0)}])
        self.before = {u: {(t["owner"], t["id"]) for t in store.shared_tools(u) if t.get("kind") != "part"} for u in ("jim", "sam", "tim")}
        self.assertTrue(locations.migrate())

    def test_runs_once(self):
        self.assertFalse(locations.migrate())

    def test_nobody_loses_sight(self):
        for u, had in self.before.items():
            now = {(t["owner"], t["id"]) for t in store.shared_tools(u)}
            self.assertTrue(had <= now, (u, had - now))

    def test_where_things_went(self):
        locs = store._locations()["locations"]
        tb = {t["id"]: t for t in store.get_toolbox("bob")["tools"]}
        home = locations.home_of("bob")
        self.assertIn("tim", locs[home]["members"])                     # shareAll people joined bob's garage
        self.assertEqual(store.get_toolbox("bob").get("shareAll"), [])
        self.assertEqual(locs[tb["grp"]["loc"]]["name"], "The guys")    # group → location
        self.assertEqual(sorted(locs[tb["grp"]["loc"]]["members"]), ["bob", "jim", "sam"])
        self.assertEqual(tb["grp"]["shares"], ["tim"])                  # the group share is covered; tim (whole toolbox) stays as "also shared"
        self.assertEqual(locs[tb["kept"]["loc"]].get("home"), "jim")   # kept at jim's → jim's garage
        fl = locs[tb["float"]["loc"]]
        self.assertIsNone(fl["owner"])                                  # floats → a location nobody owns
        self.assertEqual(sorted(fl["members"]), ["bob", "sam"])
        self.assertEqual(sorted(locs[tb["ppl"]["loc"]]["members"]), ["bob", "sam"])
        self.assertEqual(tb["mine"]["loc"], home)
        self.assertTrue(tb["part"].get("gone"))                         # parts live on the shopping list now
        shop = {s["id"]: s for s in store.get_workspace(self.car)["shopping"]}
        self.assertEqual(shop["p1"]["place"], home)
        self.assertEqual([b["name"] for b in locs[home]["bins"] if b["id"] == shop["p1"]["bin"]], ["Top shelf"])
        self.assertEqual(locs[shop["p2"]["place"]].get("home"), "jim")
        self.assertNotIn("place", shop["p3"])
        self.assertIn("p2", {x["id"] for x in locations.parts_for("jim")})

    def test_saved_file(self):
        with open(os.path.join(store.DATA, "locations.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["migrated"], 1)


if __name__ == "__main__":
    unittest.main()
