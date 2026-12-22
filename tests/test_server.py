"""server.py: the recall parser and fetch allow-list, plus a smoke test that starts a real server on a scratch data folder
and goes through sign-in, a car, a save, the activity feed, an invite link and the security checks over HTTP."""
import http.cookiejar
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

import _env
import server


class Image(unittest.TestCase):
    def test_dockerfile_copies_every_module(self):
        """The image copies the server's .py files by name: a new module missing there crashes the container on start."""
        import ast
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        local = {f[:-3] for f in os.listdir(root) if f.endswith(".py")}
        need, todo = {"server"}, ["server"]
        while todo:   # everything server.py imports from the repo root, and what those import
            with open(os.path.join(root, todo.pop() + ".py"), encoding="utf-8") as f:
                tree = ast.parse(f.read())
            for n in ast.walk(tree):
                names = [a.name for a in n.names] if isinstance(n, ast.Import) else [n.module] if isinstance(n, ast.ImportFrom) and n.module else []
                for m in names:
                    m = m.split(".")[0]
                    if m in local and m not in need:
                        need.add(m)
                        todo.append(m)
        with open(os.path.join(root, "Dockerfile"), encoding="utf-8") as f:
            docker = f.read()
        copied = {w[:-3] for line in docker.splitlines() if line.startswith("COPY ") for w in line.split() if w.endswith(".py")}
        self.assertEqual(sorted(need - copied), [], "add these to the Dockerfile's COPY line")


class Recalls(unittest.TestCase):
    def test_parse(self):
        doc = {"Count": 3, "results": [
            {"NHTSACampaignNumber": "95V123000", "ReportReceivedDate": "26/03/1995", "Component": "FUEL SYSTEM, GASOLINE",
             "Summary": "Fuel  can\n leak", "Consequence": "Fire", "Remedy": "Replace the hose", "parkOutSide": True},
            {"NHTSACampaignNumber": "97V001000", "ReportReceivedDate": "1997-02-03T00:00:00Z", "Component": "BRAKES"},
            {"NHTSACampaignNumber": "97V001000"}, {"Component": "no campaign number"}, "junk"]}
        out = server.parse_recalls(doc)
        self.assertEqual([r["id"] for r in out], ["97V001000", "95V123000"])   # newest first, no repeats
        self.assertEqual(out[1]["date"], "1995-03-26")
        self.assertEqual(out[1]["summary"], "Fuel can leak")
        self.assertTrue(out[1]["parkOutside"])
        self.assertEqual(server.parse_recalls({}), [])
        self.assertEqual(server.parse_recalls(None), [])

    def test_model_fallback(self):
        calls = []
        real = server.http_get
        server.http_get = lambda url, timeout=20: (calls.append(url), json.dumps({"results": [] if "XLT" in url else [{"NHTSACampaignNumber": "10V1"}]}))[1]
        try:
            r = server.recalls(2010, "Ford", "F-150 XLT")
        finally:
            server.http_get = real
        self.assertEqual(r["query"]["model"], "F-150")
        self.assertEqual(len(calls), 2)
        with self.assertRaises(ValueError):
            server.recalls("", "Ford", "F-150")

    def test_fetch_allow_list(self):
        server._store_url("https://api.nhtsa.gov/recalls/recallsByVehicle?make=x&model=y&modelYear=2000")
        for bad in ("http://api.nhtsa.gov/x", "https://api.nhtsa.gov:8443/x", "https://user@api.nhtsa.gov/x", "https://127.0.0.1/x",
                    "https://evil.example/x", "file:///etc/passwd"):
            with self.assertRaises(ValueError):
                server._store_url(bad)



