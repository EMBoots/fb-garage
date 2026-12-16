"""Live package tracking for RockAuto orders (request 52 follow-ups).

UPS / FedEx / USPS don't let a website look packages up by scraping their pages (they block bots), and since April 2026 USPS only
gives its tracking API to the shipper of a package or to paid, contracted providers. So the server asks, per number:

- **UPS** numbers → UPS's own Tracking API with the site's keys (an app on developer.ups.com; OAuth client credentials). Free with a
  UPS account; no per-number quota to look after.
- **FedEx** numbers → FedEx's Track API with the site's keys (a project on developer.fedex.com), up to 30 numbers a request.
- The site's UPS / FedEx keys are typed in by an admin (Accounts › Package tracking; owner's choice: "I don't exactly want that in the
  docker compose yml") and kept sealed in `data/tracking-config.json` = `{ ups|fedex: { id, box (the sealed secret), last4, test, set,
  by } }` (`admin_view`, `admin_set` checks them by asking for a token first, `admin_drop`). `GARAGE_UPS_ID` + `_SECRET` /
  `GARAGE_FEDEX_ID` + `_SECRET` in the environment still work and win (`_cred`); the page then just says so.
- **Everything else** (USPS, OnTrac, DHL…, and UPS / FedEx while those aren't set up) → **Ship24**, with a person's **own** API key
  (owner's choice: "each user can link their own Ship24 account", so nobody shares one free plan of 10 new numbers a month). Keys are
  linked in the app (your name › Package tracking…) and stored sealed in `data/users/<user>/track-key.json`. The key itself never
  goes back to the browser (only its last 4 characters).
- **Sealing** (`seal` / `unseal`: an HMAC-SHA256 stream + MAC, stdlib only) uses `GARAGE_SECRET_KEY` when it's set (16+ characters),
  else `data/secret.key`, a random secret the server makes for itself the first time (`_master`). That file is left out of backups
  (backup.py `SKIP_FILES`), so a backup zip holds only sealed boxes; after restoring onto a new server, people link their keys again
  and the admin types the UPS / FedEx keys again (the pages say so: `lost`).
  Whose key pays for a new number: the person who added the order, else whoever is looking at it, else the car's owner, then the
  people it's shared with (`_payers`); a tracker is read again (free) with the key that made it (`rec.who`).
- Ship24's per-shipment plan counts each **new** tracking number once (`POST /trackers/track` makes a tracker); reading a tracker's
  results again (`GET /trackers/<id>/results`) is free. So a number only gets a tracker while its order is on the way and dated in
  the last `MAX_AGE_DAYS`, and never once it's delivered.
- Answers are kept in `data/tracking.json` = `{ n: { number: rec }, keys: { user: { err, hard, hardAt, quotaOut: "YYYY-MM", used:
  { "YYYY-MM": n } } }, state: { errs: { ups|fedex: { err, at } }, lastRun } }`; a rec = `{ src: ups|fedex|ship24, who (Ship24 key
  owner), tid, ms (a Ship24-style milestone), text, where, at (event time), eta, done (delivered date), events: [{at, text, where, ms}],
  checked (epoch), made (epoch), error }`.
- The background thread (`start`) checks every number on the way, every `GARAGE_TRACK_HOURS` (2); opening the orders page asks for
  numbers whose answer is older than `STALE` (`view`), Refresh asks again. The browser marks a package delivered when its rec has
  `done` (ui/orders.js `applyLive`), so the shopping-list rules live in one place.
Test overrides: `GARAGE_TRACK_API` (Ship24), `GARAGE_UPS_API`, `GARAGE_FEDEX_API`; `GARAGE_TRACKING=off` stops the background check.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import date, datetime

import store

UA = "Peeg-garage/1.0 (+self-hosted)"
STALE = 25 * 60            # an answer older than this is asked again when someone opens the orders
FORCE_GAP = 60             # Refresh: not more often than this per number
MAX_AGE_DAYS = 60          # no new Ship24 tracker for orders older than this (quota)
KEEP_DAYS = 150            # answers for numbers nobody has asked about for this long are dropped
HARD_WAIT = 24 * 3600      # a refused Ship24 key isn't tried again for this long (or until it's linked again)
FREE = 10                  # new numbers a month on Ship24's free plan (shown in the app)
NUM_RE = re.compile(r"[A-Z0-9]{8,40}")
TID_RE = re.compile(r"[A-Za-z0-9-]{8,64}")
KEY_RE = re.compile(r"[A-Za-z0-9_.\-]{16,200}")
LIVE = ("ordered", "shipped", "delivered")
NAMES = {"ups": "UPS", "fedex": "FedEx", "ship24": "Ship24"}
_lk = threading.RLock()
_busy = set()              # numbers being asked right now
_tok = {}                  # ups / fedex → (access token, expires at)


def _env(k):
    return os.environ.get(k, "").strip()


SANDBOX = {"ups": "https://wwwcie.ups.com", "fedex": "https://apis-sandbox.fedex.com"}
LIVE_API = {"ups": "https://onlinetools.ups.com", "fedex": "https://apis.fedex.com"}
ID_RE = re.compile(r"[A-Za-z0-9_.\-]{4,200}")


def _cfg_path():
    return store.p("tracking-config.json")


def _cfg():
    c = store.read_json(_cfg_path(), {})
    return c if isinstance(c, dict) else {}


def _env_cred(src):
    k = src.upper()
    i, s = _env(f"GARAGE_{k}_ID"), _env(f"GARAGE_{k}_SECRET")
    return (i, s) if i and s else None


def _cred(src):
    """(id, secret, from) for UPS / FedEx: the environment first, else what an admin typed in (Accounts › Package tracking); or None"""
    e = _env_cred(src)
    if e:
        return e + ("env",)
    c = _cfg().get(src)
    if isinstance(c, dict) and c.get("id"):
        s = unseal(c.get("box"))
        if s:
            return (str(c["id"]), s, "site")
    return None


def ups_on():
    return _cred("ups") is not None


def fedex_on():
    return _cred("fedex") is not None


def _api_of(src, test=None):
    """the service address: a stand-in from the environment (tests), else the test server for test keys, else the real one"""
    over = _env(f"GARAGE_{src.upper()}_API")
    if over:
        return over.rstrip("/")
    if test is None:
        c = _cfg().get(src)
        test = bool(isinstance(c, dict) and c.get("test")) and not _env_cred(src)
    return SANDBOX[src] if test else LIVE_API[src]


def _ship24_api():
    return (_env("GARAGE_TRACK_API") or "https://api.ship24.com/public/v1").rstrip("/")


def _ups_api():
    return _api_of("ups")


def _fedex_api():
    return _api_of("fedex")


def _path():
    return store.p("tracking.json")


def _data():
    d = store.read_json(_path(), {})
    d = d if isinstance(d, dict) else {}
    for k in ("n", "keys", "state"):
        if not isinstance(d.get(k), dict):
            d[k] = {}
    if not isinstance(d["state"].get("errs"), dict):
        d["state"]["errs"] = {}
    return d


def _update(fn):
    with _lk:
        d = _data()
        out = fn(d)
        store.write_json(_path(), d, backup=False)
        return out


def _month():
    return date.today().strftime("%Y-%m")


# ---------------------------------------------------------------- people's Ship24 keys, sealed
_made = {}                 # secret.key path → its text, once read


def _secret_path():
    return store.p("secret.key")


def _file_secret():
    """data/secret.key: made once with a random secret (not in backups); None when the data folder can't be written"""
    path = _secret_path()
    with _lk:
        if path in _made:
            return _made[path]
        s = ""
        try:
            with open(path, encoding="utf-8") as f:
                s = f.read().strip()
        except FileNotFoundError:
            pass
        except OSError:
            return None
        if len(s) < 16:
            s = secrets.token_urlsafe(48)
            try:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    f.write(s + "\n")
            except OSError:
                return None
        _made[path] = s
        return s


