"""Discord reminders (owner request 41, notify.py): the Ed25519 check, when maintenance counts as due, who gets what through a
stand-in Discord (DM, a thread per person, no repeats, weekly repeat, snooze), the buttons (signature, Snooze, Mark done → history)
and Link Discord. Fuel threads (request 42): the car buttons, the fill-up form, MPG, Undo. Request 43: reminders per item (the
confirmation, Example) and patch notes in #peeg_patches. Request 44: a shared thread per car. Request 55: the mileage check-in
and refusing readings that can't be right."""
import json
import os
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import _env
import store
import ed25519
import notify

SECRET = bytes(range(32))
PUBLIC = ed25519.public_key(SECRET)
FRANK = "111111111111111111"
BOB = "222222222222222222"


class FakeDiscord(BaseHTTPRequestHandler):
    """Just enough of Discord's API. Every request lands in `calls`; `dead` threads answer 404 Unknown Channel."""
    calls, dead, archived, n, channels = [], set(), set(), [0], [{"id": "888", "name": "peeg_patches", "type": 0}]

    def log_message(self, *a):
        pass

    def answer(self, obj, code=200):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_any(self):
        n = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(n) if n else b""
        body = json.loads(raw) if raw and self.headers.get("Content-Type", "").startswith("application/json") else raw.decode()
        path = self.path.replace("/api/v10", "", 1)
        FakeDiscord.calls.append((self.command, path, self.headers.get("Authorization", ""), body))
        m, auth = self.command, self.headers.get("Authorization", "")
        if not auth.startswith(("Bot ", "Bearer ")) and not path.startswith("/oauth2/"):
            return self.answer({"message": "401: Unauthorized", "code": 0}, 401)
        if m == "POST" and path == "/users/@me/channels":
            return self.answer({"id": "900", "type": 1})
        if m == "POST" and path.endswith("/threads"):
            FakeDiscord.n[0] += 1
            return self.answer({"id": f"70{FakeDiscord.n[0]}", "type": 12})
        if m in ("PUT", "DELETE") and "/thread-members/" in path:
            return self.answer({}, 200)
        if m == "POST" and path.endswith("/messages"):
            ch = path.split("/")[2]
            if ch in FakeDiscord.dead:
                return self.answer({"message": "Unknown Channel", "code": 10003}, 404)
            return self.answer({"id": f"m{len(FakeDiscord.calls)}", "channel_id": ch})
        if m == "PATCH" and "/messages/" in path:
            ch = path.split("/")[2]
            if ch in FakeDiscord.dead:
                return self.answer({"message": "Unknown Message", "code": 10008}, 404)
            return self.answer({"id": path.split("/")[4], "channel_id": ch})
        if m == "PATCH" and path.startswith("/channels/"):
            return self.answer({"id": path.split("/")[2], "type": 12})
        if m == "GET" and path.startswith("/channels/"):
            if path.split("/")[2] in FakeDiscord.dead:
                return self.answer({"message": "Unknown Channel", "code": 10003}, 404)
            if path.split("/")[2] in FakeDiscord.archived:
                return self.answer({"id": path.split("/")[2], "type": 12, "thread_metadata": {"archived": True}})
            return self.answer({"id": path.split("/")[2], "type": 0, "guild_id": "5", "name": "maintenance-alerts"})
        if m == "GET" and path == "/users/@me/guilds":
            return self.answer([{"id": "5", "name": "Garage"}])
        if m == "GET" and path == "/guilds/5/channels":
            return self.answer([{"id": "555", "name": "maintenance-alerts", "type": 0}] + FakeDiscord.channels)
        if m == "GET" and path == "/users/@me":
            if auth.startswith("Bearer "):
                return self.answer({"id": FRANK, "username": "frank", "global_name": "Frank"})
            return self.answer({"id": "2", "username": "PeegBot"})
        if m == "POST" and path == "/oauth2/token":
            return self.answer({"access_token": "at-1", "token_type": "Bearer"})
        if m == "POST" and path == "/oauth2/token/revoke":
            return self.answer({})
        return self.answer({"message": "nope"}, 404)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = handle_any


def setUpModule():
    global SRV
    SRV = ThreadingHTTPServer(("127.0.0.1", 0), FakeDiscord)
    threading.Thread(target=SRV.serve_forever, daemon=True).start()
    os.environ.update({"GARAGE_DISCORD_API": f"http://127.0.0.1:{SRV.server_address[1]}/api/v10", "GARAGE_DISCORD_TOKEN": "bot-token",
                       "GARAGE_DISCORD_APP_ID": "42", "GARAGE_DISCORD_CLIENT_SECRET": "shh", "GARAGE_DISCORD_PUBLIC_KEY": PUBLIC.hex()})


def tearDownModule():
    SRV.shutdown()
    for k in ("API", "TOKEN", "APP_ID", "CLIENT_SECRET", "PUBLIC_KEY"):
        os.environ.pop("GARAGE_DISCORD_" + k, None)


def day(n):
    return (datetime.now() + timedelta(days=n)).date().isoformat()


class Crypto(unittest.TestCase):
    def test_rfc8032_vectors(self):
        for sk, pk, msg, sig in [
            ("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
             "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
            ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb", "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
             "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00")]:
            sk, pk, msg, sig = map(bytes.fromhex, (sk, pk, msg, sig))
            self.assertEqual(ed25519.public_key(sk), pk)
            self.assertEqual(ed25519.sign(sk, msg), sig)
            self.assertTrue(ed25519.verify(pk, msg, sig))
            self.assertFalse(ed25519.verify(pk, msg + b"x", sig))
            self.assertFalse(ed25519.verify(pk, msg, sig[:-1] + bytes([sig[-1] ^ 1])))


