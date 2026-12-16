"""Live package tracking (track.py, request 52 follow-ups) against stand-ins for Ship24, UPS and FedEx: each person's own Ship24 key
pays for the numbers on orders they added (sealed on disk, never sent back), a new number makes one tracker and later checks read its
results (free), nothing is asked again while fresh or once delivered, old orders get no tracker, quota / key errors stay with that
person's key, and UPS / FedEx numbers go straight to those carriers once the admin has set them up."""
import base64
import json
import os
import threading
import time
import unittest
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

import _env
import store
import track

UPS, USPS, FEDEX = "1Z999AA10123456784", "9400111899223197428490", "123456789012"
USPS2, FEDEX2 = "9400111899223197428491", "123456789013"
FK, BK = "frank-key-0123456789", "bob-key-0123456789ab"   # the stand-in's good Ship24 keys


def answer(number, ms, events=(), delivered=None, eta=None):
    return {"data": {"trackings": [{
        "tracker": {"trackerId": "tid-" + number, "trackingNumber": number, "isSubscribed": True},
        "shipment": {"statusMilestone": ms, "delivery": {"estimatedDeliveryDate": eta, "courierEstimatedDeliveryDate": None}},
        "events": [{"status": t, "occurrenceDatetime": at, "location": where, "statusMilestone": m} for t, at, where, m in events],
        "statistics": {"timestamps": {"deliveredDatetime": delivered}}}]}}


def ups_answer(number, desc="On the Way", typ="I", dates=(("SDD", "20261218"),)):
    return {"trackResponse": {"shipment": [{"inquiryNumber": number, "package": [{
        "trackingNumber": number, "currentStatus": {"description": desc, "code": "OR", "type": typ},
        "deliveryDate": [{"type": t, "date": d} for t, d in dates],
        "activity": [{"date": "20261215", "time": "071356", "location": {"address": {"city": "LOUISVILLE", "stateProvince": "KY", "countryCode": "US"}},
                      "status": {"type": typ, "description": desc, "code": "OR"}},
                     {"date": "20261214", "time": "180000", "location": {"address": {"city": "", "countryCode": "US"}},
                      "status": {"type": "M", "description": "Shipper created a label, UPS has not received the package yet.", "code": "MP"}}]}]}]}}


def fedex_result(number, code="IT", desc="In transit", actual=None):
    return {"trackingNumber": number, "trackResults": [{
        "trackingNumberInfo": {"trackingNumber": number},
        "latestStatusDetail": {"code": code, "derivedCode": code, "statusByLocale": desc, "description": desc,
                               "scanLocation": {"city": "MEMPHIS", "stateOrProvinceCode": "TN", "countryCode": "US"}},
        "dateAndTimes": [{"type": "ESTIMATED_DELIVERY", "dateTime": "2026-12-19T00:00:00-06:00"}] + ([{"type": "ACTUAL_DELIVERY", "dateTime": actual}] if actual else []),
        "scanEvents": [{"date": "2026-12-15T04:20:00-06:00", "eventType": code, "eventDescription": desc, "derivedStatusCode": code,
                        "scanLocation": {"city": "MEMPHIS", "stateOrProvinceCode": "TN", "countryCode": "US"}}]}]}