def _secret_from():
    return "env" if len(_env("GARAGE_SECRET_KEY")) >= 16 else "file"


def _master():
    s = _env("GARAGE_SECRET_KEY")
    if len(s) < 16:
        s = _file_secret()
    return hashlib.sha256(b"peeg-secret|" + s.encode()).digest() if s else None


def keys_ready():
    """can keys be sealed? (GARAGE_SECRET_KEY, else data/secret.key, which the server makes itself)"""
    return _master() is not None


def _sub(label):
    return hmac.new(_master(), label, hashlib.sha256).digest()


def _stream(k, nonce, n):
    out, i = bytearray(), 0
    while len(out) < n:
        out += hmac.new(k, nonce + i.to_bytes(4, "big"), hashlib.sha256).digest()
        i += 1
    return bytes(out[:n])


def seal(text):
    if not keys_ready():
        raise ValueError("can't keep keys on this server: the data folder can't be written")
    nonce, p = secrets.token_bytes(16), text.encode()
    c = bytes(a ^ b for a, b in zip(p, _stream(_sub(b"enc"), nonce, len(p))))
    return base64.b64encode(nonce + c + hmac.new(_sub(b"mac"), nonce + c, hashlib.sha256).digest()).decode()


def unseal(blob):
    """the text, or None when it can't be opened (sealed with another secret, or changed)"""
    if not keys_ready():
        return None
    try:
        raw = base64.b64decode(str(blob or ""), validate=True)
    except ValueError:
        return None
    if len(raw) < 49:
        return None
    nonce, c, tag = raw[:16], raw[16:-32], raw[-32:]
    if not hmac.compare_digest(tag, hmac.new(_sub(b"mac"), nonce + c, hashlib.sha256).digest()):
        return None
    try:
        return bytes(a ^ b for a, b in zip(c, _stream(_sub(b"enc"), nonce, len(c)))).decode()
    except UnicodeDecodeError:
        return None


def _key_path(user):
    u = store.norm_user(user)
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,31}", u):
        raise ValueError("bad user")
    return store.p("users", u, "track-key.json")


def key_of(user):
    """a person's Ship24 API key, or ''"""
    if not user:
        return ""
    try:
        d = store.read_json(_key_path(user), None)
    except (ValueError, OSError):
        return ""
    return (unseal(d.get("box")) or "") if isinstance(d, dict) else ""