class Due(unittest.TestCase):
    def st(self, item, history=(), mileage=""):
        return notify.status(dict({"id": "s1"}, **item), {"history": list(history)}, {"mileage": mileage})

    def test_states(self):
        self.assertEqual(self.st({"miles": 3000})["st"], "unknown")   # never done
        self.assertEqual(self.st({"miles": 3000, "start": {"date": "", "mileage": 100000}}, mileage="101000")["st"], "ok")
        self.assertEqual(self.st({"miles": 3000, "start": {"date": "", "mileage": 100000}}, mileage="102800")["st"], "soon")   # 200 left ≤ 300
        s = self.st({"miles": 3000, "start": {"date": "", "mileage": 100000}}, mileage="103,412")
        self.assertEqual((s["st"], s["leftMi"]), ("overdue", -412))
        self.assertIn("412 mi over", notify.due_text(s))
        # miles to go but the date has passed: only the late part is said (same as dueText in ui/maint.js)
        s = self.st({"miles": 30000, "months": 24, "start": {"date": day(-1065), "mileage": 80000}}, mileage="103412")
        self.assertEqual((s["st"], notify.due_text(s)), ("overdue", f"{-s['leftDays']} days late"))
        s = self.st({"miles": 30000, "months": 24, "start": {"date": day(-30), "mileage": 80000}}, mileage="90000")
        self.assertEqual(notify.due_text(s), "in 20,000 mi or in 23 months")
        self.assertEqual(self.st({"months": 6, "start": {"date": day(-200), "mileage": ""}})["st"], "overdue")
        self.assertEqual(self.st({"months": 6, "start": {"date": day(-170), "mileage": ""}})["st"], "soon")
        # the newest done history entry that counts for it wins over the start
        h = [{"id": "e1", "status": "done", "sched": ["s1"], "date": day(-10), "mileage": "103000", "created": "a"},
             {"id": "e0", "status": "done", "sched": ["s1"], "date": day(-400), "mileage": "90000", "created": "b"},
             {"id": "e2", "status": "planned", "sched": ["s1"], "date": day(-1), "mileage": "103400", "created": "c"}]
        s = self.st({"miles": 3000, "months": 6, "start": {"date": day(-500), "mileage": 1}}, h, mileage="103412")
        self.assertEqual((s["st"], s["last"]["entry"]), ("ok", "e1"))

    def test_seasonal_tires(self):
        """request 51: winter / summer tires go by the switch dates and which set is on (same as seasonStatus in ui/maint.js)"""
        from datetime import datetime
        sea = {"winter": "11-01", "summer": "04-15"}
        st = lambda on, now, hist=(): notify.status({"id": "s1", "season": dict(sea, on=on, at="2026-01-01" if on else None)}, {"history": list(hist)}, {}, now)
        s = st(None, datetime(2026, 12, 15, 9))
        self.assertEqual((s["st"], notify.due_text(s)), ("unknown", "Pick which set is on"))
        s = st("winter", datetime(2026, 12, 15, 9))   # winter set on in December: next is summer, Apr 15
        self.assertEqual((s["st"], s["put"], s["dueDate"]), ("ok", "summer", "2027-04-15"))
        self.assertEqual(notify.due_text(s), "Summer tires in 4 months")
        s = st("summer", datetime(2026, 12, 15, 9))   # summer set still on in December: late since Nov 1
        self.assertEqual((s["st"], s["put"], s["dueDate"], s["leftDays"]), ("overdue", "winter", "2026-11-01", -44))
        self.assertEqual(notify.due_text(s), "Winter tires 44 days late")
        s = st("summer", datetime(2026, 10, 20, 9))   # 12 days before the winter date
        self.assertEqual((s["st"], notify.due_text(s)), ("soon", "Winter tires in 12 days"))
        # a logged switch newer than the hand pick decides which set is on
        h = [{"id": "e1", "status": "done", "sched": ["s1"], "date": "2026-11-03", "tires": "winter", "created": "2026-11-03T18:00:00.000Z"}]
        s = st("summer", datetime(2026, 12, 15, 9), h)
        self.assertEqual((s["on"], s["st"], s["last"]["entry"]), ("winter", "ok", "e1"))
        self.assertEqual(notify._every({"season": sea}), "Twice a year")
        self.assertEqual(notify._md("02-30", "winter"), "11-01")

    def test_months_like_javascript(self):
        from datetime import date
        self.assertEqual(notify._add_months(date(2026, 1, 31), 1), date(2026, 3, 3))
        self.assertEqual(notify._add_months(date(2026, 11, 15), 3), date(2027, 2, 15))