class LinkPreview(unittest.TestCase):
    """/api/unfurl: the cards for links in notes (owner request 53)."""
    def setUp(self):
        server.UNFURL.clear()
        self.saved = (server.check_link, server.fetch_page, server._link_opener)

    def tearDown(self):
        server.check_link, server.fetch_page, server._link_opener = self.saved
        server.UNFURL.clear()

    def test_youtube_ids(self):
        for u in ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?t=5", "https://m.youtube.com/watch?feature=x&v=dQw4w9WgXcQ",
                  "https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube.com/embed/dQw4w9WgXcQ"):
            self.assertEqual(server.youtube_id(u), "dQw4w9WgXcQ", u)
        for u in ("https://www.youtube.com/channel/abc", "https://example.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/short"):
            self.assertEqual(server.youtube_id(u), "", u)

    def test_private_addresses_are_refused(self):
        for u in ("http://127.0.0.1/x", "http://localhost:8765/api/me", "file:///etc/passwd", "https://10.0.0.5/"):
            with self.assertRaises(ValueError):
                server.unfurl(u)

    def test_page_card(self):
        import urllib.parse as up
        server.check_link = lambda u: up.urlsplit(u)
        calls = []
        page = """<html><head><title>Plain title</title><meta property="og:title" content="Brake &amp; rotor guide">
            <meta name="description" content="How to   swap rotors.">
            <meta property="og:image" content="/img/rotor.jpg"><meta property="og:site_name" content="Garage Tips">
            <link rel="shortcut icon" href="/fav.png"></head></html>"""
        server.fetch_page = lambda u: (calls.append(u), ("https://tips.example/guides/rotors", page))[1]
        j = server.unfurl("https://tips.example/rotors")
        self.assertEqual((j["title"], j["desc"], j["site"]), ("Brake & rotor guide", "How to swap rotors.", "Garage Tips"))
        self.assertEqual(j["img"], "https://tips.example/img/rotor.jpg")
        self.assertEqual(j["icon"], "https://tips.example/fav.png")
        server.unfurl("https://tips.example/rotors")
        self.assertEqual(len(calls), 1, "kept for a while")
        server.fetch_page = lambda u: ("https://x.example/", '<meta property="og:image" content="javascript:alert(1)">')
        self.assertEqual(server.unfurl("https://x.example/")["img"], "")

    def test_blocked_stores_and_youtube(self):
        import urllib.parse as up
        server.check_link = lambda u: up.urlsplit(u)
        def nope(u):
            raise AssertionError("must not fetch " + u)
        server.fetch_page = nope
        j = server.unfurl("https://www.amazon.com/dp/B000123")
        self.assertTrue(j["blocked"])
        self.assertEqual(j["title"], "")

        class Down:
            def open(self, *a, **k):
                raise OSError("offline")
        server._link_opener = Down()
        j = server.unfurl("https://youtu.be/dQw4w9WgXcQ")
        self.assertEqual((j["video"], j["site"]), ("dQw4w9WgXcQ", "YouTube"))
        self.assertTrue(j["img"].startswith("https://i.ytimg.com/vi/dQw4w9WgXcQ/"))

    def test_csp_allows_the_video_player_only(self):
        csp = server.app_csp()
        frame = [d for d in csp.split("; ") if d.startswith("frame-src")][0]
        self.assertEqual(frame, "frame-src 'self' https://www.youtube-nocookie.com")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(os.name == "nt", "Windows has no SIGTERM to send; CI (Linux) runs it")
class CleanStop(unittest.TestCase):
    def test_sigterm_stops_at_once(self):
        """Docker stops the container with SIGTERM: the server has to exit by itself, quickly (an update used to wait 10 s for a kill)."""
        import signal
        d = tempfile.mkdtemp(dir=_env.TMP)
        port = free_port()
        env = dict(os.environ, GARAGE_PORT=str(port), GARAGE_DATA=os.path.join(d, "data"), GARAGE_MANUALS=os.path.join(d, "manuals"),
                   GARAGE_ADMIN_USER="tester", GARAGE_ADMIN_PASSWORD="test-password-1", GARAGE_BACKUPS="off", GARAGE_TRACKING="off")
        os.makedirs(env["GARAGE_MANUALS"], exist_ok=True)
        proc = subprocess.Popen([sys.executable, "-u", os.path.join(_env.ROOT, "server.py")], cwd=_env.ROOT, env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            for _ in range(150):
                try:
                    urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1).read()
                    break
                except Exception:
                    time.sleep(0.2)
            t = time.time()
            proc.send_signal(signal.SIGTERM)
            out, _ = proc.communicate(timeout=8)
            self.assertLess(time.time() - t, 6)
            self.assertEqual(proc.returncode, 0)
            self.assertIn("Peeg stopped.", out)
        finally:
            if proc.poll() is None:
                proc.kill()


class Smoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp(dir=_env.TMP)
        cls.port = free_port()
        env = dict(os.environ, GARAGE_PORT=str(cls.port), GARAGE_DATA=os.path.join(cls.dir, "data"), GARAGE_MANUALS=os.path.join(cls.dir, "manuals"),
                   GARAGE_ADMIN_USER="tester", GARAGE_ADMIN_PASSWORD="test-password-1", GARAGE_LEMON_URL="http://127.0.0.1:9", GARAGE_BACKUPS="off",
                   PYTHONUNBUFFERED="1")
        os.makedirs(env["GARAGE_MANUALS"], exist_ok=True)
        cls.log = open(os.path.join(cls.dir, "server.log"), "w")
        cls.proc = subprocess.Popen([sys.executable, "-u", os.path.join(_env.ROOT, "server.py")], cwd=_env.ROOT, env=env, stdout=cls.log, stderr=subprocess.STDOUT)
        cls.base = f"http://127.0.0.1:{cls.port}"
        for _ in range(150):
            try:
                urllib.request.urlopen(cls.base + "/api/health", timeout=1).read()
                break
            except Exception:
                if cls.proc.poll() is not None:
                    break
                time.sleep(0.2)
        else:
            cls.tearDownClass()
            raise RuntimeError("server didn't start")
        if cls.proc.poll() is not None:
            cls.log.close()
            raise RuntimeError("server exited: " + open(os.path.join(cls.dir, "server.log")).read()[-2000:])

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(10)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        cls.log.close()

    def client(self):
        return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, opener, method, path, body=None, header=True):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if header:
            req.add_header("X-Garage", "1")
        try:
            with opener.open(req, timeout=10) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if r.headers.get_content_type() == "application/json" else raw), r.headers
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw), e.headers
            except ValueError:
                return e.code, raw, e.headers

    def login(self, user="tester", password="test-password-1"):
        c = self.client()
        st, j, _ = self.call(c, "POST", "/api/auth/login", {"user": user, "password": password})
        self.assertEqual(st, 200, j)
        return c

    def test_signed_out(self):
        c = self.client()
        st, _, _ = self.call(c, "GET", "/api/garage")
        self.assertEqual(st, 401)
        st, j, _ = self.call(c, "POST", "/api/auth/login", {"user": "tester", "password": "wrong"})
        self.assertEqual(st, 401)
        for public in ("/login.html", "/sw.js", "/api/health"):
            self.assertEqual(self.call(c, "GET", public)[0], 200, public)

    def test_writes_need_the_header(self):
        c = self.login()
        st, _, _ = self.call(c, "POST", "/api/cars", {"name": "No header"}, header=False)
        self.assertEqual(st, 403)

    def test_app_page_has_csp(self):
        c = self.login()
        st, _, h = self.call(c, "GET", "/")
        self.assertEqual(st, 200)
        self.assertIn("script-src", h.get("Content-Security-Policy", ""))

    def test_car_save_activity(self):
        c = self.login()
        st, car, _ = self.call(c, "POST", "/api/cars", {"name": "Smoke car", "year": 1994, "make": "Cadillac", "model": "Fleetwood"})
        self.assertEqual(st, 200, car)
        cid = car["id"]
        st, ws, _ = self.call(c, "GET", f"/api/cars/{cid}/workspace")
        self.assertEqual(st, 200)
        n = {"id": "n1", "title": "Smoke note", "body": "", "created": _env.stamp(0), "updated": _env.stamp(0)}
        st, j, _ = self.call(c, "PUT", f"/api/cars/{cid}/workspace", {"rev": ws["rev"], "doc": {"notes": [n], "schedule": [], "photos": [], "trash": []}})
        self.assertEqual(st, 200, j)
        st, feed, _ = self.call(c, "GET", f"/api/cars/{cid}/activity")
        self.assertEqual(st, 200)
        self.assertEqual((feed[0]["user"], feed[0]["action"], feed[0]["title"]), ("tester", "added", "Smoke note"))
        self.assertEqual(self.call(self.client(), "GET", f"/api/cars/{cid}/activity")[0], 401)

    def test_presence(self):
        """request 50: the Accounts page shows who is on Peeg now and their last edit (not sign-ins, car switches or blackjack)"""
        admin = self.login()
        st, j, _ = self.call(admin, "POST", "/api/admin/users", {"user": "presence1", "password": "presence-pass-1", "admin": False})
        self.assertEqual(st, 200, j)
        row = lambda: next(u for u in self.call(admin, "GET", "/api/admin/users")[1] if u["user"] == "presence1")
        self.assertEqual((row()["online"], row()["lastEdit"]), (False, None))
        c = self.login("presence1", "presence-pass-1")
        self.assertEqual(self.call(c, "GET", "/api/garage")[0], 200)
        self.assertTrue(row()["online"])
        self.assertIsNone(row()["lastEdit"], "signing in is not an edit")
        st, car, _ = self.call(c, "POST", "/api/cars", {"name": "Presence car", "year": 2002, "make": "Subaru", "model": "Impreza"})
        self.assertEqual(st, 200, car)
        self.assertEqual(row()["lastEdit"]["car"], None)
        self.assertEqual(self.call(c, "PUT", f"/api/cars/{car['id']}", {"mileage": "1000"})[0], 200)
        e = row()["lastEdit"]
        self.assertEqual((e["car"], e["carName"]), (car["id"], "Presence car"))
        self.call(c, "PUT", "/api/garage", {"active": car["id"]})
        self.assertEqual(self.call(c, "PUT", f"/api/cars/{car['id']}", {"no": 1})[0], 200)
        self.assertEqual(self.call(admin, "DELETE", "/api/admin/users/presence1")[0], 200)
        self.assertFalse(any(u["user"] == "presence1" for u in self.call(admin, "GET", "/api/admin/users")[1]))

    def test_wrapped_route(self):
        """request 45: Peeg Wrapped is out in December / January from 2027; an admin can preview any year"""
        import wrapped
        c = self.login()
        st, me, _ = self.call(c, "GET", "/api/me")
        self.assertEqual(st, 200)
        self.assertEqual(me["wrapped"], wrapped.current_year())
        year = wrapped.current_year() or 2026
        if not wrapped.current_year():
            st, j, _ = self.call(c, "GET", f"/api/wrapped?year={year}")
            self.assertEqual(st, 403, j)
        st, j, _ = self.call(c, "GET", f"/api/wrapped?year={year}&preview=1&tz=300")
        self.assertEqual(st, 200, j)
        self.assertEqual((j["year"], j["user"]), (year, "tester"))
        self.assertIn("persona", j)
        self.assertEqual(self.call(c, "GET", "/api/wrapped?year=abc")[0], 400)
        self.assertEqual(self.call(self.client(), "GET", f"/api/wrapped?year={year}")[0], 401)

    def test_invite_flow(self):
        admin = self.login()
        st, j, _ = self.call(admin, "POST", "/api/admin/invites", {"roles": [], "days": 7, "note": "smoke"})
        self.assertEqual(st, 200, j)
        token = j["link"].split("invite=")[1]
        guest = self.client()
        st, info, _ = self.call(guest, "GET", "/api/auth/invite?t=" + token)
        self.assertEqual((st, info["by"]), (200, "tester"))
        st, j, _ = self.call(guest, "POST", "/api/auth/invite", {"token": token, "user": "guest", "password": "guest-password"})
        self.assertEqual(st, 200, j)
        st, me, _ = self.call(guest, "GET", "/api/auth/status")
        self.assertEqual(me["user"], "guest")
        st, j, _ = self.call(self.client(), "POST", "/api/auth/invite", {"token": token, "user": "second", "password": "second-password"})
        self.assertEqual(st, 403)   # used up
        self.assertEqual(self.call(guest, "GET", "/api/admin/invites")[0], 403)   # not an admin

    def test_guessing_the_current_password_is_slowed(self):   # request 56
        admin = self.login()
        self.call(admin, "POST", "/api/admin/users", {"user": "pwuser", "password": "pwuser-password"})
        c = self.login("pwuser", "pwuser-password")
        got = [self.call(c, "POST", "/api/auth/password", {"old": f"guess-{i}", "new": "another-password"})[0] for i in range(7)]
        self.assertEqual((got[0], got[-1]), (403, 429))

    def test_encoded_manual_address_keeps_the_sandbox(self):   # request 56
        c = self.login()
        for path in ("/m/none/x.html", "/%6d/none/x.html", "/m%2Fnone/x.html"):
            self.assertIn("sandbox", self.call(c, "GET", path)[2].get("Content-Security-Policy", ""), path)

    def test_locations_routes(self):
        admin = self.login()
        self.call(admin, "POST", "/api/admin/users", {"user": "locuser", "password": "locuser-password"})
        c = self.login("locuser", "locuser-password")
        st, j, _ = self.call(c, "GET", "/api/locations")
        self.assertEqual(st, 200, j)
        self.assertEqual((len(j["locations"]), j["limit"], j["locations"][0]["own"]), (1, 5, True))
        st, loc, _ = self.call(c, "POST", "/api/locations", {"name": "Smoke shop", "members": ["tester"]})
        self.assertEqual(st, 200, loc)
        st, j, _ = self.call(c, "PUT", f"/api/locations/{loc['id']}", {"bins": [{"name": "Drawer"}]})
        self.assertEqual((st, j["location"]["bins"][0]["name"]), (200, "Drawer"))
        self.assertEqual(self.call(c, "PUT", f"/api/locations/{loc['id']}", {"members": ["locuser"]}, header=False)[0], 403)   # X-Garage
        self.assertEqual(self.call(c, "POST", "/api/groups", {"name": "Mine", "members": []})[0], 403)   # groups: admins only now
        self.assertEqual(self.call(c, "DELETE", f"/api/locations/{loc['id']}")[0], 200)

    def test_notify_routes(self):
        # Discord's button clicks: no session or X-Garage, but nothing gets through without a valid signature
        st, j, _ = self.call(self.client(), "POST", "/api/discord/interactions", {"type": 1}, header=False)
        self.assertEqual((st, j.get("error")), (401, "invalid request signature"))
        admin = self.login()
        self.call(admin, "POST", "/api/admin/users", {"user": "ntuser", "password": "ntuser-password"})
        c = self.login("ntuser", "ntuser-password")
        st, j, _ = self.call(c, "GET", "/api/notify")
        self.assertEqual((st, j["linked"], j["mode"], j["ready"]["send"]), (200, None, "off", False))
        self.assertEqual(self.call(c, "GET", "/api/admin/notify")[0], 403)
        self.assertEqual(self.call(c, "PUT", "/api/notify", {"mode": "dm"})[0], 400)   # link Discord first
        st, j, _ = self.call(admin, "GET", "/api/admin/notify")
        self.assertEqual((st, j["urls"]["interactions"]), (200, self.base + "/api/discord/interactions"))


if __name__ == "__main__":
    unittest.main()