def key_view(user):
    """GET /api/tracking/key: what the person's own Ship24 link looks like (never the key itself)"""
    u = store.norm_user(user)
    info = store.read_json(_key_path(u), None) or {}
    has = bool(key_of(u))
    k = _data()["keys"].get(u) or {}
    return {"ready": keys_ready(), "has": has, "last4": info.get("last4", "") if has else "", "added": info.get("added", "") if has else "",
            "lost": bool(info) and not has,   # saved, but the secret changed since (a restored backup): link it again
            "used": int((k.get("used") or {}).get(_month(), 0)), "free": FREE, "quotaOut": has and k.get("quotaOut") == _month(),
            "err": k.get("err", "") if has else "", "ups": ups_on(), "fedex": fedex_on()}


def set_key(user, raw):
    """PUT /api/tracking/key: check the key with Ship24 (listing trackers costs nothing), then keep it sealed. ValueError = say why."""
    if not keys_ready():
        raise ValueError("This server can't keep keys: its data folder can't be written")
    k = str(raw or "").strip()
    if not KEY_RE.fullmatch(k):
        raise ValueError("That doesn't look like a Ship24 API key: copy it from Ship24's dashboard › Developers › API keys")
    try:
        _ship24("GET", "/trackers?page=1&limit=1", k, timeout=30)
    except TrackError as e:
        if e.status == 401 or e.code.startswith("auth"):
            raise ValueError("Ship24 says that key isn't right: check you copied all of it")
        if e.status == 0:
            raise ValueError("Couldn't reach Ship24 to check the key; try again in a minute")
        # anything else (no plan picked yet, …) still means Ship24 knows the key; the first lookup says what's wrong
    u = store.norm_user(user)
    store.write_json(_key_path(u), {"box": seal(k), "last4": k[-4:], "added": store.now()}, backup=False)

    def clear(d):
        rec = d["keys"].setdefault(u, {})
        for x in ("err", "hard", "hardAt"):
            rec.pop(x, None)
    _update(clear)
    return key_view(u)


def drop_key(user):
    u = store.norm_user(user)
    try:
        os.remove(_key_path(u))
    except FileNotFoundError:
        pass
    _update(lambda d: d["keys"].pop(u, None))
    return key_view(u)


# ---------------------------------------------------------------- which numbers
def _order_day(o):
    s = str(o.get("date") or o.get("created") or "")[:10]
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def numbers_of(car_id):
    """the tracking numbers on a car's orders: { number: { carrier, done, fresh, by: [who added the order] } } (done = marked
    delivered in Peeg, fresh = the order is recent enough to start a Ship24 tracker for)"""
    out = {}
    ws = store.get_workspace(car_id)
    for o in ws.get("orders") or []:
        if not isinstance(o, dict) or o.get("status") not in LIVE:
            continue
        day = _order_day(o)
        fresh = day is None or (date.today() - day).days <= MAX_AGE_DAYS
        for t in o.get("tracking") or []:
            if not isinstance(t, dict):
                continue
            n = re.sub(r"\s", "", str(t.get("number") or "")).upper()
            if not NUM_RE.fullmatch(n):
                continue
            done = o.get("status") == "delivered" or t.get("st") == "delivered"
            prev = out.get(n)
            by = list(prev["by"]) if prev else []
            if o.get("by") and str(o["by"]) not in by:
                by.append(str(o["by"]))
            out[n] = {"carrier": str(t.get("carrier") or ""), "done": done and (not prev or prev["done"]),
                      "fresh": fresh or bool(prev and prev["fresh"]), "by": by}
    return out


def people_of(car):
    """the car's owner, then the people it's shared with"""
    car = car or {}
    return [x for x in [car.get("owner")] + [s.get("user") for s in car.get("shares") or [] if isinstance(s, dict)] if x]


def _carrier(n, given):
    g = str(given or "").strip().lower()
    if n.startswith("1Z") or g == "ups":
        return "ups"
    return "fedex" if g == "fedex" else g


def _usable(d, user, new):
    """can this person's Ship24 key be used now (new = to start a tracker, which costs one of the month's numbers)?"""
    k = d["keys"].get(user) or {}
    if k.get("hard") and time.time() - float(k.get("hardAt") or 0) < HARD_WAIT:
        return False
    if new and k.get("quotaOut") == _month():
        return False
    return bool(key_of(user))


def _payers(info, viewer, people):
    seen, out = set(), []
    for u in list(info.get("by") or []) + [viewer] + list(people or []):
        if u and u not in seen:
            seen.add(u)
            out.append(u)
    return out


def _route(n, info, rec, d, viewer=None, people=()):
    """→ (source, whose Ship24 key) for asking about this number now, or (None, '') when nothing can"""
    c = _carrier(n, info.get("carrier"))
    if c == "ups" and ups_on():
        return "ups", ""
    if c == "fedex" and fedex_on():
        return "fedex", ""
    who = rec.get("who") or ""
    if rec.get("tid") and who and _usable(d, who, False):
        return "ship24", who   # read again with the key that made it: free
    if not info.get("fresh"):
        return None, ""
    for u in _payers(info, viewer, people):
        if _usable(d, u, True):
            return "ship24", u
    return None, ""


