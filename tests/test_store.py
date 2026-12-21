"""Accounts, roles, cars and sharing, workspace merging / trash, the activity feed and invite links (store.py)."""
import time
import unittest

import _env
import store


class Accounts(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()

    def test_create_and_verify(self):
        store.create_user("Alice", "correct horse", admin=True)
        self.assertTrue(store.user_exists("alice"))
        self.assertTrue(store.verify("ALICE", "correct horse"))
        self.assertFalse(store.verify("alice", "wrong password"))
        self.assertFalse(store.verify("nobody", "correct horse"))
        with self.assertRaises(store.Denied):
            store.create_user("alice", "another password")

    def test_bad_names_and_passwords(self):
        for name in ("a", "-x", "has space", "x" * 40):
            with self.assertRaises(store.Denied):
                store.create_user(name, "long enough")
        with self.assertRaises(store.Denied):
            store.create_user("bob", "short")

    def test_roles_give_permissions(self):
        store.create_user("admin", "admin pass", admin=True)
        store.create_user("bob", "bob password")
        self.assertNotIn("fun.blackjack", store.permissions("bob"))
        store.set_roles("bob", ["blackjack"])
        self.assertIn("fun.blackjack", store.permissions("bob"))
        self.assertEqual(store.permissions("admin"), set(store.PERMISSIONS))
        with self.assertRaises(store.Denied):
            store.set_roles("bob", ["no-such-role"])

    def test_last_admin_stays(self):
        store.create_user("admin", "admin pass", admin=True)
        with self.assertRaises(store.Denied):
            store.set_admin("admin", False)


class CarsAndSharing(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        for u in ("owner", "friend", "viewer", "stranger"):
            store.create_user(u, "password " + u)
        self.car = store.create_car("owner", {"name": "Test car", "year": 1994, "make": "Cadillac", "model": "Fleetwood"})
        store.set_shares("owner", self.car["id"], [{"user": "friend", "role": "edit"}, {"user": "viewer", "role": "view"}])

    def test_access(self):
        cid = self.car["id"]
        self.assertEqual(store.require("owner", cid, "owner")[1], "owner")
        self.assertEqual(store.require("friend", cid, "edit")[1], "edit")
        self.assertEqual(store.require("viewer", cid, "view")[1], "view")
        with self.assertRaises(store.Denied):
            store.require("viewer", cid, "edit")
        with self.assertRaises(store.Denied):
            store.require("stranger", cid, "view")
        with self.assertRaises(store.Denied):
            store.set_shares("friend", cid, [])

    def test_share_with_unknown_user(self):
        with self.assertRaises(store.Denied):
            store.set_shares("owner", self.car["id"], [{"user": "ghost", "role": "edit"}])

    def test_view_only_cannot_save(self):
        with self.assertRaises(store.Denied):
            store.put_workspace("viewer", self.car["id"], {"notes": []}, 0)


def note(i, title, sec=0, **kw):
    return {"id": i, "title": title, "body": "", "created": _env.stamp(-3600), "updated": _env.stamp(sec), **kw}


class Workspace(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "password 1")
        store.create_user("friend", "password 2")
        self.cid = store.create_car("owner", {"name": "Car"})["id"]
        store.set_shares("owner", self.cid, [{"user": "friend", "role": "edit"}])

    def ws(self):
        return store.get_workspace(self.cid)

    def test_fast_path_and_merge(self):
        rev, merged = store.put_workspace("owner", self.cid, {"notes": [note("a", "A")]}, 0)
        self.assertEqual(rev, 1)
        self.assertIsNone(merged)
        # the friend saves from the old revision: both notes survive
        rev, merged = store.put_workspace("friend", self.cid, {"notes": [note("b", "B")]}, 0)
        self.assertEqual(rev, 2)
        self.assertEqual(sorted(n["id"] for n in merged["notes"]), ["a", "b"])

    def test_glovebox_and_quotes_merge(self):
        """request 45: the glovebox and the quote checker are collections like the others (merged, in the activity feed)"""
        g = dict(note("g1", "Radio code"), kind="radio", value="4831", secret=True)
        store.put_workspace("owner", self.cid, {"glovebox": [g]}, 0)
        _, merged = store.put_workspace("friend", self.cid, {"quotes": [dict(note("q1", "Dealer quote"), lines=[])]}, 0)
        self.assertEqual([x["value"] for x in merged["glovebox"]], ["4831"])
        self.assertEqual([x["id"] for x in merged["quotes"]], ["q1"])
        kinds = {e["kind"] for e in store.get_activity(self.cid)}
        self.assertTrue({"glovebox", "quotes"} <= kinds, kinds)

    def test_orders_merge(self):
        """request 52: RockAuto orders are a collection too (merged, in the activity feed, titled by order number)"""
        o = dict(note("o1", "RockAuto order #312345678"), number="312345678", status="ordered",
                 items=[{"id": "l1", "brand": "MOOG", "pn": "K6145", "name": "Ball Joint", "qty": 2, "price": "$18.79", "shop": "s9"}])
        store.put_workspace("owner", self.cid, {"orders": [o]}, 0)
        _, merged = store.put_workspace("friend", self.cid, {"notes": [note("n1", "Pads")]}, 0)
        self.assertEqual([x["number"] for x in merged["orders"]], ["312345678"])
        self.assertEqual(merged["orders"][0]["items"][0]["shop"], "s9")
        acts = [e for e in store.get_activity(self.cid) if e["kind"] == "orders"]
        self.assertEqual(acts[0]["title"], "RockAuto order #312345678")

    def test_newest_edit_wins(self):
        store.put_workspace("owner", self.cid, {"notes": [note("a", "new", 5)]}, 0)
        _, merged = store.put_workspace("friend", self.cid, {"notes": [note("a", "old", -5)]}, 0)
        self.assertEqual(merged["notes"][0]["title"], "new")

    def test_tombstone_removes_and_newer_save_restores(self):
        store.put_workspace("owner", self.cid, {"notes": [note("a", "A", -10)]}, 0)
        store.put_workspace("owner", self.cid, {"notes": [], "deleted": {"a": _env.stamp(-5)}}, 1)
        # a stale copy of the note (older than its tombstone) doesn't bring it back
        _, merged = store.put_workspace("friend", self.cid, {"notes": [note("a", "A", -10)]}, 1)
        self.assertEqual(merged["notes"], [])
        # restored from the trash (saved after the tombstone): it's back and the tombstone is gone
        _, merged = store.put_workspace("friend", self.cid, {"notes": [note("a", "A", 0)]}, 1)
        self.assertEqual([n["id"] for n in merged["notes"]], ["a"])
        self.assertNotIn("a", merged["deleted"])

    def test_undelete_on_fast_path(self):
        store.put_workspace("owner", self.cid, {"notes": [], "deleted": {"a": _env.stamp(-5)}}, 0)
        store.put_workspace("owner", self.cid, {"notes": [note("a", "A", 0)], "deleted": {"a": _env.stamp(-5)}}, 1)
        self.assertNotIn("a", self.ws()["deleted"])


class Activity(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "password 1")
        store.create_user("friend", "password 2")
        self.cid = store.create_car("owner", {"name": "Car"})["id"]
        store.set_shares("owner", self.cid, [{"user": "friend", "role": "edit"}])
        self.rev = 0

    def save(self, user, doc):
        self.rev, _ = store.put_workspace(user, self.cid, doc, self.rev)

    def test_feed(self):
        ck = {"id": "c1", "title": "Brake job", "items": [{"id": "s1", "text": "Jack up", "done": False}], "updated": _env.stamp(-30)}
        self.save("owner", {"notes": [note("a", "Oil")], "checklists": [ck]})
        self.save("owner", {"notes": [note("a", "Oil type", 1)], "checklists": [ck]})   # quick second edit: merged into "added"
        done = dict(ck, items=[{"id": "s1", "text": "Jack up", "done": True}], updated=_env.stamp(2))
        self.save("friend", {"notes": [note("a", "Oil type", 1)], "checklists": [done]})
        trash = [{"id": "t-a", "kind": "notes", "rec": note("a", "Oil type", 1), "at": _env.stamp(3)}]
        self.save("friend", {"notes": [], "checklists": [done], "trash": trash, "deleted": {"a": _env.stamp(3)}})
        self.save("owner", {"notes": [note("a", "Oil type", 9)], "checklists": [done], "trash": trash})
        feed = store.get_activity(self.cid)
        got = [(e["user"], e["kind"], e["action"]) for e in reversed(feed)]
        self.assertEqual(got, [("owner", "notes", "added"), ("owner", "checklists", "added"), ("friend", "checklists", "changed"),
                               ("friend", "notes", "deleted"), ("owner", "notes", "restored")])
        first = feed[-1]
        self.assertEqual((first["title"], first["n"]), ("Oil type", 2))
        self.assertEqual(feed[2]["detail"], "1 of 1 steps done")
        self.assertNotIn("t", first)

    def test_capped(self):
        old = store.ACTIVITY_MAX
        store.ACTIVITY_MAX = 5
        try:
            for i in range(8):
                self.save("owner", {"notes": [note(f"n{j}", f"N{j}") for j in range(i + 1)]})
            self.assertEqual(len(store.get_activity(self.cid)), 5)
        finally:
            store.ACTIVITY_MAX = old

    def test_unchanged_save_logs_nothing(self):
        doc = {"notes": [note("a", "A")]}
        self.save("owner", doc)
        self.save("owner", doc)
        self.assertEqual(len(store.get_activity(self.cid)), 1)


class NoteHistory(unittest.TestCase):
    """Note history (request 54): a version per person per sitting, Restore keeps what it replaced, gone notes lose theirs."""
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "password 1")
        store.create_user("friend", "password 2")
        self.cid = store.create_car("owner", {"name": "Car"})["id"]
        store.set_shares("owner", self.cid, [{"user": "friend", "role": "edit"}])

    def rec(self, user, old, new, t):
        store.record_note_versions(self.cid, user, {"notes": old}, {"notes": new}, t=t)

    def test_sittings_and_restore(self):
        n = lambda body, title="Bleed": {"id": "n1", "title": title, "body": body}
        self.rec("owner", [n("RR LR")], [n("RR LR RF")], 1000)          # first change keeps the note as it was before, too
        self.rec("owner", [n("RR LR RF")], [n("RR LR RF LF")], 1100)    # same sitting: the last version follows
        vs = store.note_history(self.cid, "n1")
        self.assertEqual([v["user"] for v in vs], ["owner", ""])
        self.assertEqual(store.note_version(self.cid, "n1", vs[0]["id"])["body"], "RR LR RF LF")
        self.rec("friend", [n("RR LR RF LF")], [n("just RR")], 1200)     # someone else: a new version
        self.rec("friend", [n("just RR")], [n("RR LR RF LF")], 1250)     # a Restore in the same sitting keeps "just RR"
        bodies = [store.note_version(self.cid, "n1", v["id"])["body"] for v in store.note_history(self.cid, "n1")]
        self.assertEqual(bodies, ["RR LR RF LF", "just RR", "RR LR RF LF", "RR LR"])
        self.rec("owner", [n("RR LR RF LF")], [n("x")], 1200 + store.NOTE_HIST_MERGE * 2)
        self.assertEqual(len(store.note_history(self.cid, "n1")), 5)
        with self.assertRaises(KeyError):
            store.note_version(self.cid, "n1", "000000000000")

    def test_through_saves_and_cleanup(self):
        rev, _ = store.put_workspace("owner", self.cid, {"notes": [{"id": "a", "title": "A", "body": "one"}, {"id": "b", "title": "B", "body": "x"}]}, 0)
        rev, _ = store.put_workspace("owner", self.cid, {"notes": [{"id": "a", "title": "A", "body": "two"}, {"id": "b", "title": "B", "body": "x"}]}, rev)
        self.assertEqual(store.note_history(self.cid, "a")[0]["words"], 1)
        self.assertEqual(len(store.note_history(self.cid, "b")), 1)
        trash = [{"id": "t-a", "kind": "notes", "rec": {"id": "a", "title": "A", "body": "two"}}]
        rev, _ = store.put_workspace("owner", self.cid, {"notes": [{"id": "b", "title": "B", "body": "y"}], "trash": trash}, rev)
        self.assertTrue(store.note_history(self.cid, "a"), "kept while the note is in the trash")
        rev, _ = store.put_workspace("owner", self.cid, {"notes": [{"id": "b", "title": "B", "body": "z"}], "trash": []}, rev)
        self.assertEqual(store.note_history(self.cid, "a"), [], "gone with the note")
        for i in range(store.NOTE_HIST_MAX + 5):
            self.rec("owner" if i % 2 else "friend", [{"id": "b", "title": "B", "body": str(i)}], [{"id": "b", "title": "B", "body": str(i + 1)}], 10_000 + i)
        self.assertEqual(len(store.note_history(self.cid, "b")), store.NOTE_HIST_MAX)


class FuelAndSpecs(unittest.TestCase):
    """Owner request 38: the fuel log is a merged collection like the others, fill-ups show in the activity feed, specs live on the car."""
    def setUp(self):
        _env.fresh_data()
        store.create_user("owner", "password 1")
        store.create_user("friend", "password 2")
        self.cid = store.create_car("owner", {"name": "Car"})["id"]
        store.set_shares("owner", self.cid, [{"user": "friend", "role": "edit"}])

    def fill(self, i, gallons, mileage, sec=0):
        t = _env.stamp(sec)
        return {"id": i, "date": "2026-12-01", "gallons": gallons, "mileage": mileage, "full": True, "created": t, "updated": t}

    def test_fuel_merges_and_tombstones(self):
        store.put_workspace("owner", self.cid, {"fuel": [self.fill("f1", "12.5", "142850", -10)]}, 0)
        _, merged = store.put_workspace("friend", self.cid, {"fuel": [self.fill("f2", "11", "143100")]}, 0)
        self.assertEqual(sorted(f["id"] for f in merged["fuel"]), ["f1", "f2"])
        store.put_workspace("owner", self.cid, {"fuel": [self.fill("f2", "11", "143100")], "deleted": {"f1": _env.stamp(-5)}}, 2)
        # a stale copy of the deleted fill-up doesn't bring it back
        _, merged = store.put_workspace("friend", self.cid, {"fuel": [self.fill("f1", "12.5", "142850", -10), self.fill("f2", "11", "143100")]}, 2)
        self.assertEqual([f["id"] for f in merged["fuel"]], ["f2"])

    def test_fill_up_in_activity(self):
        store.put_workspace("owner", self.cid, {"fuel": [self.fill("f1", "12.5", "142850")]}, 0)
        e = store.get_activity(self.cid)[0]
        self.assertEqual((e["kind"], e["action"], e["title"]), ("fuel", "added", "Fill-up 12.5 gal at 142850 mi"))

    def test_specs_kept_on_car(self):
        specs = {"oil": {"v": "5 qt 5W-30", "src": {"m": "v8", "p": 1234, "title": "Capacities"}}, "c-ab12": {"v": "36 in", "label": "Wiper"}}
        store.update_car("owner", self.cid, {"specs": specs})
        self.assertEqual(store.load_car(self.cid)["specs"], specs)


class Invites(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("admin", "admin password", admin=True)

    def test_invite_makes_one_account(self):
        token, inv = store.create_invite("admin", ["blackjack"], 7, "for Sam")
        self.assertEqual(inv["note"], "for Sam")
        with open(store.p("accounts.json"), encoding="utf-8") as f:
            self.assertNotIn(token, f.read())   # only the hash is stored
        self.assertEqual(store.invite_info(token)["by"], "admin")
        name = store.accept_invite(token, "Sam", "sam password", "Sam S.")
        self.assertEqual(name, "sam")
        self.assertTrue(store.verify("sam", "sam password"))
        self.assertIn("fun.blackjack", store.permissions("sam"))
        self.assertEqual(store.list_invites()[0]["usedBy"], "sam")
        with self.assertRaises(store.Denied):
            store.accept_invite(token, "other", "other password")
        with self.assertRaises(store.Denied):
            store.invite_info(token)

    def test_bad_name_keeps_the_link(self):
        token, _ = store.create_invite("admin")
        with self.assertRaises(store.Denied):
            store.accept_invite(token, "admin", "taken name!")   # name taken
        store.accept_invite(token, "newbie", "newbie password")

    def test_expired_and_withdrawn(self):
        token, inv = store.create_invite("admin", days=1)
        acc = store._accounts()
        next(iter(acc["invites"].values()))["expires"] = time.time() - 1
        store.write_json(store.p("accounts.json"), acc)
        with self.assertRaises(store.Denied):
            store.accept_invite(token, "late", "late password")
        token2, inv2 = store.create_invite("admin")
        store.revoke_invite(inv2["id"])
        with self.assertRaises(store.Denied):
            store.invite_info(token2)
        with self.assertRaises(store.Denied):
            store.create_invite("admin", ["no-such-role"])

    def test_garbage_tokens(self):
        for t in ("", None, "x" * 500, "../../etc"):
            with self.assertRaises(store.Denied):
                store.invite_info(t)

class Presence(unittest.TestCase):
    """request 50: who is on Peeg now (memory) and each person's last edit (data/presence.json)"""

    def test_online_and_last_edit(self):
        import store
        store.forget_presence("pr-a")
        self.assertEqual(store.presence("pr-a"), {"online": False, "lastActive": None, "lastEdit": None})
        store.note_seen("pr-a")
        self.assertTrue(store.presence("pr-a")["online"])
        store._active["pr-a"] -= store.ONLINE_SECS + 1
        self.assertFalse(store.presence("pr-a")["online"])
        store.note_edit("pr-a", "nosuchcar")
        e = store.presence("pr-a")["lastEdit"]
        self.assertEqual((e["car"], e["carName"]), ("nosuchcar", None))
        store.flush_presence()
        self.assertIn("pr-a", store.read_json(store.p("presence.json"), {}))
        store.forget_presence("pr-a")
        self.assertIsNone(store.presence("pr-a")["lastEdit"])
        self.assertNotIn("pr-a", store.read_json(store.p("presence.json"), {}))


if __name__ == "__main__":
    unittest.main()