class Fake(BaseHTTPRequestHandler):
    calls, state, mode = [], {}, {}

    def log_message(self, *a):
        pass

    def send(self, obj, code=200, raw=None):
        data = raw.encode() if raw is not None else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json" if raw is None else "text/plain")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length", 0))
        return self.rfile.read(n) if n else b""

    def do_POST(self):
        raw, auth = self.body(), self.headers.get("Authorization", "")
        Fake.calls.append(("POST", self.path, auth, raw))
        if self.path == "/ups/security/v1/oauth/token":
            if auth != "Basic " + base64.b64encode(b"ups-id:ups-secret").decode():
                return self.send({"response": {"errors": [{"code": "10401", "message": "ClientId is Invalid"}]}}, 401)
            Fake.mode["upsTok"] = Fake.mode.get("upsTok", 0) + 1
            return self.send({"token_type": "Bearer", "access_token": f"ups-tok-{Fake.mode['upsTok']}", "expires_in": "14399"})
        if self.path == "/fedex/oauth/token":
            f = parse_qs(raw.decode())
            if f.get("client_id") != ["fx-id"] or f.get("client_secret") != ["fx-secret"]:
                return self.send({"errors": [{"code": "NOT.AUTHORIZED.ERROR", "message": "The given client credentials were not valid."}]}, 401)
            return self.send({"access_token": "fx-tok", "token_type": "bearer", "expires_in": 3599, "scope": "CXS"})
        if self.path == "/fedex/track/v1/trackingnumbers":
            if auth != "Bearer fx-tok":
                return self.send({"errors": [{"code": "NOT.AUTHORIZED.ERROR", "message": "nope"}]}, 401)
            nums = [x["trackingNumberInfo"]["trackingNumber"] for x in json.loads(raw)["trackingInfo"]]
            res = [Fake.state.get(n) or {"trackingNumber": n, "trackResults": [{"trackingNumberInfo": {"trackingNumber": n},
                   "error": {"code": "TRACKING.TRACKINGNUMBER.NOTFOUND", "message": "Tracking number cannot be found."}}]} for n in nums]
            return self.send({"transactionId": "t", "output": {"completeTrackResults": res}})
        # Ship24
        if auth not in ("Bearer " + FK, "Bearer " + BK) or auth in Fake.mode.get("revoked", ()):
            return self.send({"errors": [{"code": "auth_invalid_api_key", "message": "The API key is invalid."}], "data": None}, 401)
        if Fake.mode.get("quota") == auth:
            return self.send({"errors": [{"code": "quota_limit_reached", "message": "Quota limit reached"}], "data": None}, 403)
        if Fake.mode.get("slow"):
            return self.send(None, 429, raw="Too many requests, please try again later.")
        num = json.loads(raw).get("trackingNumber")
        Fake.mode.setdefault("owner", {})["tid-" + num] = auth
        self.send(Fake.state.get(num) or answer(num, "pending"), 201)

    def do_GET(self):
        auth = self.headers.get("Authorization", "")
        Fake.calls.append(("GET", self.path, auth, None))
        if self.path.startswith("/ups/api/track/v1/details/"):
            if auth != f"Bearer ups-tok-{Fake.mode.get('upsTok')}" or Fake.mode.get("upsExpire"):
                Fake.mode.pop("upsExpire", None)
                return self.send({"response": {"errors": [{"code": "250002", "message": "Invalid Authentication Information."}]}}, 401)
            if not (self.headers.get("transId") and self.headers.get("transactionSrc")):
                return self.send({"response": {"errors": [{"code": "x", "message": "missing headers"}]}}, 400)
            num = self.path.rsplit("/", 1)[-1].split("?")[0]
            if num not in Fake.state:
                return self.send({"response": {"errors": [{"code": "151044", "message": "No tracking information available"}]}}, 404)
            return self.send(Fake.state[num])
        if auth not in ("Bearer " + FK, "Bearer " + BK) or auth in Fake.mode.get("revoked", ()):
            return self.send({"errors": [{"code": "auth_invalid_api_key", "message": "The API key is invalid."}], "data": None}, 401)
        if self.path.startswith("/public/v1/trackers?"):
            return self.send({"data": {"trackers": []}})
        tid = self.path.split("/trackers/")[-1].split("/")[0]
        num = tid[4:]
        if num not in Fake.state or Fake.mode.get("owner", {}).get(tid) != auth:   # a tracker only answers to the key that made it
            return self.send({"errors": [{"code": "tracker_not_found", "message": "Tracker not found"}], "data": None}, 404)
        self.send(Fake.state[num])


ENV = ("GARAGE_TRACK_API", "GARAGE_UPS_API", "GARAGE_FEDEX_API", "GARAGE_SECRET_KEY", "GARAGE_UPS_ID", "GARAGE_UPS_SECRET", "GARAGE_FEDEX_ID", "GARAGE_FEDEX_SECRET")


def setUpModule():
    global SRV, BASE
    SRV = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=SRV.serve_forever, daemon=True).start()
    BASE = f"http://127.0.0.1:{SRV.server_address[1]}"


def tearDownModule():
    SRV.shutdown()
    for k in ENV:
        os.environ.pop(k, None)