# ---------------------------------------------------------------- talking to the services
class TrackError(Exception):
    def __init__(self, status, code, message, src="ship24"):
        super().__init__(message)
        self.status, self.code, self.src = status, code, src


def _err_of(raw):
    """(code, message) from Ship24's / FedEx's { errors: [...] }, UPS's { response: { errors: [...] } } or OAuth's { error, … }"""
    try:
        j = json.loads(raw)
    except ValueError:
        return "", ""
    if not isinstance(j, dict):
        return "", ""
    errs = j.get("errors")
    if not errs and isinstance(j.get("response"), dict):
        errs = j["response"].get("errors")
    if isinstance(errs, list) and errs and isinstance(errs[0], dict):
        return str(errs[0].get("code") or ""), str(errs[0].get("message") or "")
    if j.get("error"):
        return str(j["error"]), str(j.get("error_description") or j.get("message") or "")
    return "", str(j.get("message") or "")


def _http(src, method, url, headers=None, body=None, form=None, timeout=60):
    data, h = None, {"Accept": "application/json", "User-Agent": UA, **(headers or {})}
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        h["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read(4 * 1024 * 1024)
            return json.loads(raw.decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raw = e.read(64 * 1024).decode("utf-8", "replace")
        code, msg = _err_of(raw)
        raise TrackError(e.code, code, msg or raw.strip()[:200] or str(e.reason), src)
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise TrackError(0, "network", f"couldn't reach {NAMES[src]} ({e.__class__.__name__})", src)


def _ship24(method, path, key, body=None, timeout=70):
    return _http("ship24", method, _ship24_api() + path, {"Authorization": "Bearer " + key}, body=body, timeout=timeout)


def _token(src, renew=False):
    with _lk:
        t = _tok.get(src)
        if t and not renew and t[1] > time.time() + 60:
            return t[0]
    c = _cred(src)
    if not c:
        raise TrackError(401, "auth", f"{NAMES[src]} isn't set up on this site", src)
    tok, life = _new_token(src, c[0], c[1], _api_of(src))
    with _lk:
        _tok[src] = (tok, time.time() + life)
    return tok


def _new_token(src, cid, secret, base):
    """(access token, seconds it lasts) from UPS / FedEx for these keys; TrackError when they're turned down"""
    if src == "ups":
        basic = base64.b64encode(f"{cid}:{secret}".encode()).decode()
        j = _http("ups", "POST", base + "/security/v1/oauth/token", {"Authorization": "Basic " + basic},
                  form={"grant_type": "client_credentials"}, timeout=30)
    else:
        j = _http("fedex", "POST", base + "/oauth/token", form={"grant_type": "client_credentials",
                  "client_id": cid, "client_secret": secret}, timeout=30)
    tok = str((j or {}).get("access_token") or "")
    if not tok:
        raise TrackError(401, "auth", "no access token in the answer", src)
    try:
        life = float(j.get("expires_in") or 3600)
    except (TypeError, ValueError):
        life = 3600.0
    return tok, life


# ---------------------------------------------------------------- the site's UPS / FedEx keys (Accounts › Package tracking)
def admin_view():
    """GET /api/admin/tracking: how UPS / FedEx / the sealing are set up (never a secret, only its last 4 characters)"""
    cfg, d = _cfg(), _data()
    out = {"secretFrom": _secret_from(), "ready": keys_ready(), "people": 0}
    for src in ("ups", "fedex"):
        c = cfg.get(src) if isinstance(cfg.get(src), dict) else {}
        env = bool(_env_cred(src))
        on = _cred(src) is not None
        out[src] = {"on": on, "from": "env" if env else ("site" if on else ""), "id": "" if env else str(c.get("id") or ""),
                    "last4": "" if env else str(c.get("last4") or ""), "test": bool(c.get("test")) and not env,
                    "set": "" if env else str(c.get("set") or ""), "by": "" if env else str(c.get("by") or ""),
                    "lost": bool(c.get("id")) and not env and not on,
                    "err": (d["state"]["errs"].get(src) or {}).get("err", "") if on else ""}
    try:
        names = os.listdir(store.p("users"))
    except OSError:
        names = []
    out["people"] = sum(1 for u in names if os.path.isfile(store.p("users", u, "track-key.json")) and key_of(u))
    return out


def _forget_token(src):
    with _lk:
        _tok.pop(src, None)

    def clear(d):
        d["state"]["errs"].pop(src, None)
        for rec in d["n"].values():   # numbers that failed for want of keys are asked again
            if rec.get("src") == src and rec.get("error"):
                rec["checked"] = 0
    _update(clear)


def admin_set(src, body, by):
    """PUT /api/admin/tracking {src, id, secret, test}: check the keys with UPS / FedEx (asking for a token costs nothing), then keep
    them sealed. An empty secret keeps the saved one (to change only the id or the test switch). ValueError = say why."""
    if src not in ("ups", "fedex"):
        raise ValueError("pick UPS or FedEx")
    name = NAMES[src]
    if _env_cred(src):
        raise ValueError(f"{name}'s keys are set in the server's environment (GARAGE_{src.upper()}_ID / _SECRET): change or remove them there")
    if not keys_ready():
        raise ValueError("This server can't keep keys: its data folder can't be written")
    b = body if isinstance(body, dict) else {}
    cid, secret, test = str(b.get("id") or "").strip(), str(b.get("secret") or "").strip(), bool(b.get("test"))
    old = _cfg().get(src) if isinstance(_cfg().get(src), dict) else {}
    if not secret and old.get("id"):
        secret = unseal(old.get("box")) or ""
    label = "Client ID" if src == "ups" else "API Key"
    if not ID_RE.fullmatch(cid):
        raise ValueError(f"That doesn't look like a {name} {label}: copy it from your {name} developer app")
    if not ID_RE.fullmatch(secret):
        raise ValueError(f"Paste the {name} {'Client Secret' if src == 'ups' else 'Secret Key'} too")
    try:
        _new_token(src, cid, secret, _api_of(src, test))
    except TrackError as e:
        if e.status == 0:
            raise ValueError(f"Couldn't reach {name} to check the keys; try again in a minute")
        if e.status in (400, 401, 403) or e.code.startswith("auth") or "NOT.AUTHORIZED" in e.code.upper():
            other = "real (production)" if test else "test"
            raise ValueError(f"{name} turned those keys down: check you copied both, and whether they're {other} keys")
        raise ValueError(f"{name} couldn't check the keys right now ({_explain(e)})")
    with _lk:
        cfg = _cfg()
        cfg[src] = {"id": cid, "box": seal(secret), "last4": secret[-4:], "test": test, "set": store.now(), "by": store.norm_user(by)}
        store.write_json(_cfg_path(), cfg, backup=False)
    _forget_token(src)
    return admin_view()


def admin_drop(src):
    if src not in ("ups", "fedex"):
        raise ValueError("pick UPS or FedEx")
    with _lk:
        cfg = _cfg()
        if cfg.pop(src, None) is not None:
            store.write_json(_cfg_path(), cfg, backup=False)
    _forget_token(src)
    return admin_view()


def _authed(src, method, url, headers=None, body=None, timeout=60):
    """a UPS / FedEx call with an OAuth token (made again once when the service turns it down)"""
    for again in (False, True):
        try:
            return _http(src, method, url, {"Authorization": "Bearer " + _token(src, renew=again), **(headers or {})}, body=body, timeout=timeout)
        except TrackError as e:
            if e.status != 401 or again:
                raise


def _day(s):
    s = str(s or "")
    return s[:10] if re.match(r"\d{4}-\d{2}-\d{2}", s) else ""


def _ymd(s):
    s = str(s or "")
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if re.fullmatch(r"\d{8}", s) else _day(s)


def _finish(ms, events, done, eta, text="", where=""):
    """the rec fields from a parsed answer"""
    events = sorted(events, key=lambda e: e["at"], reverse=True)[:25]
    ms = ms or (events[0]["ms"] if events else "") or "pending"
    if done:
        ms = "delivered"
    elif ms == "delivered":
        done = next((e["at"][:10] for e in events if e["ms"] == "delivered" and e["at"]), "") or date.today().isoformat()
    last = events[0] if events else {}
    return {"ms": ms[:30], "text": (text or last.get("text", ""))[:200], "where": (where or last.get("where", ""))[:120],
            "at": last.get("at", ""), "eta": eta if ms != "delivered" else "", "done": done, "events": events}


def _place(*bits):
    return ", ".join(b for b in (str(x or "").strip() for x in bits) if b)[:120]


# Ship24
def parse(answer, number):
    """Ship24's tracking result → the fields Peeg keeps (see the module docstring)"""
    trs = ((answer or {}).get("data") or {}).get("trackings") or []
    trs = [x for x in trs if isinstance(x, dict)]
    if not trs:
        return None
    tr = next((x for x in trs if str((x.get("tracker") or {}).get("trackingNumber") or "").upper() == number), trs[0])
    sh, ev = tr.get("shipment") or {}, [e for e in tr.get("events") or [] if isinstance(e, dict)]
    ts = (tr.get("statistics") or {}).get("timestamps") or {}
    dl = sh.get("delivery") or {}
    when = lambda e: str(e.get("occurrenceDatetime") or e.get("datetime") or "")[:19]
    events = [{"at": when(e), "text": str(e.get("status") or "")[:200], "where": str(e.get("location") or "")[:120],
               "ms": str(e.get("statusMilestone") or "")[:30]} for e in ev]
    eta = _day(dl.get("estimatedDeliveryDate")) or _day((dl.get("courierEstimatedDeliveryDate") or {}).get("from"))
    out = _finish(str(sh.get("statusMilestone") or ""), events, _day(ts.get("deliveredDatetime")), eta)
    out["tid"] = str((tr.get("tracker") or {}).get("trackerId") or "")[:64]
    return out


def _ask_ship24(number, rec, key):
    """→ (fields, made a new tracker?)"""
    tid = (rec or {}).get("tid") or ""
    if tid and TID_RE.fullmatch(tid):
        try:
            return parse(_ship24("GET", f"/trackers/{tid}/results", key, timeout=30), number), False
        except TrackError as e:
            if e.status != 404:
                raise
    return parse(_ship24("POST", "/trackers/track", key, {"trackingNumber": number}), number), True


# UPS: activity[] newest first, status.type D / I / P / M / X / RS…; out for delivery and pick-up only show in the description
UPS_MS = {"D": "delivered", "DO": "delivered", "DD": "delivered", "I": "in_transit", "P": "in_transit", "W": "in_transit",
          "M": "info_received", "MV": "info_received", "X": "exception", "RS": "exception", "O": "out_for_delivery"}


def _ups_ms(st):
    st = st if isinstance(st, dict) else {}
    d = f"{st.get('description') or ''} {st.get('simplifiedTextDescription') or ''}"
    if re.search(r"out for delivery", d, re.I):
        return "out_for_delivery"
    if re.search(r"ready for (customer )?pick ?up|available for pick ?up|at (the |a )?ups access point", d, re.I):
        return "available_for_pickup"
    if re.search(r"delivery attempt|attempted", d, re.I):
        return "failed_attempt"
    return UPS_MS.get(str(st.get("type") or "").upper(), "in_transit" if d.strip() else "")


def parse_ups(j, number):
    pk = None
    for sh in ((j or {}).get("trackResponse") or {}).get("shipment") or []:
        if not isinstance(sh, dict):
            continue
        for p in sh.get("package") or []:
            if isinstance(p, dict) and (pk is None or str(p.get("trackingNumber") or "").upper() == number):
                pk = p
    if not pk:
        return None
    events = []
    for a in pk.get("activity") or []:
        if not isinstance(a, dict):
            continue
        d, t = _ymd(a.get("date")), str(a.get("time") or "").ljust(6, "0")
        ad = (a.get("location") or {}).get("address") or {}
        st = a.get("status") or {}
        cc = str(ad.get("countryCode") or "")
        events.append({"at": f"{d}T{t[:2]}:{t[2:4]}:{t[4:6]}" if d else "", "text": str(st.get("description") or "")[:200],
                       "where": _place(str(ad.get("city") or "").title(), ad.get("stateProvince"), cc if cc != "US" else ""), "ms": _ups_ms(st)})
    dates = {str(x.get("type") or ""): _ymd(x.get("date")) for x in pk.get("deliveryDate") or [] if isinstance(x, dict)}
    cur = pk.get("currentStatus") or {}
    return _finish(_ups_ms(cur), events, dates.get("DEL", ""), dates.get("RDD") or dates.get("SDD") or "", str(cur.get("description") or ""))


def _ask_ups(number):
    url = f"{_ups_api()}/api/track/v1/details/{urllib.parse.quote(number)}?locale=en_US&returnSignature=false"
    try:
        return parse_ups(_authed("ups", "GET", url, {"transId": uuid.uuid4().hex, "transactionSrc": "peeg"}, timeout=40), number)
    except TrackError as e:
        if e.status == 404:   # "Tracking number information not found"
            return None
        raise


# FedEx: latestStatusDetail.derivedCode DL / OD / IT / HL / DE…, dateAndTimes ACTUAL_DELIVERY / ESTIMATED_DELIVERY, scanEvents
FDX_MS = {"DL": "delivered", "OD": "out_for_delivery", "HL": "available_for_pickup", "HP": "available_for_pickup",
          "DE": "exception", "SE": "exception", "CA": "exception", "RS": "exception", "DY": "exception", "CD": "exception",
          "OC": "info_received", "IN": "info_received", "PX": "info_received", "LP": "info_received"}


def _fdx_ms(code):
    code = str(code or "").upper()
    return FDX_MS.get(code, "in_transit" if code else "")


def _fdx_where(loc):
    loc = loc if isinstance(loc, dict) else {}
    cc = str(loc.get("countryCode") or "")
    return _place(str(loc.get("city") or "").title(), loc.get("stateOrProvinceCode"), cc if cc != "US" else "")


def parse_fedex(tr):
    """one trackResults[] entry → rec fields (None when FedEx doesn't know the number)"""
    if not isinstance(tr, dict) or not tr or (tr.get("error") and not tr.get("latestStatusDetail")):
        return None
    lsd = tr.get("latestStatusDetail") or {}
    events = [{"at": str(e.get("date") or "")[:19], "text": str(e.get("eventDescription") or "")[:200], "where": _fdx_where(e.get("scanLocation")),
               "ms": _fdx_ms(e.get("derivedStatusCode") or e.get("eventType"))} for e in tr.get("scanEvents") or [] if isinstance(e, dict)]
    dt = {str(x.get("type") or ""): x.get("dateTime") for x in tr.get("dateAndTimes") or [] if isinstance(x, dict)}
    win = lambda k: _day(((tr.get(k) or {}).get("window") or {}).get("ends"))
    eta = _day(dt.get("ESTIMATED_DELIVERY")) or win("estimatedDeliveryTimeWindow") or win("standardTransitTimeWindow")
    return _finish(_fdx_ms(lsd.get("derivedCode") or lsd.get("code")), events, _day(dt.get("ACTUAL_DELIVERY")), eta,
                   str(lsd.get("statusByLocale") or lsd.get("description") or ""), _fdx_where(lsd.get("scanLocation")))


def _ask_fedex(numbers):
    """up to 30 numbers in one request → { number: fields | None }"""
    j = _authed("fedex", "POST", _fedex_api() + "/track/v1/trackingnumbers", {"X-locale": "en_US"},
                body={"includeDetailedScans": True, "trackingInfo": [{"trackingNumberInfo": {"trackingNumber": n}} for n in numbers]}, timeout=60)
    out = {}
    for c in ((j or {}).get("output") or {}).get("completeTrackResults") or []:
        if isinstance(c, dict):
            trs = [x for x in c.get("trackResults") or [] if isinstance(x, dict)]
            out[str(c.get("trackingNumber") or "").upper()] = parse_fedex(trs[0]) if trs else None
    return out


# ---------------------------------------------------------------- asking
def _explain(e):
    name = NAMES.get(e.src, e.src)
    if e.src == "ship24":
        if e.status == 401 or e.code.startswith("auth"):
            return "Ship24 says your API key isn't right any more: link it again (your name › Package tracking)"
        if e.code == "quota_limit_reached":
            return "Out of Ship24 lookups for this month: packages already being followed still update, new ones wait for next month"
        if e.code == "no_active_subscription":
            return "Your Ship24 account has no plan yet: pick one (the free plan works) in Ship24's dashboard"
    elif e.status in (401, 403):
        return f"{name} didn't accept this site's API keys: an admin can check them in Accounts › Package tracking"
    if e.status == 429:
        return f"{name} asked to slow down; trying again later"
    if e.status == 0:
        return f"Couldn't reach {name} just now"
    if e.status >= 500:
        return f"{name} is having trouble right now ({e.status})"
    return str(e) or f"{name} answered {e.status}"


def _stops(e):
    """does this error mean nothing else from that source / key will work in this pass?"""
    return e.status in (0, 401, 403, 422, 429) or e.status >= 500 or e.code.startswith("auth")


def _save(n, got, src, who, made=False):
    def ok(d):
        rec = d["n"].setdefault(n, {"made": time.time()})
        if got:
            rec.update(got)
            rec.pop("error", None)
        else:
            rec.update({"ms": rec.get("ms") or "pending", "error": f"{NAMES[src]} has nothing on it yet"})
        rec["src"], rec["checked"] = src, time.time()
        if src == "ship24":
            rec["who"] = who
            k = d["keys"].setdefault(who, {})
            for x in ("err", "hard", "hardAt"):
                k.pop(x, None)
            if made:
                used = k.setdefault("used", {})
                used[_month()] = int(used.get(_month(), 0)) + 1
                for m in sorted(used)[:-3]:   # keep the last few months
                    used.pop(m)
        else:
            rec.pop("tid", None)
            rec.pop("who", None)
            d["state"]["errs"].pop(src, None)
    _update(ok)


def _fail(n, e, src, who):
    """record an error; True = stop asking this source / key in this pass"""
    why = _explain(e)
    if src == "ship24":
        if e.code == "quota_limit_reached":
            _update(lambda d: d["keys"].setdefault(who, {}).update(quotaOut=_month(), err=why))
            return False   # numbers that already have a tracker still go on
        if _stops(e):
            hard = e.status == 401 or e.code.startswith("auth") or e.code == "no_active_subscription"
            _update(lambda d: d["keys"].setdefault(who, {}).update(err=why, **({"hard": True, "hardAt": time.time()} if hard else {})))
            return True
    elif _stops(e):
        _update(lambda d: d["state"]["errs"].update({src: {"err": why, "at": store.now()}}))
        return True
    _update(lambda d: d["n"].setdefault(n, {"made": time.time()}).update(error=why, checked=time.time(), src=src))
    return False


def _run(src, who, ns, d):
    asked = 0
    if src == "fedex":
        for i in range(0, len(ns), 30):
            chunk = ns[i:i + 30]
            try:
                got = _ask_fedex(chunk)
            except TrackError as e:
                if _stops(e):
                    _fail(chunk[0], e, src, who)
                    break
                for n in chunk:
                    _fail(n, e, src, who)
                continue
            for n in chunk:
                _save(n, got.get(n), src, who)
                asked += 1
        return asked
    key = key_of(who) if src == "ship24" else ""
    for i, n in enumerate(ns):
        if i:
            time.sleep(0.15)
        rec = d["n"].get(n) or {}
        mine = rec if rec.get("who") == who else {}   # only this key can read its own tracker
        if src == "ship24" and not mine.get("tid") and (_data()["keys"].get(who) or {}).get("quotaOut") == _month():
            continue   # this key ran out of new numbers during this pass
        try:
            if src == "ups":
                _save(n, _ask_ups(n), src, who)
            else:
                got, made = _ask_ship24(n, mine, key)
                _save(n, got, src, who, made)
            asked += 1
        except TrackError as e:
            if _fail(n, e, src, who):
                break
    return asked


def refresh(numbers, force=False, viewer=None, people=()):
    """ask about these numbers ({ number: info } from numbers_of); only the ones that need it. Returns how many were asked."""
    d = _data()
    plan, todo = {}, []
    with _lk:
        for n, info in numbers.items():
            rec = d["n"].get(n) or {}
            if n in _busy or info.get("done") or rec.get("done"):
                continue
            if time.time() - float(rec.get("checked") or 0) < (FORCE_GAP if force else STALE):
                continue
            src, who = _route(n, info, rec, d, viewer, people)
            if not src:
                continue
            _busy.add(n)
            todo.append(n)
            plan.setdefault((src, who), []).append(n)
    asked = 0
    try:
        for (src, who), ns in plan.items():
            asked += _run(src, who, ns, d)
    finally:
        with _lk:
            _busy.difference_update(todo)
    return asked


def refresh_in_background(numbers, force=False, viewer=None, people=()):
    if not numbers:
        return False
    threading.Thread(target=refresh, args=(numbers, force, viewer, people), name="tracking", daemon=True).start()
    return True


# ---------------------------------------------------------------- what the app gets
def _public(rec):
    out = {k: rec.get(k) for k in ("ms", "text", "where", "at", "eta", "done", "events", "error", "src") if rec.get(k)}
    if rec.get("checked"):
        out["checked"] = datetime.fromtimestamp(float(rec["checked"])).astimezone().isoformat(timespec="seconds")
    return out


def _wants(nums, d, force, viewer, people):
    """would refresh() ask about any of these? (so the first answer can already say busy)"""
    for n, info in nums.items():
        rec = d["n"].get(n) or {}
        if info["done"] or rec.get("done") or time.time() - float(rec.get("checked") or 0) < (FORCE_GAP if force else STALE):
            continue
        if _route(n, info, rec, d, viewer, people)[0]:
            return True
    return False


def view(user, car_id, force=False):
    """GET /api/tracking?car= (and the Refresh button): what's known about the car's packages; asks in the background for the ones
    that are stale (or all of them on Refresh). `busy` = come back in a few seconds; `needKey` = a package on the way that only Ship24
    could follow and nobody it could use has linked a key."""
    car, _ = store.require(user, car_id, "view")
    people = people_of(car)
    nums = numbers_of(car_id)
    d = _data()
    open_ = {n: i for n, i in nums.items() if not i["done"]}
    asking = _wants(open_, d, force, user, people)
    if asking:
        refresh_in_background(open_, force, user, people)
    with _lk:
        busy = asking or any(n in _busy for n in nums)
    mine = d["keys"].get(user) or {}
    own = bool(key_of(user))
    keyed = [u for u in _payers({}, user, people) if key_of(u)]
    errs = [d["state"]["errs"][s]["err"] for s in ("ups", "fedex") if (d["state"]["errs"].get(s) or {}).get("err")
            and (ups_on() if s == "ups" else fedex_on()) and any(_carrier(n, i["carrier"]) == s for n, i in open_.items())]
    if own and mine.get("err"):
        errs.append(mine["err"])
    need = any(i["fresh"] and not (d["n"].get(n) or {}).get("src") and not _route(n, i, d["n"].get(n) or {}, d, user, people)[0]
               for n, i in open_.items())
    return {"on": ups_on() or fedex_on() or bool(keyed), "ups": ups_on(), "fedex": fedex_on(), "ship24": own, "ship24People": len(keyed),
            "keysReady": keys_ready(), "hours": _hours(), "busy": busy, "err": " · ".join(errs), "needKey": need,
            "quotaOut": own and mine.get("quotaOut") == _month(), "n": {n: _public(d["n"][n]) for n in nums if n in d["n"]}}


# ---------------------------------------------------------------- the background check
def _hours():
    try:
        return max(0.5, float(os.environ.get("GARAGE_TRACK_HOURS", "2")))
    except ValueError:
        return 2.0


def run():
    """every car's packages on the way; old answers nobody needs any more are dropped"""
    seen, asked = set(), 0
    for cid in store.all_car_ids():
        try:
            nums = numbers_of(cid)
            people = people_of(store.load_car(cid))
        except Exception as e:
            print(f"[tracking] {cid}: {e!r}", flush=True)
            continue
        seen.update(nums)
        asked += refresh({n: i for n, i in nums.items() if not i["done"]}, people=people)

    def tidy(d):
        cut = time.time() - KEEP_DAYS * 86400
        for n in [n for n, r in d["n"].items() if n not in seen and float(r.get("checked") or r.get("made") or 0) < cut]:
            del d["n"][n]
        d["state"]["lastRun"] = store.now()
    _update(tidy)
    return asked


def _loop():
    time.sleep(120)
    while True:
        try:
            n = run()
            if n:
                print(f"[tracking] checked {n} package{'s' if n != 1 else ''}", flush=True)
        except Exception as e:
            print(f"[tracking] check failed: {e!r}", flush=True)
        time.sleep(_hours() * 3600)


def start():
    if os.environ.get("GARAGE_TRACKING", "").lower() == "off":
        return
    threading.Thread(target=_loop, name="tracking-loop", daemon=True).start()