class Reminders(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        FakeDiscord.calls.clear()
        FakeDiscord.dead.clear()
        FakeDiscord.n[0] = 0
        store.create_user("frank", "password frank", admin=True)
        store.create_user("bob", "password bob")
        self.car = store.create_car("frank", {"year": 1994, "make": "Cadillac", "model": "Fleetwood", "name": "1994 Cadillac Fleetwood", "mileage": "103412"})["id"]
        ws = store.get_workspace(self.car)
        ws["schedule"] = [{"id": "oil", "title": "Oil change", "miles": 3000, "months": "", "start": {"date": "", "mileage": 100000}},
                          {"id": "air", "title": "Air filter", "miles": 15000, "months": "", "start": {"date": "", "mileage": 100000}}]
        store.put_workspace("frank", self.car, ws, ws["rev"])
        self.link("frank", "dm")

    def link(self, user, mode, did=FRANK):
        with store._lock:
            d = notify._data()
            d["users"][user] = {"id": did, "name": user, "mode": mode, "cars": None}
            notify._save(d)

    def sends(self):
        return [c for c in FakeDiscord.calls if c[0] == "POST" and c[1].endswith("/messages")]

    def test_dm_once_then_weekly(self):
        self.assertEqual(notify.run()["sent"], 1)   # the oil change is overdue, the air filter isn't due
        (m, path, auth, body), = self.sends()
        self.assertEqual((path, auth), ("/channels/900/messages", "Bot bot-token"))
        self.assertIn("Oil change is overdue on the 1994 Cadillac Fleetwood", body["content"])
        self.assertEqual(body["allowed_mentions"], {"parse": []})   # no ping in a DM
        ids = [b["custom_id"] for b in body["components"][0]["components"] if "custom_id" in b]
        self.assertEqual(ids, [f"pg:d:{self.car}:oil", f"pg:s:{self.car}:oil"])
        self.assertEqual(notify.run()["sent"], 0)   # nothing new
        with store._lock:   # a week later it says it again
            d = notify._data()
            d["sent"][f"frank|{self.car}|oil"]["at"] -= notify.WEEK + 1
            notify._save(d)
        self.assertEqual(notify.run()["sent"], 1)

    def test_thread_per_person_and_remade_when_deleted(self):
        with store._lock:
            d = notify._data()
            d["config"]["channel"] = "555"
            notify._save(d)
        self.link("frank", "thread")
        notify.run()
        made = [c for c in FakeDiscord.calls if c[1] == "/channels/555/threads"]
        self.assertEqual(len(made), 1)
        self.assertEqual(made[0][3]["type"], 12)   # a private thread
        self.assertTrue(any(c[0] == "PUT" and c[1] == f"/channels/701/thread-members/{FRANK}" for c in FakeDiscord.calls))
        body = self.sends()[-1][3]
        self.assertTrue(body["content"].startswith(f"<@{FRANK}> "))
        self.assertEqual(body["allowed_mentions"], {"users": [FRANK]})
        self.assertEqual(notify._data()["users"]["frank"]["thread"], "701")
        FakeDiscord.dead.add("701")   # somebody deleted the thread
        notify.test("frank")
        self.assertEqual(notify._data()["users"]["frank"]["thread"], "702")

    def test_only_items_you_ticked_on_cars_you_can_open(self):
        self.link("bob", "dm", did="222222222222222222")   # bob can't open frank's car
        with store._lock:
            d = notify._data()
            d["users"]["bob"]["cars"] = [self.car]
            notify._save(d)
        self.assertEqual(notify.me("bob")["watch"], [])
        with self.assertRaises(store.Denied):
            notify.set_watch("bob", self.car, {"item": "oil", "on": True})
        FakeDiscord.calls.clear()
        notify.run()
        self.assertEqual(len(self.sends()), 1)   # frank's only
        self.assertEqual(notify._data()["users"]["frank"]["watch"], {self.car: ["oil", "air"]})   # made from his old car choice
        notify.set_watch("frank", self.car, {"item": "oil", "on": False})
        FakeDiscord.calls.clear()
        notify.run()
        self.assertEqual(self.sends(), [])
        self.assertNotIn(f"frank|{self.car}|oil", notify._data()["sent"])   # so ticking it again starts afresh

    # ---- per item (request 43)
    def test_ticking_an_item_sends_a_confirmation(self):
        notify.set_watch("frank", self.car, {"all": False})
        self.assertEqual(notify.watch_view("frank", self.car)["on"], [])
        FakeDiscord.calls.clear()
        r = notify.set_watch("frank", self.car, {"item": "oil", "on": True})
        self.assertEqual((r["on"], r["sent"], r["error"]), (["oil"], True, None))
        (m, path, auth, body), = self.sends()
        self.assertIn("**Oil change** (every 3,000 mi) on the 1994 Cadillac Fleetwood", body["content"])
        self.assertIn("overdue right now (412 mi over)", body["content"])
        r = notify.set_watch("frank", self.car, {"item": "oil", "on": True})   # already on: no second confirmation
        self.assertFalse(r["sent"])
        self.assertEqual(len(self.sends()), 1)
        # an item the app hasn't saved yet: the form's values go along
        r = notify.set_watch("frank", self.car, {"item": "new-1", "on": True, "draft": {"title": "Wiper blades", "months": 12}})
        self.assertEqual(r["on"], ["oil", "new-1"])
        self.assertIn("**Wiper blades** (every 12 mo)", self.sends()[-1][3]["content"])
        self.assertIn("hasn't been logged yet", self.sends()[-1][3]["content"])
        # All: one message for the ones that were off
        notify.set_watch("frank", self.car, {"all": True})
        self.assertIn("**Air filter**", self.sends()[-1][3]["content"])
        self.assertEqual(notify.watch_view("frank", self.car)["on"], ["oil", "air"])   # new-1 isn't saved, so it went
        # off: nothing is sent, but the tick is kept
        with store._lock:
            d = notify._data()
            d["users"]["frank"]["mode"] = "off"
            notify._save(d)
        FakeDiscord.calls.clear()
        r = notify.set_watch("frank", self.car, {"item": "oil", "on": False})
        r = notify.set_watch("frank", self.car, {"item": "oil", "on": True})
        self.assertEqual((r["sent"], self.sends()), (False, []))

    # ---- a shared thread per car (request 44)
    def shared_setup(self):
        with store._lock:
            d = notify._data()
            d["config"]["channel"] = "555"
            notify._save(d)
        store.set_shares("frank", self.car, [{"user": "bob", "role": "edit"}])
        self.link("bob", "dm", did=BOB)
        notify.set_watch("bob", self.car, {"item": "oil", "on": True})   # frank has both items (his old car choice)
        FakeDiscord.calls.clear()

    def test_shared_thread_tags_whoever_has_the_bell_on(self):
        self.shared_setup()
        v = notify.watch_view("bob", self.car)["shared"]
        self.assertEqual((v["on"], v["can"], [x["user"] for x in v["people"] if x["on"]]), (False, True, ["frank", "bob"]))
        r = notify.set_shared("bob", self.car, True)
        self.assertEqual((r["on"], r["sent"], r["error"]), (True, True, None))
        made = [c for c in FakeDiscord.calls if c[1] == "/channels/555/threads"]
        self.assertEqual((len(made), made[0][3]["type"], made[0][3]["name"]), (1, 12, "1994 Cadillac Fleetwood · maintenance"))
        added = {c[1].rsplit("/", 1)[1] for c in FakeDiscord.calls if c[0] == "PUT" and "/thread-members/" in c[1]}
        self.assertEqual(added, {FRANK, BOB})
        hello = self.sends()[-1]
        self.assertEqual(hello[1], "/channels/701/messages")
        self.assertTrue(hello[3]["content"].startswith(f"<@{FRANK}> <@{BOB}> This is the shared maintenance thread"))
        self.assertEqual(hello[3]["allowed_mentions"], {"users": [FRANK, BOB]})
        # the overdue oil change: one message in the thread tagging both; no DMs
        FakeDiscord.calls.clear()
        self.assertEqual(notify.run()["sent"], 1)
        (m, path, auth, body), = self.sends()
        self.assertEqual(path, "/channels/701/messages")
        self.assertTrue(body["content"].startswith(f"<@{FRANK}> <@{BOB}> Oil change is overdue"))
        self.assertEqual(body["allowed_mentions"], {"users": [FRANK, BOB]})
        ids = [b["custom_id"] for b in body["components"][0]["components"] if "custom_id" in b]
        self.assertEqual(ids, [f"pg:d:{self.car}:oil", f"pg:z:{self.car}:oil"])
        self.assertEqual(notify.run()["sent"], 0)   # once
        # bob's bell off: frank alone gets tagged the next time
        notify.set_watch("bob", self.car, {"item": "oil", "on": False})
        with store._lock:
            d = notify._data()
            d["sent"][f"@{self.car}|oil"]["at"] -= notify.WEEK + 1
            notify._save(d)
        FakeDiscord.calls.clear()
        notify.run()
        self.assertTrue(self.sends()[-1][3]["content"].startswith(f"<@{FRANK}> Oil change"))
        # bob's ticks still go to the shared thread (the confirmation too)
        FakeDiscord.calls.clear()
        r = notify.set_watch("bob", self.car, {"item": "air", "on": True})
        self.assertTrue(r["sent"])
        self.assertEqual(self.sends()[-1][1], "/channels/701/messages")
        self.assertTrue(self.sends()[-1][3]["content"].startswith(f"<@{BOB}> Reminders on"))
        self.assertEqual(notify.example("frank", self.car, {"item": "air"})["where"], "the car's shared thread")

    def test_shared_snooze_people_and_off(self):
        self.shared_setup()
        notify.set_shared("frank", self.car, True)
        notify.run()
        # Snooze in the shared thread is for everybody; a view-only person can't
        store.set_shares("frank", self.car, [{"user": "bob", "role": "view"}])
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:z:{self.car}:oil"}, "user": {"id": BOB}})
        self.assertIn("only view", a["data"]["content"])
        with self.assertRaises(store.Denied):
            notify.set_shared("bob", self.car, False)
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:z:{self.car}:oil"}, "user": {"id": FRANK}})
        self.assertIn("Snoozed until", a["data"]["content"])
        self.assertIn(f"@{self.car}|oil", notify._data()["snooze"])
        # bob is taken off the car: out of the thread at the next check
        store.set_shares("frank", self.car, [])
        FakeDiscord.calls.clear()
        notify.run()
        self.assertTrue(any(c[0] == "DELETE" and c[1] == f"/channels/701/thread-members/{BOB}" for c in FakeDiscord.calls))
        self.assertEqual(notify._data()["cars"][self.car]["members"], [FRANK])
        # off: a note, the thread archived, and reminders go back to frank's DM
        FakeDiscord.calls.clear()
        r = notify.set_shared("frank", self.car, False)
        self.assertTrue(r["sent"])
        self.assertIn("turned the shared thread off", self.sends()[-1][3]["content"])
        self.assertTrue(any(c[0] == "PATCH" and c[1] == "/channels/701" and c[3] == {"archived": True} for c in FakeDiscord.calls))
        with store._lock:
            d = notify._data()
            d["snooze"].clear()
            notify._save(d)
        FakeDiscord.calls.clear()
        self.assertEqual(notify.run()["sent"], 1)
        self.assertEqual(self.sends()[-1][1], "/channels/900/messages")
        # on again: the same thread is used
        FakeDiscord.calls.clear()
        notify.set_shared("frank", self.car, True)
        self.assertFalse([c for c in FakeDiscord.calls if c[1] == "/channels/555/threads"])
        self.assertEqual(self.sends()[-1][1], "/channels/701/messages")

    def test_shared_needs_channel_and_link(self):
        store.set_shares("frank", self.car, [{"user": "bob", "role": "edit"}])
        with self.assertRaises(ValueError):   # no alerts channel yet
            notify.set_shared("frank", self.car, True)
        with store._lock:
            d = notify._data()
            d["config"]["channel"] = "555"
            notify._save(d)
        with self.assertRaises(ValueError):   # bob hasn't linked Discord
            notify.set_shared("bob", self.car, True)
        self.assertEqual(notify.set_shared("frank", self.car, True)["error"], None)   # bob isn't in it, frank is
        self.assertEqual(notify.admin_view("https://x.example")["shared"][0]["car"], self.car)

    def test_example(self):
        r = notify.example("frank", self.car, {"item": "air"})   # not due yet: shown as due soon, said to be an example
        self.assertEqual(r["where"], "a direct message")
        body = self.sends()[-1][3]
        self.assertTrue(body["content"].startswith("Example reminder (nothing is due yet): Air filter is due soon"))
        btns = body["components"][0]["components"]
        self.assertTrue(all(b.get("disabled") for b in btns if b["style"] != 5))
        self.assertFalse(any(b.get("custom_id", "").startswith(("pg:d:", "pg:s:")) for b in btns))
        self.assertEqual(notify._data()["sent"], {})   # it doesn't count as the reminder
        notify.example("frank", self.car, {"item": "", "draft": {"title": "Brake fluid", "months": 24}})
        self.assertIn("Brake fluid is due soon", self.sends()[-1][3]["content"])
        with self.assertRaises(store.Denied):
            notify.example("bob", self.car, {"item": "air"})

    # ---- patch notes (request 43)
    def notes(self, *ids):
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
        json.dump([{"id": i, "date": "2026-12-07", "text": f"note {i}"} for i in ids], f)
        f.close()
        self.addCleanup(os.unlink, f.name)
        notify.PATCHES = f.name

    def test_patch_notes(self):
        old = notify.PATCHES
        self.addCleanup(setattr, notify, "PATCHES", old)
        posts = lambda: [c[3]["content"] for c in FakeDiscord.calls if c[0] == "POST" and c[1] == "/channels/888/messages"]
        self.notes("b", "a")
        self.assertEqual(notify.post_patches(), 1)   # the very first time: only the newest
        self.assertEqual(posts(), ["note b"])
        cfg = notify._data()["config"]
        self.assertEqual((cfg["patchChannel"], cfg["patchChannelName"], cfg["patchLast"]), ("888", "peeg_patches", "b"))
        self.assertEqual(notify.post_patches(), 0)
        self.notes("d", "c", "b", "a")   # an update with two new ones: oldest first
        self.assertEqual(notify.post_patches(), 2)
        self.assertEqual(posts(), ["note b", "note c", "note d"])
        # no channel: an error for the admin page, tried again an hour later (or right away by hand)
        with store._lock:
            d = notify._data()
            d["config"].update(patchChannel=None, patchLast="c")
            notify._save(d)
        FakeDiscord.channels = []
        self.addCleanup(setattr, FakeDiscord, "channels", [{"id": "888", "name": "peeg_patches", "type": 0}])
        self.assertEqual(notify.post_patches(), 0)
        self.assertIn("no #peeg_patches", notify._data()["config"]["patchError"])
        FakeDiscord.channels = [{"id": "889", "name": "peeg-patches", "type": 0}]
        self.assertEqual(notify.post_patches(), 0)   # not yet
        self.assertEqual(notify.post_patches(force=True), 1)
        self.assertEqual(notify._data()["config"]["patchError"], None)
        # an admin can name the channel instead
        v = notify.admin_save({"patchChannel": "123456789012345678"}, "https://garage.example")
        self.assertEqual((v["config"]["patchChannel"], v["config"]["patchAuto"]), ("123456789012345678", False))

    # ---- buttons
    def click(self, body, key=SECRET, ts=None):
        raw = json.dumps(body).encode()
        ts = ts or str(int(time.time()))
        return notify.interaction(raw, ed25519.sign(key, ts.encode() + raw).hex(), ts)

    def test_mark_done_tire_swap(self):
        """request 51: Mark done on the winter / summer tires item logs the swap to the set that's due"""
        ws = store.get_workspace(self.car)
        ws["schedule"].append({"id": "tires", "title": "Winter / summer tire swap", "miles": "", "months": "", "season": {"winter": "11-01", "summer": "04-15", "on": None}})
        store.put_workspace("frank", self.car, ws, ws["rev"])
        e = notify.log_done("frank", self.car, "tires", 103500)
        want = notify.season_now({"winter": "11-01", "summer": "04-15"}, notify.date.today())["want"]
        self.assertEqual((e["tires"], e["title"], e["sched"]), (want, f"Switched to {want} tires", ["tires"]))
        ws = store.get_workspace(self.car)
        s = notify.status(next(x for x in ws["schedule"] if x["id"] == "tires"), ws, store.load_car(self.car))
        self.assertEqual((s["on"], s["st"] in ("ok", "soon")), (want, True))

    def test_signature_required(self):
        self.assertEqual(self.click({"type": 1}), (200, {"type": 1}))
        self.assertEqual(self.click({"type": 1}, key=bytes(32))[0], 401)
        raw = b'{"type":1}'
        self.assertEqual(notify.interaction(raw, "zz", "1")[0], 401)

    def test_snooze_and_mark_done(self):
        notify.run()
        msg = {"content": f"<@{FRANK}> Oil change is overdue", "embeds": [{"title": "Oil change"}],
               "components": [{"type": 1, "components": [{"type": 2, "style": 3, "custom_id": f"pg:d:{self.car}:oil"},
                                                         {"type": 2, "style": 5, "url": "https://x.example/"}]}]}
        who = {"member": {"user": {"id": FRANK}}}
        # someone whose Discord isn't linked
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:s:{self.car}:oil"}, "user": {"id": "999999999999999999"}, "message": msg})
        self.assertEqual((a["type"], a["data"]["flags"]), (4, 64))
        # Snooze: the buttons go, the link stays, no reminder until it's over
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:s:{self.car}:oil"}, "message": msg, **who})
        self.assertEqual(a["type"], 7)
        self.assertIn("Snoozed until", a["data"]["content"])
        self.assertEqual(a["data"]["components"], [{"type": 1, "components": [{"type": 2, "style": 5, "url": "https://x.example/"}]}])
        FakeDiscord.calls.clear()
        self.assertEqual(notify.run()["sent"], 0)
        # Mark done: a pop-up for the odometer, then a history entry that counts for the item
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:d:{self.car}:oil"}, "message": msg, **who})
        self.assertEqual((a["type"], a["data"]["custom_id"]), (9, f"pg:dm:{self.car}:oil"))
        code, a = self.click({"type": 5, "data": {"custom_id": f"pg:dm:{self.car}:oil", "components": [
            {"type": 1, "components": [{"type": 4, "custom_id": "odo", "value": "103,500"}]},
            {"type": 1, "components": [{"type": 4, "custom_id": "notes", "value": "Mobil 1 5W-30"}]}]}, "message": msg, **who})
        self.assertEqual(a["type"], 7)
        self.assertIn("103,500 mi", a["data"]["content"])
        e = store.get_workspace(self.car)["history"][0]
        self.assertEqual((e["title"], e["status"], e["kind"], e["sched"], e["mileage"], e["notes"], e["buyer"]),
                         ("Oil change", "done", "maintenance", ["oil"], "103500", "Mobil 1 5W-30", "frank"))
        self.assertEqual(store.load_car(self.car)["mileage"], "103500")   # the odometer went up
        ws = store.get_workspace(self.car)
        self.assertEqual(notify.status(ws["schedule"][0], ws, store.load_car(self.car))["st"], "ok")
        # a bad odometer is refused without logging anything
        code, a = self.click({"type": 5, "data": {"custom_id": f"pg:dm:{self.car}:oil", "components": [
            {"type": 1, "components": [{"type": 4, "custom_id": "odo", "value": "lots"}]}]}, "message": msg, **who})
        self.assertEqual(a["type"], 4)
        self.assertEqual(len(store.get_workspace(self.car)["history"]), 1)

    def test_view_only_cant_mark_done(self):
        store.set_shares("frank", self.car, [{"user": "bob", "role": "view"}])
        self.link("bob", "dm", did="222222222222222222")
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:d:{self.car}:oil"}, "user": {"id": "222222222222222222"}})
        self.assertEqual(a["type"], 4)
        self.assertIn("only view", a["data"]["content"])

    # ---- linking
    def test_link_discord(self):
        notify.unlink("frank")
        url = notify.link_url("frank", "https://garage.example")
        self.assertIn("redirect_uri=https%3A%2F%2Fgarage.example%2Fapi%2Fdiscord%2Fcallback", url)
        state = url.split("state=")[1].split("&")[0]
        with self.assertRaises(store.Denied):   # someone else's sign-in
            notify.link_finish("bob", state, "code")
        url = notify.link_url("frank", "https://garage.example")
        state = url.split("state=")[1].split("&")[0]
        self.assertEqual(notify.link_finish("frank", state, "code", "https://garage.example"), "Frank")
        tok = next(c for c in FakeDiscord.calls if c[1] == "/oauth2/token")
        self.assertIn("redirect_uri=https%3A%2F%2Fgarage.example%2Fapi%2Fdiscord%2Fcallback", tok[3])
        me = notify.me("frank")
        self.assertEqual((me["linked"]["id"], me["mode"]), (FRANK, "dm"))
        with self.assertRaises(store.Denied):   # the same state can't be used twice
            notify.link_finish("frank", state, "code")
        url = notify.link_url("bob", "https://garage.example")   # the same Discord account for another Peeg account
        with self.assertRaises(store.Denied):
            notify.link_finish("bob", url.split("state=")[1].split("&")[0], "code")

    def test_admin_channel_and_forget(self):
        v = notify.admin_save({"channel": "123456789012345678", "base": ""}, "https://garage.example")
        self.assertEqual((v["config"]["channelName"], v["config"]["base"]), ("maintenance-alerts", "https://garage.example"))
        with self.assertRaises(ValueError):
            notify.admin_save({"channel": "general"}, "https://garage.example")
        notify.forget("frank")
        self.assertNotIn("frank", notify._data()["users"])



class CheckIn(unittest.TestCase):
    """request 55: the bot asks for the odometer when it hasn't changed for a month"""
    setUp, link = Reminders.setUp, Reminders.link

    def asked(self):
        return [c for c in FakeDiscord.calls if c[0] == "POST" and c[1].endswith("/messages") and "pg:o:" in json.dumps(c[3])]

    def press(self, cid, vals=None, did=FRANK):
        data = {"custom_id": cid}
        if vals is not None:
            data["components"] = [{"type": 1, "components": [{"type": 4, "custom_id": k, "value": v}]} for k, v in vals.items()]
        raw = json.dumps({"type": 3 if vals is None else 5, "data": data, "member": {"user": {"id": did}},
                          "message": {"content": "What's it at?", "components": []}}).encode()
        code, ans = notify.interaction(raw, ed25519.sign(SECRET, b"1" + raw).hex(), "1")
        self.assertEqual(code, 200)
        return ans

    def log(self, days, mi, **more):
        ws = store.get_workspace(self.car)
        ws.setdefault("fuel", []).append(dict({"id": f"f{mi}", "date": day(days), "mileage": str(mi), "gallons": "10", "full": True, "updated": store.now()}, **more))
        store.put_workspace("frank", self.car, ws, ws["rev"])

    def test_asks_once_a_month(self):
        now = datetime.now()
        notify.run(now)                                   # first time it sees the car: the month starts now
        self.assertEqual(len(self.asked()), 0)
        notify.run(now + timedelta(days=29))
        self.assertEqual(len(self.asked()), 0)
        notify.run(now + timedelta(days=31))
        self.assertEqual(len(self.asked()), 1)
        self.assertIn("103,412 mi", self.asked()[0][3]["content"])
        notify.run(now + timedelta(days=40))
        self.assertEqual(len(self.asked()), 1)
        notify.run(now + timedelta(days=62))
        self.assertEqual(len(self.asked()), 2)

    def test_goes_by_the_last_logged_reading(self):
        self.log(-45, 103412)
        notify.run()
        self.assertEqual(len(self.asked()), 1)

    def test_not_when_logged_off_or_no_mileage_item(self):
        self.log(-10, 103412)
        notify.run()
        self.assertEqual(len(self.asked()), 0)
        self.log(-45, 103000)
        far = datetime.now() + timedelta(days=60)
        self.assertTrue(notify.me("frank")["checkin"])
        self.assertFalse(notify.save_me("frank", {"checkin": False})["checkin"])
        notify.run(far)
        self.assertEqual(len(self.asked()), 0)
        notify.save_me("frank", {"checkin": True})
        ws = store.get_workspace(self.car)
        for x in ws["schedule"]:
            x.update(miles="", months=6, updated=store._iso_ms())
        store.put_workspace("frank", self.car, ws, ws["rev"])
        notify.run(far)
        self.assertEqual(len(self.asked()), 0)

    def test_form_updates_the_odometer(self):
        rev = store.get_workspace(self.car)["rev"]
        self.assertEqual(self.press(f"pg:o:{self.car}")["type"], 9)
        for bad in ("lots", "103000", "1034120"):          # not a number, lower, an extra digit
            a = self.press(f"pg:om:{self.car}", {"odo": bad})
            self.assertEqual((a["type"], a["data"]["flags"]), (4, 64), bad)
        self.assertEqual(store.load_car(self.car)["mileage"], "103412")
        a = self.press(f"pg:om:{self.car}", {"odo": "104,100 mi"})
        self.assertEqual(a["type"], 7)
        self.assertIn("104,100 mi", a["data"]["content"])
        self.assertIn("Oil change", a["data"]["content"])
        self.assertEqual(store.load_car(self.car)["mileage"], "104100")
        self.assertGreater(store.get_workspace(self.car)["rev"], rev)
        notify.run(datetime.now() + timedelta(days=20))
        self.assertEqual(len(self.asked()), 0)

    def test_hasnt_moved_and_view_only(self):
        self.log(-45, 103412)
        self.assertEqual(self.press(f"pg:on:{self.car}")["type"], 7)
        notify.run()
        self.assertEqual(len(self.asked()), 0)
        self.link("bob", "dm", BOB)
        self.assertIn("can't open", self.press(f"pg:o:{self.car}", did=BOB)["data"]["content"])
        store.set_shares("frank", self.car, [{"user": "bob", "role": "view"}])
        self.assertIn("only view", self.press(f"pg:om:{self.car}", {"odo": "104000"}, BOB)["data"]["content"])
        self.assertEqual(store.load_car(self.car)["mileage"], "103412")

    def test_jump_refused_everywhere(self):
        self.log(-10, 103000)
        a = self.press(f"pg:dm:{self.car}:oil", {"odo": "1034120"})
        self.assertIn("extra or swapped digit", a["data"]["content"])
        a = self.press(f"pg:fm:{self.car}", {"odo": "1034120", "gal": "10"})
        self.assertIn("extra or swapped digit", a["data"]["content"])
        self.assertEqual(store.load_car(self.car)["mileage"], "103412")
        self.press(f"pg:fm:{self.car}", {"odo": "103700", "gal": "10"})
        x = next(f for f in store.get_workspace(self.car)["fuel"] if f["mileage"] == "103700")
        self.assertEqual(x["odoWas"], "103412")


class Fuel(unittest.TestCase):
    """The fuel thread: a button per car → a form → a fill-up in the car's fuel log."""
    link, sends, click = Reminders.link, Reminders.sends, Reminders.click

    def setUp(self):
        Reminders.setUp(self)
        FakeDiscord.archived.clear()
        with store._lock:
            d = notify._data()
            d["config"].update(channel="555", fuelChannel="556", fuelChannelName="fuel-log")
            notify._save(d)
        FakeDiscord.calls.clear()

    def form(self, odo, gal, cost="", full="yes", notes=""):
        vals = {"odo": odo, "gal": gal, "cost": cost, "full": full, "notes": notes}
        return self.click({"type": 5, "data": {"custom_id": f"pg:fm:{self.car}", "components": [
            {"type": 1, "components": [{"type": 4, "custom_id": k, "value": v}]} for k, v in vals.items()]},
            "member": {"user": {"id": FRANK}}})[1]

    def test_thread_with_car_buttons(self):
        me = notify.save_me("frank", {"fuel": True})
        self.assertTrue(me["fuel"]["on"] and me["fuel"]["thread"])
        self.assertEqual(me["fuel"]["channel"], "fuel-log")
        made = [c for c in FakeDiscord.calls if c[1].endswith("/threads")]
        self.assertEqual([c[1] for c in made], ["/channels/556/threads"])   # in the fuel channel, not the alerts one
        self.assertEqual((made[0][3]["type"], made[0][3]["name"]), (12, "frank · fuel"))
        body = self.sends()[-1][3]
        self.assertTrue(body["content"].startswith(f"<@{FRANK}> **Fuel log**"))
        self.assertEqual(body["components"][0]["components"][0]["custom_id"], f"pg:f:{self.car}")
        rec = notify._data()["users"]["frank"]
        self.assertTrue(rec["fuelThread"] and rec["fuelMsg"])
        self.assertIsNone(rec.get("thread"))   # the maintenance thread is a different one
        # changing the cars edits the same message
        FakeDiscord.calls.clear()
        notify.save_me("frank", {"fuelCars": []})
        (m, path, _, body), = [c for c in FakeDiscord.calls if c[0] != "GET"]
        self.assertEqual((m, path), ("PATCH", f"/channels/{rec['fuelThread']}/messages/{rec['fuelMsg']}"))
        self.assertEqual(body["components"], [])
        # a deleted thread is made again by the daily keep-open check; an archived one is opened
        FakeDiscord.dead.add(rec["fuelThread"])
        notify.keep_open()
        self.assertNotEqual(notify._data()["users"]["frank"]["fuelThread"], rec["fuelThread"])
        tid = notify._data()["users"]["frank"]["fuelThread"]
        FakeDiscord.archived.add(tid)
        self.assertEqual(notify.keep_open(), 1)
        self.assertIn(("PATCH", f"/channels/{tid}", "Bot bot-token", {"archived": False}), FakeDiscord.calls)

    def test_needs_a_channel(self):
        with store._lock:
            d = notify._data()
            d["config"].update(channel=None, fuelChannel=None)
            notify._save(d)
        with self.assertRaises(ValueError):
            notify.save_me("frank", {"fuel": True})
        self.assertIsNone(notify.me("frank")["fuel"]["channel"])

    def test_form_logs_a_fill_up_with_mpg(self):
        who = {"member": {"user": {"id": FRANK}}}
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:f:{self.car}"}, **who})
        self.assertEqual((a["type"], a["data"]["custom_id"]), (9, f"pg:fm:{self.car}"))
        ids = [r["components"][0]["custom_id"] for r in a["data"]["components"]]
        self.assertEqual(ids, ["odo", "gal", "cost", "full", "notes"])
        self.assertTrue(all(len(r["components"][0]["label"]) <= 45 for r in a["data"]["components"]))
        a = self.form("103,600", "14.2", "49.12")
        self.assertEqual(a["type"], 4)
        self.assertIn("MPG shows from the next full tank", a["data"]["content"])
        self.assertEqual(a["data"]["components"][0]["components"][0]["label"], "Undo")
        self.assertEqual(a["data"]["components"][1]["components"][0]["custom_id"], f"pg:f:{self.car}")   # log the next one from here
        a = self.form("103900", "12 gal", "3.50/gal", notes="Costco")   # price per gallon
        self.assertIn("**25.0 MPG**", a["data"]["content"])
        self.assertIn("300 since the last one", a["data"]["content"])
        fuel = store.get_workspace(self.car)["fuel"]
        self.assertEqual([(x["mileage"], x["gallons"], x["cost"], x["full"], x["by"]) for x in fuel],
                         [("103600", "14.2", "$49.12", True, "frank"), ("103900", "12", "$42.00", True, "frank")])
        self.assertEqual(fuel[1]["notes"], "Costco")
        self.assertEqual(store.load_car(self.car)["mileage"], "103900")
        a = self.form("104100", "6", full="no")
        self.assertIn("partial fill", a["data"]["content"])
        # mistakes are refused without logging anything
        for args in (("lots", "10"), ("103000", "10"), ("104200", "ten"), ("104200", "10", "cheap")):
            a = self.form(*args)
            self.assertEqual((a["type"], a["data"]["flags"]), (4, 64), args)
        self.assertEqual(len(store.get_workspace(self.car)["fuel"]), 3)

    def test_undo_and_view_only(self):
        self.assertIn("extra or swapped digit", self.form("130600", "14.2")["data"]["content"])   # too far off (request 55): refused
        a = self.form("106300", "14.2")   # a typo for 103600 that could be right
        self.assertEqual(store.load_car(self.car)["mileage"], "106300")
        undo = a["data"]["components"][0]["components"][0]["custom_id"]
        self.assertEqual(undo.split(":")[4], "103412")   # the odometer before it
        fid = undo.split(":")[3]
        code, a = self.click({"type": 3, "data": {"custom_id": undo}, "message": {"content": "**Fill-up logged**"}, "member": {"user": {"id": FRANK}}})
        self.assertEqual(a["type"], 7)
        self.assertIn("Undone", a["data"]["content"])
        ws = store.get_workspace(self.car)
        self.assertEqual(ws["fuel"], [])
        self.assertIn(fid, ws["deleted"])
        self.assertEqual((ws["trash"][0]["id"], ws["trash"][0]["kind"]), ("t-" + fid, "fuel"))
        self.assertEqual(store.load_car(self.car)["mileage"], "103412")   # put back
        code, a = self.click({"type": 3, "data": {"custom_id": undo}, "member": {"user": {"id": FRANK}}})
        self.assertEqual(a["data"]["flags"], 64)   # already gone
        store.set_shares("frank", self.car, [{"user": "bob", "role": "view"}])
        self.link("bob", "dm", did="222222222222222222")
        self.assertEqual(notify.me("bob")["fuel"]["cars"], [])   # only cars you can edit get a button
        code, a = self.click({"type": 3, "data": {"custom_id": f"pg:f:{self.car}"}, "user": {"id": "222222222222222222"}})
        self.assertIn("only view", a["data"]["content"])

    def test_admin_fuel_channel(self):
        notify.save_me("frank", {"fuel": True})
        old = notify._data()["users"]["frank"]["fuelThread"]
        v = notify.admin_save({"fuelChannel": "123456789012345678"}, "https://garage.example")
        self.assertEqual(v["config"]["fuelChannel"], "123456789012345678")
        new = notify._data()["users"]["frank"]["fuelThread"]
        self.assertNotEqual(new, old)   # moved to the new channel
        self.assertTrue(any(c[1] == "/channels/123456789012345678/threads" for c in FakeDiscord.calls))
        v = notify.admin_save({"fuelChannel": ""}, "https://garage.example")   # back to the alerts channel
        self.assertIsNone(v["config"]["fuelChannel"])
        self.assertEqual(notify.me("frank")["fuel"]["channel"], None)   # the alerts channel here has no stored name
        self.assertTrue(v["people"][0]["fuel"])


if __name__ == "__main__":
    unittest.main()