class Tracking(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        Fake.calls.clear()
        Fake.state.clear()
        Fake.mode.clear()
        track._tok.clear()
        for k in ENV:
            os.environ.pop(k, None)
        os.environ.update({"GARAGE_TRACK_API": BASE + "/public/v1", "GARAGE_UPS_API": BASE + "/ups", "GARAGE_FEDEX_API": BASE + "/fedex",
                           "GARAGE_SECRET_KEY": "test-secret-for-sealing-keys"})
        store.create_user("frank", "password frank", admin=True)
        store.create_user("bob", "password bob")
        store.create_user("eve", "password eve")
        self.car = store.create_car("frank", {"year": 1994, "make": "Cadillac", "model": "Fleetwood", "name": "Fleetwood"})["id"]
        store.set_shares("frank", self.car, [{"user": "bob", "role": "edit"}])
        today = date.today()
        self.orders([
            {"id": "o1", "number": "111", "date": today.isoformat(), "status": "shipped", "by": "frank",
             "tracking": [{"carrier": "UPS", "number": UPS}, {"carrier": "USPS", "number": USPS}]},
            {"id": "o2", "number": "222", "date": (today - timedelta(days=200)).isoformat(), "status": "shipped", "by": "frank",
             "tracking": [{"carrier": "FedEx", "number": FEDEX}]},
            {"id": "o3", "number": "333", "date": today.isoformat(), "status": "cancelled", "tracking": [{"carrier": "UPS", "number": "1Z999AA10000000001"}]},
        ])

    def orders(self, orders):
        ws = store.get_workspace(self.car)
        ws["orders"] = orders
        store.put_workspace("frank", self.car, ws, ws["rev"])

    def age(self, number, secs):
        track._update(lambda d: d["n"][number].update(checked=time.time() - secs))

    def ship24(self, method=None):
        return [c for c in Fake.calls if c[1].startswith("/public/") and (not method or c[0] == method) and "?" not in c[1]]

    def posted(self):
        return [(json.loads(c[3])["trackingNumber"], c[2].split()[-1]) for c in self.ship24("POST")]

    def refresh(self, **kw):
        return track.refresh(track.numbers_of(self.car), people=track.people_of(store.load_car(self.car)), **kw)

    # ---- parsing
    def test_parse_ship24(self):
        r = track.parse(answer(USPS, "in_transit", [("Arrived at USPS Facility", "2026-12-14T08:10:00", "COLUMBUS, OH 43218", "in_transit"),
                                                     ("Label created", "2026-12-12T17:00:00", "", "info_received")], eta="2026-12-16T18:00:00"), USPS)
        self.assertEqual((r["ms"], r["text"], r["where"], r["eta"], r["done"]), ("in_transit", "Arrived at USPS Facility", "COLUMBUS, OH 43218", "2026-12-16", ""))
        self.assertEqual(len(r["events"]), 2)
        d = track.parse(answer(UPS, "delivered", [("Delivered", "2026-12-15T13:02:00", "FRONT DOOR", "delivered")], delivered="2026-12-15T13:02:00"), UPS)
        self.assertEqual((d["ms"], d["done"]), ("delivered", "2026-12-15"))
        self.assertIsNone(track.parse({"data": {"trackings": []}}, UPS))

    def test_parse_ups(self):
        r = track.parse_ups(ups_answer(UPS, "Out For Delivery Today"), UPS)
        self.assertEqual((r["ms"], r["where"], r["at"], r["eta"], r["done"]), ("out_for_delivery", "Louisville, KY", "2026-12-15T07:13:56", "2026-12-18", ""))
        self.assertEqual(r["events"][1]["ms"], "info_received")
        d = track.parse_ups(ups_answer(UPS, "Delivered", "D", (("DEL", "20261215"),)), UPS)
        self.assertEqual((d["ms"], d["done"], d["eta"]), ("delivered", "2026-12-15", ""))
        self.assertIsNone(track.parse_ups({"trackResponse": {"shipment": [{"warnings": [{"code": "TW0001", "message": "Tracking Information Not Found"}]}]}}, UPS))

    def test_parse_fedex(self):
        r = track.parse_fedex(fedex_result(FEDEX)["trackResults"][0])
        self.assertEqual((r["ms"], r["where"], r["eta"], r["at"]), ("in_transit", "Memphis, TN", "2026-12-19", "2026-12-15T04:20:00"))
        d = track.parse_fedex(fedex_result(FEDEX, "DL", "Delivered", "2026-12-16T10:31:00-06:00")["trackResults"][0])
        self.assertEqual((d["ms"], d["done"]), ("delivered", "2026-12-16"))
        self.assertEqual(track.parse_fedex(fedex_result(FEDEX, "OD", "On FedEx vehicle for delivery")["trackResults"][0])["ms"], "out_for_delivery")
        self.assertIsNone(track.parse_fedex({"error": {"code": "TRACKING.TRACKINGNUMBER.NOTFOUND"}}))

    # ---- keys
    def test_seal(self):
        box = track.seal("hello key")
        self.assertEqual(track.unseal(box), "hello key")
        raw = bytearray(base64.b64decode(box))
        raw[20] ^= 1
        self.assertIsNone(track.unseal(base64.b64encode(bytes(raw)).decode()))
        os.environ["GARAGE_SECRET_KEY"] = "another-secret-entirely"
        self.assertIsNone(track.unseal(box))
        os.environ["GARAGE_SECRET_KEY"] = "short"   # too short: the server's own data/secret.key instead
        self.assertTrue(track.keys_ready())
        self.assertIsNone(track.unseal(box))

    def test_secret_file_when_no_env(self):
        os.environ.pop("GARAGE_SECRET_KEY")
        box = track.seal("hello key")
        with open(store.p("secret.key"), encoding="utf-8") as f:
            made = f.read().strip()
        self.assertGreaterEqual(len(made), 40)
        track._made.clear()   # read back from the file, as after a restart
        self.assertEqual(track.unseal(box), "hello key")
        import backup
        self.assertIn("secret.key", backup.SKIP_FILES)   # backups hold only sealed boxes

    def test_link_a_key(self):
        with self.assertRaises(ValueError):
            track.set_key("frank", "nope")
        with self.assertRaises(ValueError):   # the stand-in doesn't know it
            track.set_key("frank", "frank-key-WRONG0000000")
        v = track.set_key("frank", FK)
        self.assertEqual((v["has"], v["last4"], v["used"], v["free"]), (True, "6789", 0, 10))
        with open(store.p("users", "frank", "track-key.json"), encoding="utf-8") as f:
            self.assertNotIn(FK, f.read())   # sealed
        self.assertEqual(track.key_of("frank"), FK)
        self.assertFalse(track.key_view("bob")["has"])
        os.environ["GARAGE_SECRET_KEY"] = "a-different-secret-now"
        self.assertTrue(track.key_view("frank")["lost"])   # has to be linked again
        os.environ["GARAGE_SECRET_KEY"] = "test-secret-for-sealing-keys"
        self.assertFalse(track.drop_key("frank")["has"])

    def test_nothing_without_keys(self):
        self.assertEqual(self.refresh(), 0)
        self.assertEqual(Fake.calls, [])
        v = track.view("frank", self.car)
        self.assertFalse(v["on"] or v["busy"])
        self.assertTrue(v["needKey"])

    # ---- whose key pays
    def test_each_person_pays_for_their_own_orders(self):
        track.set_key("frank", FK)
        track.set_key("bob", BK)
        self.orders([{"id": "o1", "number": "111", "date": date.today().isoformat(), "status": "shipped", "by": "frank", "tracking": [{"carrier": "USPS", "number": USPS}]},
                     {"id": "o4", "number": "444", "date": date.today().isoformat(), "status": "shipped", "by": "bob", "tracking": [{"carrier": "USPS", "number": USPS2}]}])
        Fake.calls.clear()
        self.assertEqual(self.refresh(), 2)
        self.assertEqual(sorted(self.posted()), sorted([(USPS, FK), (USPS2, BK)]))
        self.assertEqual((track.key_view("frank")["used"], track.key_view("bob")["used"]), (1, 1))
        d = track._data()["n"]
        self.assertEqual((d[USPS]["who"], d[USPS2]["who"]), ("frank", "bob"))

    def test_someone_else_pays_when_the_buyer_has_no_key(self):
        track.set_key("bob", BK)   # frank (who added the order and owns the car) has none
        self.refresh()
        self.assertEqual(sorted(self.posted()), sorted([(UPS, BK), (USPS, BK)]))
        self.assertFalse(track.view("frank", self.car)["needKey"])

    def test_a_tracker_is_read_with_the_key_that_made_it(self):
        track.set_key("frank", FK)
        track.set_key("bob", BK)
        Fake.state[USPS] = answer(USPS, "in_transit")
        self.refresh()
        Fake.calls.clear()
        self.age(USPS, track.STALE + 5)
        track.refresh(track.numbers_of(self.car), viewer="bob", people=["frank", "bob"])
        self.assertEqual([(c[0], c[2]) for c in self.ship24() if USPS in c[1]], [("GET", "Bearer " + FK)])
        track.drop_key("frank")   # frank's tracker can't be read any more: bob starts one
        self.age(USPS, track.STALE + 5)
        Fake.calls.clear()
        track.refresh(track.numbers_of(self.car), viewer="bob", people=["frank", "bob"])
        self.assertEqual(self.posted(), [(USPS, BK)])

    # ---- the old rules, per key
    def test_new_numbers_make_one_tracker_then_read_results(self):
        track.set_key("frank", FK)
        Fake.state[UPS] = answer(UPS, "in_transit", [("Departed", "2026-12-14T03:00:00", "HODGKINS, IL", "in_transit")])
        self.assertEqual(self.refresh(), 2)   # UPS + USPS through Ship24 (UPS isn't set up); the 200-day-old FedEx order gets no tracker
        self.assertEqual(sorted(n for n, _ in self.posted()), sorted([UPS, USPS]))
        d = track._data()["n"]
        self.assertEqual((d[UPS]["ms"], d[UPS]["where"], d[UPS]["tid"], d[UPS]["src"]), ("in_transit", "HODGKINS, IL", "tid-" + UPS, "ship24"))
        Fake.calls.clear()
        self.assertEqual(self.refresh(), 0)   # fresh: nothing asked
        self.assertEqual(Fake.calls, [])
        self.age(UPS, track.STALE + 5)
        Fake.state[UPS] = answer(UPS, "delivered", [("Delivered", "2026-12-15T13:02:00", "PORCH", "delivered")], delivered="2026-12-15T13:02:00")
        self.refresh()
        self.assertEqual([c[:2] for c in Fake.calls], [("GET", f"/public/v1/trackers/tid-{UPS}/results")])   # read again, no new tracker
        self.assertEqual(track._data()["n"][UPS]["done"], "2026-12-15")
        Fake.calls.clear()
        self.age(UPS, 10 * 3600)
        self.refresh(force=True)
        self.assertFalse(any(UPS in c[1] for c in Fake.calls))   # delivered: never asked again

    def test_force_waits_a_minute(self):
        track.set_key("frank", FK)
        Fake.state[USPS] = answer(USPS, "in_transit")
        self.refresh()
        Fake.calls.clear()
        self.refresh(force=True)
        self.assertEqual(Fake.calls, [])
        self.age(USPS, track.FORCE_GAP + 1)
        self.refresh(force=True)
        self.assertEqual(len([c for c in Fake.calls if USPS in c[1]]), 1)

    def test_marked_delivered_in_peeg_is_not_asked(self):
        track.set_key("frank", FK)
        self.orders([{"id": "o1", "number": "111", "date": date.today().isoformat(), "status": "shipped", "by": "frank",
                      "tracking": [{"carrier": "UPS", "number": UPS, "st": "delivered"}, {"carrier": "USPS", "number": USPS, "st": "open"}]}])
        self.refresh()
        self.assertEqual([n for n, _ in self.posted()], [USPS])

    def test_quota_out_moves_to_the_next_key(self):
        track.set_key("frank", FK)
        track.set_key("bob", BK)
        self.orders([{"id": "o1", "number": "111", "date": date.today().isoformat(), "status": "shipped", "by": "frank", "tracking": [{"carrier": "USPS", "number": USPS}]}])
        self.refresh()
        Fake.state[USPS] = answer(USPS, "out_for_delivery")
        Fake.mode["quota"] = "Bearer " + FK
        self.orders([{"id": "o1", "number": "111", "date": date.today().isoformat(), "status": "shipped", "by": "frank",
                      "tracking": [{"carrier": "USPS", "number": USPS}, {"carrier": "USPS", "number": USPS2}]}])
        self.age(USPS, track.STALE + 5)
        Fake.calls.clear()
        self.refresh()
        self.assertEqual(track._data()["n"][USPS]["ms"], "out_for_delivery")   # frank's old tracker still reads
        self.assertNotIn(USPS2, track._data()["n"])   # frank's key ran out on it
        k = track._data()["keys"]["frank"]
        self.assertEqual(k["quotaOut"], date.today().strftime("%Y-%m"))
        self.assertIn("Out of Ship24 lookups", k["err"])
        self.assertTrue(track.key_view("frank")["quotaOut"])
        Fake.calls.clear()
        track._update(lambda d: d["n"].pop(USPS2, None))
        self.refresh()
        self.assertEqual(self.posted(), [(USPS2, BK)])   # frank is out this month: bob's key starts it

    def test_bad_key_and_slow_down(self):
        track.set_key("frank", FK)
        Fake.mode["revoked"] = ("Bearer " + FK,)
        Fake.calls.clear()
        self.assertEqual(self.refresh(), 0)
        k = track._data()["keys"]["frank"]
        self.assertTrue(k["hard"])
        self.assertIn("API key", k["err"])
        self.assertEqual(len(Fake.calls), 1)   # stopped after the first refusal
        Fake.calls.clear()
        self.refresh(force=True)
        self.assertEqual(Fake.calls, [])   # a refused key waits (or until it's linked again)
        Fake.mode["revoked"] = ()
        track.set_key("frank", FK)
        Fake.mode["slow"] = True
        Fake.calls.clear()
        self.refresh()
        self.assertIn("slow down", track._data()["keys"]["frank"]["err"])
        self.assertEqual(len(self.ship24("POST")), 1)
        Fake.mode["slow"] = False
        self.refresh()
        self.assertIsNone(track._data()["keys"]["frank"].get("err"))   # cleared by the next good answer

    # ---- UPS and FedEx straight from the carriers
    def test_ups_direct(self):
        os.environ.update({"GARAGE_UPS_ID": "ups-id", "GARAGE_UPS_SECRET": "ups-secret"})
        track.set_key("frank", FK)
        Fake.state[UPS] = ups_answer(UPS)
        self.refresh()
        self.assertEqual([n for n, _ in self.posted()], [USPS])   # only USPS used Ship24
        d = track._data()["n"][UPS]
        self.assertEqual((d["src"], d["ms"], d["eta"]), ("ups", "in_transit", "2026-12-18"))
        self.assertNotIn("tid", d)
        Fake.calls.clear()
        self.age(UPS, track.STALE + 5)
        Fake.mode["upsExpire"] = True   # the token was turned down: made again once
        Fake.state[UPS] = ups_answer(UPS, "Delivered", "D", (("DEL", "20261216"),))
        self.refresh()
        self.assertEqual([c[1].split("?")[0] for c in Fake.calls], [f"/ups/api/track/v1/details/{UPS}", "/ups/security/v1/oauth/token", f"/ups/api/track/v1/details/{UPS}"])
        self.assertEqual(track._data()["n"][UPS]["done"], "2026-12-16")
        os.environ["GARAGE_UPS_SECRET"] = "wrong"
        track._tok.clear()
        self.orders([{"id": "o1", "number": "111", "date": date.today().isoformat(), "status": "shipped", "by": "frank", "tracking": [{"carrier": "UPS", "number": "1Z999AA10000000002"}]}])
        self.refresh()
        self.assertIn("Accounts › Package tracking", track._data()["state"]["errs"]["ups"]["err"])
        self.assertIn("Accounts › Package tracking", track.view("frank", self.car)["err"])

    def test_admin_types_the_carrier_keys(self):
        self.assertFalse(track.ups_on() or track.fedex_on())
        with self.assertRaises(ValueError):   # the stand-in turns them down
            track.admin_set("ups", {"id": "ups-id-000", "secret": "not-the-secret"}, "frank")
        self.assertFalse(track.ups_on())
        Fake.calls.clear()
        v = track.admin_set("ups", {"id": "ups-id", "secret": "ups-secret"}, "frank")
        self.assertEqual((v["ups"]["on"], v["ups"]["from"], v["ups"]["id"], v["ups"]["last4"], v["ups"]["by"]), (True, "site", "ups-id", "cret", "frank"))
        self.assertNotIn("secret", json.dumps(v).replace("secretFrom", ""))   # the secret never goes out
        with open(store.p("tracking-config.json"), encoding="utf-8") as f:
            self.assertNotIn("ups-secret", f.read())   # sealed
        self.assertTrue(track.ups_on())
        # an empty secret keeps the saved one
        self.assertTrue(track.admin_set("ups", {"id": "ups-id", "secret": "", "test": False}, "frank")["ups"]["on"])
        track.admin_set("fedex", {"id": "fx-id", "secret": "fx-secret"}, "frank")
        track.set_key("frank", FK)
        Fake.state[UPS] = ups_answer(UPS)
        Fake.state[FEDEX] = fedex_result(FEDEX, "IT", "In transit")
        Fake.calls.clear()
        self.refresh()
        self.assertEqual(track._data()["n"][UPS]["src"], "ups")
        self.assertEqual(track._data()["n"][FEDEX]["src"], "fedex")
        self.assertEqual([n for n, _ in self.posted()], [USPS])
        # the environment wins, and then the page can't change them
        os.environ.update({"GARAGE_UPS_ID": "ups-id", "GARAGE_UPS_SECRET": "ups-secret"})
        self.assertEqual(track.admin_view()["ups"]["from"], "env")
        with self.assertRaises(ValueError):
            track.admin_set("ups", {"id": "ups-id", "secret": "ups-secret"}, "frank")
        os.environ.pop("GARAGE_UPS_ID")
        os.environ.pop("GARAGE_UPS_SECRET")
        # a restored backup on another server (another secret): shown as lost, off
        os.environ["GARAGE_SECRET_KEY"] = "another-secret-entirely"
        v = track.admin_view()
        self.assertEqual((v["ups"]["on"], v["ups"]["lost"]), (False, True))
        os.environ["GARAGE_SECRET_KEY"] = "test-secret-for-sealing-keys"
        self.assertEqual(track.admin_view()["people"], 1)
        self.assertFalse(track.admin_drop("ups")["ups"]["on"])
        self.assertFalse(track.ups_on())
        with self.assertRaises(ValueError):
            track.admin_set("dhl", {}, "frank")

    def test_fedex_in_one_request(self):
        os.environ.update({"GARAGE_FEDEX_ID": "fx-id", "GARAGE_FEDEX_SECRET": "fx-secret"})
        self.orders([{"id": "o1", "number": "111", "date": (date.today() - timedelta(days=200)).isoformat(), "status": "shipped", "by": "frank",
                      "tracking": [{"carrier": "FedEx", "number": FEDEX}, {"carrier": "FedEx", "number": FEDEX2}]}])
        Fake.state[FEDEX] = fedex_result(FEDEX, "OD", "On FedEx vehicle for delivery")
        self.assertEqual(self.refresh(), 2)   # no Ship24 key needed, and old orders are fine (no quota)
        self.assertEqual([c[1] for c in Fake.calls], ["/fedex/oauth/token", "/fedex/track/v1/trackingnumbers"])
        d = track._data()["n"]
        self.assertEqual((d[FEDEX]["ms"], d[FEDEX]["src"]), ("out_for_delivery", "fedex"))
        self.assertEqual(d[FEDEX2]["error"], "FedEx has nothing on it yet")
        v = track.view("bob", self.car)
        self.assertTrue(v["on"] and v["fedex"])
        self.assertFalse(v["needKey"])

    def test_view(self):
        track.set_key("frank", FK)
        with self.assertRaises(store.Denied):
            track.view("eve", self.car)
        v = track.view("bob", self.car)   # bob has no key, but frank's covers the car
        self.assertTrue(v["on"] and v["busy"])
        self.assertFalse(v["ship24"])
        self.assertEqual(v["ship24People"], 1)
        for _ in range(200):   # the background check: both numbers answered and nothing in flight
            if not track._busy and all(n in track._data()["n"] for n in (UPS, USPS)):
                break
            time.sleep(0.05)
        v = track.view("frank", self.car)
        self.assertFalse(v["busy"])
        self.assertEqual(set(v["n"]), {UPS, USPS})
        self.assertEqual(v["n"][UPS]["ms"], "pending")
        self.assertNotIn("tid", v["n"][UPS])
        self.assertNotIn("who", v["n"][UPS])

    def test_run_tidies_old_answers(self):
        track.set_key("frank", FK)
        track._update(lambda d: d["n"].update({"OLDNUMBER123": {"ms": "delivered", "checked": time.time() - 400 * 86400}}))
        track.run()
        self.assertNotIn("OLDNUMBER123", track._data()["n"])
        self.assertEqual(track._data()["n"][UPS]["who"], "frank")   # the car's owner's key, with nobody looking


if __name__ == "__main__":
    unittest.main()
