"""
Garage storage: accounts, sessions, cars (with sharing) and per-car workspaces.

Everything is plain JSON under the data folder (GARAGE_DATA, default ./data):

    accounts.json                    users: name -> scrypt password hash, admin flag, role ids; roles: id -> name, permissions;
                                     rolesSeeded: ready-made role ids already added once
    sessions.json                    sha256(session token) -> user, expiry
    users/<user>/garage.json         that user's car order + last open car
    cars/<carId>/car.json            the car (details, paint, manuals, owner, shares)
    cars/<carId>/workspace.json      notes, checklists, shopping, service history, projects (+ rev, tombstones)
    cars/<carId>/inbox.json          items sent by the browser clipper
    removed-cars/<carId>-<time>/     cars removed from the garage (kept, not deleted)

Sharing: a car has one owner and a list of shares [{user, role}] with role "edit" or "view".
Workspaces carry a revision number; when two people save from different revisions the server
merges item by item (newest edit wins, deletions are remembered as tombstones).
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import threading
import time

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
_lock = threading.RLock()

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{1,31}$")
CAR_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,40}$")
ROLES = ("edit", "view")
COLLECTIONS = ("notes", "checklists", "shopping", "history", "projects", "schedule", "photos", "trash", "fuel", "glovebox", "quotes", "orders", "wear")
SESSION_DAYS = 30

DEFAULT_CAR = {
    "id": "fleetwood94", "name": "1994 Cadillac Fleetwood", "nickname": "",
    "year": 1994, "make": "Cadillac", "model": "Fleetwood", "trim": "Base",
    "engine": "5.7L LT1", "trans": "4L60-E", "vin": "", "mileage": "",
    "manuals": ["v8", "base"],
    "rockauto": "https://www.rockauto.com/en/catalog/cadillac,1994,fleetwood,5.7l+v8,1027381",
    "template": "fleetwood94",
    "paint": {"body": "#6d1a2a", "roof": "#2b1418", "interior": "#8a6e57", "finish": "metallic", "overrides": {}},
}
OWNER_ONLY = ("owner", "shares", "id")


class Denied(Exception):
    pass


def init(data_dir):
    global DATA
    DATA = data_dir
    os.makedirs(DATA, exist_ok=True)


def p(*parts):
    return os.path.join(DATA, *parts)


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(path, obj, backup=True):
    with _lock:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, indent=1)
        if backup and os.path.exists(path):
            shutil.copyfile(path, path + ".bak")
        os.replace(tmp, path)


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


# ================================================================ accounts
def money_of(v):
    """A price somebody typed: the first amount with a $ in front, else the first number (after a "2 x"). "$40-60" = 40, "$89 (was $120)"
    = 89, "1,299.99" = 1299.99. A copy of moneyOf in app/js/num.js: keep them in step."""
    s = re.sub(r"(\d),(?=\d{3}(?!\d))", r"\1", str(v if v is not None else ""))
    m = re.search(r"\$\s*(\d+(?:\.\d+)?|\.\d+)", s) or re.search(r"(\d+(?:\.\d+)?|\.\d+)", re.sub(r"^\s*\d+\s*[x×@]\s*(?=[\d.])", "", s, flags=re.I))
    return float(m.group(1)) if m else 0.0


def miles_of(v):
    """A whole number of miles (or months), None when there's none: "142,530", "142530.5", "142k". A copy of milesOf in app/js/num.js."""
    s = re.sub(r"(\d) (?=\d{3}(?!\d))", r"\1", str(v if v is not None else "").replace(",", ""))
    k = re.match(r"\s*(\d+(?:\.\d+)?)\s*k\b", s, re.I)
    if k:
        return int(float(k.group(1)) * 1000 + 0.5)
    if re.match(r"\s*\d{1,3}(\.\d{3})+(?!\d)", s):
        s = s.replace(".", "")
    m = re.search(r"\d+", s)
    return int(m.group()) if m else None


def norm_user(name):
    return str(name or "").strip().lower()


def _accounts():
    return read_json(p("accounts.json"), {"users": {}})


def has_users():
    return bool(_accounts()["users"])


def user_exists(name):
    return norm_user(name) in _accounts()["users"]


def is_admin(name):
    return bool(_accounts()["users"].get(norm_user(name), {}).get("admin"))


def _hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    h = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return {"algo": "scrypt", "n": 2 ** 14, "r": 8, "p": 1, "salt": salt.hex(), "hash": h.hex()}


def _check(rec, password):
    h = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(rec["salt"]), n=rec["n"], r=rec["r"], p=rec["p"], dklen=32)
    return hmac.compare_digest(h.hex(), rec["hash"])


_DUMMY = _hash("timing-equalizer")


def validate_password(password):
    if len(password or "") < 8:
        raise Denied("password must be at least 8 characters")


def create_user(name, password, admin=False, display=""):
    name = norm_user(name)
    if not USERNAME_RE.match(name):
        raise Denied("user name: 2-32 characters, letters, numbers, . _ -")
    validate_password(password)
    with _lock:
        acc = _accounts()
        if name in acc["users"]:
            raise Denied("that user name is taken")
        acc["users"][name] = {"password": _hash(password), "admin": bool(admin), "display": display or name, "created": now()}
        write_json(p("accounts.json"), acc)
    return name


def verify(name, password):
    rec = _accounts()["users"].get(norm_user(name))
    if not rec:
        _check(_DUMMY, password or "")  # same work either way, so timing doesn't reveal names
        return False
    return _check(rec["password"], password or "")


def set_password(name, password):
    validate_password(password)
    with _lock:
        acc = _accounts()
        rec = acc["users"].get(norm_user(name))
        if not rec:
            raise Denied("no such user")
        rec["password"] = _hash(password)
        write_json(p("accounts.json"), acc)
    end_sessions_for(name)


def set_admin(name, flag):
    with _lock:
        acc = _accounts()
        rec = acc["users"].get(norm_user(name))
        if not rec:
            raise Denied("no such user")
        if not flag and sum(1 for u in acc["users"].values() if u.get("admin")) <= 1 and rec.get("admin"):
            raise Denied("there must be at least one admin")
        rec["admin"] = bool(flag)
        write_json(p("accounts.json"), acc)


def list_users(detail=False):
    """Accounts (name, admin, display, created, roles). With `detail` (admins): `lastLogin` {at, ip, agent} = last good sign-in,
    `lastSeen` = when one of its sign-ins was last used (to the hour), `groups` = [{id, name}], and `presence()`: `online`,
    `lastActive`, `lastEdit` {at, car, carName}."""
    out = [{"user": k, "admin": bool(v.get("admin")), "display": v.get("display", k), "created": v.get("created"),
            "roles": v.get("roles", [])}
           for k, v in sorted(_accounts()["users"].items())]
    if detail:
        last = last_logins()
        seen = {}
        for rec in _sessions().values():
            if isinstance(rec, dict) and rec.get("user"):
                seen[rec["user"]] = max(seen.get(rec["user"], 0), rec.get("seen") or 0)
        groups = all_groups()
        for u in out:
            u["lastLogin"] = last.get(u["user"])
            u["lastSeen"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(seen[u["user"]])) if seen.get(u["user"]) else None
            u["groups"] = [{"id": g["id"], "name": g["name"]} for g in groups if u["user"] in g["members"]]
            u.update(presence(u["user"]))
    return out


# ================================================================ presence (owner request 50)
# Who is on Peeg right now and when each person last changed something, for the Accounts page ("just in case I patch when someone
# is on"). Open tabs ask the server something every 8 s while they're showing, so a signed-in request in the last ONLINE_SECS means
# the person has Peeg open in front of them. That part is memory only (after a restart everyone shows up again within seconds).
# Last edits are kept in data/presence.json: { user: { at: epoch, car: carId | null } }, written at most every EDIT_SAVE_SECS.

ONLINE_SECS = 120
EDIT_SAVE_SECS = 30
_active = {}
_edits = None
_edits_saved = [0.0]
_edits_timer = [None]


def _iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t)) if t else None


def _edits_doc():
    global _edits
    if _edits is None:
        try:
            doc = read_json(p("presence.json"), {})
        except Exception:
            doc = {}
        _edits = {k: v for k, v in doc.items() if isinstance(v, dict) and isinstance(v.get("at"), (int, float))} if isinstance(doc, dict) else {}
    return _edits


def note_seen(user):
    """a signed-in request by `user` (any page or API call)"""
    if user:
        _active[user] = time.time()


def note_edit(user, car=None):
    """`user` changed something (a write that went through); `car` = the car it was on, if any"""
    if not user:
        return
    now = time.time()
    with _lock:
        _edits_doc()[user] = {"at": now, "car": car or None}
        if now - _edits_saved[0] >= EDIT_SAVE_SECS:
            _edits_saved[0] = now
            write_json(p("presence.json"), _edits, backup=False)
        elif not _edits_timer[0]:   # written a moment ago: write this one a little later
            t = _edits_timer[0] = threading.Timer(EDIT_SAVE_SECS, flush_presence)
            t.daemon = True
            t.start()


def flush_presence():
    """write the last edits now (the next write would otherwise wait up to EDIT_SAVE_SECS)"""
    with _lock:
        _edits_timer[0] = None
        if _edits is not None:
            write_json(p("presence.json"), _edits, backup=False)
            _edits_saved[0] = time.time()


def forget_presence(user):
    _active.pop(user, None)
    with _lock:
        if _edits_doc().pop(user, None) is not None:
            write_json(p("presence.json"), _edits, backup=False)


def presence(user):
    seen, ed = _active.get(user), _edits_doc().get(user)
    out = {"online": bool(seen and time.time() - seen < ONLINE_SECS), "lastActive": _iso(seen), "lastEdit": None}
    if ed:
        c = load_car(ed["car"]) if ed.get("car") else None
        out["lastEdit"] = {"at": _iso(ed["at"]), "car": ed.get("car"), "carName": (c or {}).get("name") if c else None}
    return out


# ================================================================ sign-in log
# data/logins.json: [{ at, user, ok, ip, agent, what }] newest last; kept 90 days and at most LOGIN_LOG_MAX entries.
# `what`: "sign-in" (password form) or "setup" (first admin). Failed tries keep the name that was typed.
LOGIN_LOG_DAYS = 90
LOGIN_LOG_MAX = 5000


def _login_log():
    d = read_json(p("logins.json"), [])
    return d if isinstance(d, list) else []


def log_login(user, ok, ip="", agent="", what="sign-in"):
    with _lock:
        cutoff = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - LOGIN_LOG_DAYS * 86400))
        log = [x for x in _login_log() if isinstance(x, dict) and str(x.get("at", "")) >= cutoff]
        log.append({"at": now(), "user": norm_user(user)[:40], "ok": bool(ok), "ip": str(ip or "")[:64],
                    "agent": str(agent or "")[:200], "what": what})
        write_json(p("logins.json"), log[-LOGIN_LOG_MAX:], backup=False)


def login_log(user=None, limit=300, failed_only=False):
    """Newest first."""
    out = []
    for x in reversed(_login_log()):
        if not isinstance(x, dict) or (user and x.get("user") != norm_user(user)) or (failed_only and x.get("ok")):
            continue
        out.append(x)
        if len(out) >= limit:
            break
    return out


def known_ip(user, ip):
    """This account signed in from this address before (within the log's 90 days)."""
    user = norm_user(user)
    return bool(ip) and any(isinstance(x, dict) and x.get("ok") and x.get("user") == user and x.get("ip") == ip for x in _login_log())


def last_logins():
    """{ user: { at, ip, agent } } of each account's last good sign-in that's still in the log."""
    last = {}
    for x in _login_log():
        if isinstance(x, dict) and x.get("ok"):
            last[x.get("user")] = {"at": x.get("at"), "ip": x.get("ip", ""), "agent": x.get("agent", "")}
    return last


# ================================================================ site details (shown on the privacy / terms page)
SITE_FIELDS = {"operator": 120, "contact": 200, "location": 120, "updated": 10}


def get_site():
    d = read_json(p("site.json"), {})
    d = d if isinstance(d, dict) else {}
    return {k: str(d.get(k) or "")[:n] for k, n in SITE_FIELDS.items()}


def save_site(fields):
    cur = get_site()
    for k, n in SITE_FIELDS.items():
        if k in (fields or {}):
            cur[k] = " ".join(str(fields[k] or "").split())[:n]
    if cur["updated"] and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", cur["updated"]):
        raise ValueError("date: YYYY-MM-DD")
    write_json(p("site.json"), cur)
    return cur


# ================================================================ roles
# A role is a named set of permissions that admins give to accounts. Admins have every permission.
PERMISSIONS = {"manuals.upload": "Add manuals", "manuals.remove": "Remove or replace installed manuals",
               "fun.blackjack": "Play bot blackjack (Help › Fun stuff; play money)"}
# ready-made roles, each added once (deleting or renaming one later sticks; `rolesSeeded` in accounts.json lists the ones added)
DEFAULT_ROLES = {"uploader": {"name": "Manual adder", "perms": ["manuals.upload"]},
                 "manuals": {"name": "Manual management", "perms": ["manuals.remove", "manuals.upload"]},
                 "blackjack": {"name": "Blackjack", "perms": ["fun.blackjack"]}}


def _seed_roles(acc):
    """Adds the ready-made roles this accounts.json hasn't had yet. True when it changed something (callers save then)."""
    changed = False
    if "roles" not in acc:
        acc["roles"], acc["rolesSeeded"], changed = {}, [], True
    roles = acc["roles"]
    if "rolesSeeded" not in acc:   # from before "Manual management": only the uploader was ever added
        acc["rolesSeeded"], changed = ["uploader"], True
        up = roles.get("uploader")
        if (up and up.get("name") == "Manual uploader"   # the old default name → "Manual adder", unless that name is taken
                and not any(v.get("name", "").lower() == "manual adder" for v in roles.values())):
            up["name"] = DEFAULT_ROLES["uploader"]["name"]
    for k, v in DEFAULT_ROLES.items():
        if k in acc["rolesSeeded"]:
            continue
        acc["rolesSeeded"].append(k)
        changed = True
        if k not in roles and not any(r.get("name", "").lower() == v["name"].lower() for r in roles.values()):
            roles[k] = json.loads(json.dumps(v))
    return changed


def _roles(acc):
    _seed_roles(acc)
    return acc["roles"]


def list_roles():
    with _lock:
        acc = _accounts()
        if acc["users"] and _seed_roles(acc):
            write_json(p("accounts.json"), acc)
    return [{"id": k, "name": v.get("name", k), "perms": [x for x in v.get("perms", []) if x in PERMISSIONS]}
            for k, v in sorted(acc.get("roles", {}).items(), key=lambda kv: kv[1].get("name", "").lower())]


def save_role(role_id, name, perms):
    """Creates (role_id None) or updates a role; returns its id."""
    name = " ".join(str(name or "").split())[:40]
    if not name:
        raise Denied("give the role a name")
    perms = sorted({x for x in (perms or []) if x in PERMISSIONS})
    with _lock:
        acc = _accounts()
        roles = _roles(acc)
        if any(v.get("name", "").lower() == name.lower() and k != role_id for k, v in roles.items()):
            raise Denied("there's already a role with that name")
        if role_id is None:
            role_id = secrets.token_hex(4)
        elif role_id not in roles:
            raise Denied("no such role")
        roles[role_id] = {"name": name, "perms": perms}
        write_json(p("accounts.json"), acc)
    return role_id


def delete_role(role_id):
    with _lock:
        acc = _accounts()
        roles = _roles(acc)
        if role_id not in roles:
            raise Denied("no such role")
        del roles[role_id]
        for rec in acc["users"].values():
            if role_id in rec.get("roles", []):
                rec["roles"] = [r for r in rec["roles"] if r != role_id]
        write_json(p("accounts.json"), acc)
        groups = _groups()
        if any(role_id in (g.get("roles") or []) for g in groups.values() if isinstance(g, dict)):
            for g in groups.values():
                if isinstance(g, dict) and role_id in (g.get("roles") or []):
                    g["roles"] = [r for r in g["roles"] if r != role_id]
            _save_groups(groups)


def set_roles(name, role_ids):
    with _lock:
        acc = _accounts()
        rec = acc["users"].get(norm_user(name))
        if not rec:
            raise Denied("no such user")
        roles = _roles(acc)
        role_ids = sorted({str(r) for r in (role_ids or [])})
        if any(r not in roles for r in role_ids):
            raise Denied("unknown role")
        rec["roles"] = role_ids
        write_json(p("accounts.json"), acc)


def permissions(name):
    acc = _accounts()
    rec = acc["users"].get(norm_user(name))
    if not rec:
        return set()
    if rec.get("admin"):
        return set(PERMISSIONS)
    roles = acc.get("roles", {})
    mine = set(rec.get("roles", [])) | {r for g in groups_for(name) for r in g.get("roles", [])}   # own roles + those of the groups it's in
    return {x for r in mine for x in roles.get(r, {}).get("perms", []) if x in PERMISSIONS}


def has_perm(name, perm):
    return perm in permissions(name)


def delete_user(name, by):
    """Removes an account. Cars it owns are handed to `by` (the admin doing it); its shares are dropped."""
    name, by = norm_user(name), norm_user(by)
    if name == by:
        raise Denied("you can't delete your own account")
    with _lock:
        acc = _accounts()
        if name not in acc["users"]:
            raise Denied("no such user")
        if acc["users"][name].get("admin") and sum(1 for u in acc["users"].values() if u.get("admin")) <= 1:
            raise Denied("there must be at least one admin")
        for cid in all_car_ids():
            car = load_car(cid)
            changed = False
            if car.get("owner") == name:
                car["owner"] = by
                car["shares"] = [s for s in car.get("shares", []) if s["user"] != by]
                g = garage(by)
                if cid not in g["order"]:
                    g["order"].append(cid)
                    save_garage(by, g)
                changed = True
            if any(s["user"] == name for s in car.get("shares", [])):
                car["shares"] = [s for s in car["shares"] if s["user"] != name]
                changed = True
            if changed:
                save_car(car)
        _drop_from_groups(name)
        _drop_from_locations(name)
        del acc["users"][name]
        write_json(p("accounts.json"), acc)
        udir = p("users", name)
        if os.path.isdir(udir):
            shutil.rmtree(udir)
    end_sessions_for(name)


# ================================================================ invite links (owner request 37)
# accounts.json "invites": { sha256(token): { id, by, created, expires (epoch s), roles, note, used, usedBy } }. Only the hash of
# the link's token is kept, so reading the file doesn't give working links. One link = one account; it lasts INVITE_DAYS.
INVITE_DAYS = 7


def _invite_view(rec):
    return {k: rec.get(k) for k in ("id", "by", "created", "expires", "roles", "note", "used", "usedBy")}


def create_invite(by, roles=(), days=INVITE_DAYS, note=""):
    """-> (token, invite). The token is shown once (in the link); only its hash is stored."""
    token = secrets.token_urlsafe(24)
    try:
        days = max(1, min(30, int(days)))
    except (TypeError, ValueError):
        days = INVITE_DAYS
    with _lock:
        acc = _accounts()
        known = _roles(acc)
        roles = sorted({str(x) for x in (roles or [])})
        if any(x not in known for x in roles):
            raise Denied("unknown role")
        inv = acc.setdefault("invites", {})
        t = time.time()
        for k in [k for k, v in inv.items() if (v.get("used") or v.get("expires", 0) < t) and v.get("expires", 0) < t - 30 * 86400]:
            del inv[k]   # used / expired links are listed for a month, then dropped
        rec = {"id": secrets.token_hex(5), "by": norm_user(by), "created": now(), "expires": int(t + days * 86400), "roles": roles,
               "note": " ".join(str(note or "").split())[:80], "used": None, "usedBy": None}
        inv[_tok_hash(token)] = rec
        write_json(p("accounts.json"), acc)
    return token, _invite_view(rec)


def list_invites():
    return sorted((_invite_view(v) for v in _accounts().get("invites", {}).values()), key=lambda x: x["created"] or "", reverse=True)


def revoke_invite(iid):
    with _lock:
        acc = _accounts()
        inv = acc.get("invites", {})
        k = next((k for k, v in inv.items() if v.get("id") == iid), None)
        if not k:
            raise Denied("no such invite")
        del inv[k]
        write_json(p("accounts.json"), acc)


def _open_invite(acc, token):
    rec = acc.get("invites", {}).get(_tok_hash(str(token or "")))
    if not rec or rec.get("used") or rec.get("expires", 0) < time.time():
        raise Denied("this invite link isn't valid any more (it was used, it expired or it was withdrawn). Ask for a new one.")
    return rec


def invite_info(token):
    rec = _open_invite(_accounts(), token)
    return {"ok": True, "by": rec["by"], "expires": rec["expires"]}


def accept_invite(token, name, password, display=""):
    """Creates the account an invite link is for (with the invite's roles) and uses the link up. -> user name"""
    with _lock:
        _open_invite(_accounts(), token)
        name = create_user(name, password, display=display)
        acc = _accounts()
        rec = acc["invites"][_tok_hash(str(token))]
        rec["used"], rec["usedBy"] = now(), name
        if rec.get("roles"):
            acc["users"][name]["roles"] = [x for x in rec["roles"] if x in _roles(acc)]
        write_json(p("accounts.json"), acc)
    return name


# ================================================================ sessions
def _tok_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _sessions():
    return read_json(p("sessions.json"), {})


def new_session(user, info=""):
    token = secrets.token_urlsafe(32)
    with _lock:
        s = {k: v for k, v in _sessions().items() if v["expires"] > time.time()}
        s[_tok_hash(token)] = {"user": norm_user(user), "created": time.time(), "expires": time.time() + SESSION_DAYS * 86400, "seen": time.time(), "info": info[:120]}
        write_json(p("sessions.json"), s, backup=False)
    return token


_seen_cache = {}


def session_user(token):
    if not token:
        return None
    key = _tok_hash(token)
    rec = _sessions().get(key)
    if not rec or rec["expires"] < time.time() or not user_exists(rec["user"]):
        return None
    # slide the expiry forward at most once an hour (avoids a write per request)
    if time.time() - _seen_cache.get(key, rec.get("seen", 0)) > 3600:
        with _lock:
            s = _sessions()
            if key in s:
                s[key]["seen"] = time.time()
                s[key]["expires"] = time.time() + SESSION_DAYS * 86400
                write_json(p("sessions.json"), s, backup=False)
        _seen_cache[key] = time.time()
    return rec["user"]


def end_session(token):
    with _lock:
        s = _sessions()
        if s.pop(_tok_hash(token or ""), None) is not None:
            write_json(p("sessions.json"), s, backup=False)


def end_sessions_for(user):
    user = norm_user(user)
    with _lock:
        s = _sessions()
        keep = {k: v for k, v in s.items() if v["user"] != user}
        if len(keep) != len(s):
            write_json(p("sessions.json"), keep, backup=False)


# login throttling (in memory): after 5 failures, wait 30 s, doubling up to 15 min
_fails = {}


def throttle_wait(key):
    n, until, _ = _fails.get(key, (0, 0, 0))
    return max(0, int(until - time.time()))


def throttle_fail(key):
    n, _, _ = _fails.get(key, (0, 0, 0))
    n += 1
    wait = 0 if n < 5 else min(900, 30 * 2 ** (n - 5))
    t = time.time()
    _fails[key] = (n, t + wait, t)
    if len(_fails) > 20000:   # made-up names / addresses: forget entries nobody tried for an hour
        for k in [k for k, v in _fails.items() if v[2] < t - 3600 and v[1] < t]:
            _fails.pop(k, None)


def throttle_ok(key):
    _fails.pop(key, None)


# ================================================================ cars
def car_dir(car_id):
    if not CAR_ID_RE.match(car_id or ""):
        raise Denied("bad car id")
    return p("cars", car_id)


def all_car_ids():
    d = p("cars")
    return sorted(x for x in os.listdir(d) if os.path.exists(os.path.join(d, x, "car.json"))) if os.path.isdir(d) else []


def load_car(car_id):
    try:
        return read_json(os.path.join(car_dir(car_id), "car.json"), None)
    except Denied:
        return None


def save_car(car):
    write_json(os.path.join(car_dir(car["id"]), "car.json"), car)


def access(user, car):
    """'owner' | 'edit' | 'view' | None"""
    if not car or not user:
        return None
    user = norm_user(user)
    if car.get("owner") == user:
        return "owner"
    for s in car.get("shares", []):
        if s["user"] == user:
            return s["role"] if s["role"] in ROLES else "view"
    return None


def require(user, car_id, need="view"):
    car = load_car(car_id)
    role = access(user, car)
    rank = {"view": 1, "edit": 2, "owner": 3}
    if not role or rank[role] < rank[need]:
        raise Denied("you don't have access to that car" if not role else f"this car is shared with you as {role}-only")
    return car, role


def garage(user):
    g = read_json(p("users", norm_user(user), "garage.json"), {"active": None, "order": []})
    g.setdefault("order", [])
    return g


def save_garage(user, g):
    write_json(p("users", norm_user(user), "garage.json"), {"active": g.get("active"), "order": g.get("order", [])})


def cars_for(user):
    """The user's own and shared cars, in their saved order, each with role (+ owner display name)."""
    user = norm_user(user)
    g = garage(user)
    mine = []
    for cid in all_car_ids():
        car = load_car(cid)
        role = access(user, car)
        if role:
            mine.append(dict(car, role=role))
    order = {cid: i for i, cid in enumerate(g["order"])}
    mine.sort(key=lambda c: (order.get(c["id"], 10_000), c["role"] != "owner", str(c.get("name") or "")))
    active = g.get("active") if any(c["id"] == g.get("active") for c in mine) else (mine[0]["id"] if mine else None)
    return {"active": active, "cars": mine}


def new_car_id(car):
    base = re.sub(r"[^a-z0-9]+", "", f"{car.get('make', '')}{car.get('model', '')}".lower())[:20] or "car"
    base += str(car.get("year", ""))[-2:]
    ids = set(all_car_ids())
    cid, n = base, 2
    while cid in ids or os.path.exists(p("cars", cid)):
        cid, n = f"{base}-{n}", n + 1
    return cid


def create_car(user, fields):
    user, fields = norm_user(user), clean_car(fields)
    with _lock:
        car = json.loads(json.dumps(DEFAULT_CAR))
        car.update({"manuals": [], "rockauto": "", "vin": "", "mileage": "", "nickname": ""})
        car.update({k: v for k, v in fields.items() if k not in OWNER_ONLY + ("role",)})
        car["id"] = new_car_id(car)
        car["owner"] = user
        car["shares"] = []
        car["created"] = now()
        save_car(car)
        g = garage(user)
        g["order"].append(car["id"])
        g["active"] = car["id"]
        save_garage(user, g)
    return dict(car, role="owner")


CAR_TEXT = ("name", "nickname", "year", "make", "model", "trim", "engine", "trans", "vin", "mileage", "rockauto", "partsgeek", "template", "body")
CAR_DICTS = ("paint", "specs", "torque", "recalls", "shape", "wearLimits")


def clean_car(fields):
    """Car fields from the browser or an imported zip with the kinds of values the app writes; others are left out. One odd
    value (a list as the name) used to break the car list of everyone the car is shared with (pen test, request 56)."""
    if not isinstance(fields, dict):
        raise ValueError("bad car")
    if too_deep(fields):
        raise ValueError("that car's data is nested too deep")
    out = {}
    for k, v in fields.items():
        if v is not None:
            if k in CAR_TEXT and (isinstance(v, bool) or not isinstance(v, (str, int, float))):
                continue
            if k in ("name", "nickname"):
                v = str(v)
            if k in CAR_DICTS and not isinstance(v, dict):
                continue
            if k in ("manuals", "pjCols"):
                if not isinstance(v, list):
                    continue
                v = [x for x in v if isinstance(x, str if k == "manuals" else dict)]
        out[k] = v
    return out


def too_deep(x, limit=60):
    """Is this JSON nested deeper than `limit`? (the app never goes past 10; reading a very deep file back fails)"""
    level = [x]
    for _ in range(limit):
        level = [y for v in level if isinstance(v, (dict, list)) for y in (v.values() if isinstance(v, dict) else v)]
        if not level:
            return False
    return True


def forget_new_car(user, car_id):
    """Take away a car an import made a moment ago and couldn't finish (nobody has seen it, so it isn't kept in removed-cars)."""
    with _lock:
        require(user, car_id, "owner")
        shutil.rmtree(car_dir(car_id), ignore_errors=True)
        g = garage(user)
        g["order"] = [x for x in g["order"] if x != car_id]
        if g.get("active") == car_id:
            g["active"] = g["order"][0] if g["order"] else None
        save_garage(user, g)


def update_car(user, car_id, fields):
    fields = clean_car(fields)
    with _lock:
        car, role = require(user, car_id, "edit")
        for k, v in fields.items():
            if k in OWNER_ONLY or k == "role":
                continue
            car[k] = v
        save_car(car)
    return dict(car, role=role)


def set_shares(user, car_id, shares):
    with _lock:
        car, role = require(user, car_id, "owner")
        clean, seen = [], set()
        for s in shares:
            u = norm_user(s.get("user"))
            r = s.get("role") if s.get("role") in ROLES else "view"
            if not u or u in seen or u == car["owner"]:
                continue
            if not user_exists(u):
                raise Denied(f"no user named {u}")
            seen.add(u)
            clean.append({"user": u, "role": r})
        car["shares"] = clean
        save_car(car)
    return dict(car, role=role)


def leave_car(user, car_id):
    with _lock:
        car, role = require(user, car_id, "view")
        if role == "owner":
            raise Denied("you own this car; remove it instead")
        car["shares"] = [s for s in car["shares"] if s["user"] != norm_user(user)]
        save_car(car)


def remove_car(user, car_id):
    with _lock:
        car, _ = require(user, car_id, "owner")
        src = car_dir(car_id)
        dst = p("removed-cars", f"{car_id}-{int(time.time())}")
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.move(src, dst)
        for d in (os.listdir(p("users")) if os.path.isdir(p("users")) else []):
            g = garage(d)
            if car_id in g["order"]:
                g["order"].remove(car_id)
                save_garage(d, g)


# ================================================================ workspaces (+ merge)
def empty_workspace():
    return {"version": 1, "rev": 0, "notes": [], "checklists": [], "shopping": [], "history": [], "projects": [], "deleted": {}}


def get_workspace(car_id):
    ws = read_json(os.path.join(car_dir(car_id), "workspace.json"), None) or empty_workspace()
    ws.setdefault("rev", 0)
    for c in COLLECTIONS:
        ws.setdefault(c, [])
    ws.setdefault("deleted", {})
    return ws


def _stamp(item):
    return item.get("updated") or item.get("created") or ""


def merge(server_doc, incoming, collections=COLLECTIONS):
    """Combine two versions of a workspace (or toolbox): union by id, newest edit wins, tombstones remove."""
    out = dict(server_doc)
    for k, v in incoming.items():
        if k not in collections and k not in ("deleted", "rev"):
            out[k] = v
    deleted = dict(server_doc.get("deleted", {}))
    for k, ts in (incoming.get("deleted") or {}).items():
        deleted[k] = max(ts, deleted.get(k, ""))
    cutoff = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() - 90 * 86400))
    deleted = {k: v for k, v in deleted.items() if v >= cutoff}
    _undelete(deleted, (server_doc, incoming), collections)
    out["deleted"] = deleted
    for c in collections:
        srv = {x.get("id"): x for x in server_doc.get(c, [])}
        inc = {x.get("id"): x for x in incoming.get(c, [])}
        ids = [x.get("id") for x in incoming.get(c, [])] + [i for i in srv if i not in inc]
        merged = []
        for i in ids:
            if i in deleted:
                continue
            a, b = srv.get(i), inc.get(i)
            merged.append(b if not a else a if not b else (b if _stamp(b) >= _stamp(a) else a))
        out[c] = merged
    return out


# fields that are lists / objects, per collection (everything else in a record is text, a number or yes / no to the server)
REC_LISTS = {"notes": ("tags", "parts"), "checklists": ("items", "nodes", "codes"), "shopping": ("owners", "fits"),
             "history": ("parts", "log", "docs", "sched", "shop"), "projects": ("parts", "log", "manuals", "tools"),
             "orders": ("items", "tracking"), "quotes": ("lines",)}
REC_DICTS = {"shopping": ("core", "warranty", "receipt"), "history": ("refs",), "schedule": ("start", "season"), "wear": ("v",), "trash": ("rec",)}
REC_NAMES = {"shopping": ("owners", "fits"), "history": ("sched", "shop"), "notes": ("tags", "parts"), "projects": ("parts",)}   # lists of plain text
REC_ROWS = {"orders": ("items", "tracking"), "quotes": ("lines",), "checklists": ("items", "nodes"), "projects": ("log", "manuals", "tools"), "history": ("log", "docs")}
REC_TEXT = ("status", "kind", "buyer", "by", "place", "bin", "loc", "fitted", "fitJob", "expires", "bought", "date", "updated", "created")


def clean_workspace(doc):
    """A workspace as the app writes it. Anyone who can edit a car can send anything here, and the server walks every car for
    the spare parts, calendars and reminders of other people: a wrong kind of value must not get in (pen test, request 56).
    Something that isn't a list of records is refused rather than saved as empty."""
    if not isinstance(doc, dict):
        raise ValueError("bad workspace")
    if too_deep(doc):
        raise ValueError("that workspace is nested too deep")
    out = dict(doc)
    for c in COLLECTIONS:
        if c not in doc:
            continue
        if not isinstance(doc[c], list):
            raise ValueError(f"bad workspace: {c} isn't a list")
        recs = []
        for r in doc[c]:
            if not isinstance(r, dict) or not isinstance(r.get("id"), (str, int)):
                continue
            r = dict(r)
            for k in REC_LISTS.get(c, ()):
                if r.get(k) is not None and not isinstance(r[k], list):
                    r[k] = []
            for k in REC_NAMES.get(c, ()):
                if r.get(k):
                    r[k] = [x for x in r[k] if isinstance(x, str)]
            for k in REC_ROWS.get(c, ()):
                if r.get(k):
                    r[k] = [x for x in r[k] if isinstance(x, dict)]
            for k in REC_DICTS.get(c, ()):
                if r.get(k) is not None and not isinstance(r[k], dict):
                    r[k] = None
            for k in REC_TEXT:
                if r.get(k) is not None and not isinstance(r[k], str):
                    r[k] = "" if isinstance(r[k], (dict, list, bool)) else str(r[k])
            recs.append(r)
        out[c] = recs
    d = doc.get("deleted")
    out["deleted"] = {k: v for k, v in d.items() if isinstance(v, str)} if isinstance(d, dict) else {}
    return out


def _undelete(deleted, docs, collections=COLLECTIONS):
    """A record saved after its tombstone (restored from the trash) is back: its tombstone goes."""
    for d in docs:
        for c in collections:
            for x in d.get(c) or []:
                i = x.get("id") if isinstance(x, dict) else None
                if i in deleted and _stamp(x) > deleted[i]:
                    del deleted[i]


def put_workspace(user, car_id, doc, base_rev):
    """Save a workspace. Returns (rev, merged_doc_or_None). merged_doc is set when others changed it meanwhile."""
    doc = clean_workspace(doc)
    with _lock:
        require(user, car_id, "edit")
        cur = get_workspace(car_id)
        if base_rev is not None and int(base_rev) == int(cur["rev"]):
            new, merged = dict(doc), None
            new["deleted"] = {**cur.get("deleted", {}), **(doc.get("deleted") or {})}
            _undelete(new["deleted"], (doc,))
        else:
            new = merge(cur, doc)
            merged = new
        new["rev"] = int(cur["rev"]) + 1
        write_json(os.path.join(car_dir(car_id), "workspace.json"), new)
        try:   # who changed what (the car's activity feed); never fail a save over it
            log_activity(car_id, norm_user(user), workspace_changes(cur, new))
        except Exception as e:
            print(f"[activity] {car_id}: {e}", flush=True)
        try:   # earlier versions of notes (Note history); never fail a save over it
            record_note_versions(car_id, norm_user(user), cur, new)
        except Exception as e:
            print(f"[note history] {car_id}: {e}", flush=True)
        if merged is not None:
            merged["rev"] = new["rev"]
        try:   # bought tools / shared parts go into the buyer's toolbox even if the buyer never opens this car
            sync_bought(load_car(car_id), new, skip=norm_user(user))
        except Exception as e:   # never fail a workspace save over this
            print(f"[toolbox] import for {car_id} failed: {e}", flush=True)
        return new["rev"], merged


# ================================================================ activity (owner request 37)
# data/cars/<car>/activity.json: [{ at, user, kind, action, id, title, detail, n }] oldest first, at most ACTIVITY_MAX. Worked out
# from each workspace save (what that save added / changed / deleted / put back). The same person changing the same thing again
# within ACTIVITY_MERGE seconds updates their last entry (n = how many saves) instead of adding one per keystroke.
ACTIVITY_MAX = 500
ACTIVITY_MERGE = 30 * 60
ACTIVITY_KINDS = ("notes", "checklists", "shopping", "history", "projects", "schedule", "photos", "fuel", "glovebox", "quotes", "orders", "wear")
_SHOP_ST = {"need": "to buy", "ordered": "ordered", "have": "got it"}


def activity_path(car_id):
    return os.path.join(car_dir(car_id), "activity.json")


def _act_title(x):
    if "gallons" in x and not x.get("title"):   # a fill-up (owner request 38)
        return " ".join(f"Fill-up {x.get('gallons') or ''} gal at {x.get('mileage') or '?'} mi".split())[:120]
    return " ".join(str(x.get("title") or x.get("name") or x.get("caption") or "").split())[:120]


def _act_detail(kind, old, new):
    if kind == "checklists" and isinstance(new.get("items"), list):
        a = sum(1 for i in old.get("items") or [] if isinstance(i, dict) and i.get("done"))
        b = sum(1 for i in new["items"] if isinstance(i, dict) and i.get("done"))
        if b != a:
            return f"{b} of {len(new['items'])} steps done"
    if old.get("status") != new.get("status") and new.get("status"):
        return _SHOP_ST.get(new["status"], str(new["status"])) if kind == "shopping" else str(new["status"])
    return ""


def workspace_changes(old, new):
    """[(kind, action, id, title, detail)] between two workspace documents."""
    out = []
    was_trashed = {str(x.get("id", ""))[2:] for x in old.get("trash") or [] if isinstance(x, dict)}
    for kind in ACTIVITY_KINDS:
        a = {x.get("id"): x for x in old.get(kind) or [] if isinstance(x, dict) and x.get("id")}
        b = {x.get("id"): x for x in new.get(kind) or [] if isinstance(x, dict) and x.get("id")}
        for i, x in b.items():
            if i not in a:
                out.append((kind, "restored" if i in was_trashed else "added", i, _act_title(x), ""))
            elif _stamp(x) != _stamp(a[i]):
                out.append((kind, "changed", i, _act_title(x), _act_detail(kind, a[i], x)))
        for i, x in a.items():
            if i not in b:
                out.append((kind, "deleted", i, _act_title(x), ""))
    return out


def log_activity(car_id, user, changes, at=None):
    if not changes:
        return
    at = at or now()
    t = time.time()
    path = activity_path(car_id)
    log = read_json(path, [])
    log = log if isinstance(log, list) else []
    for kind, action, i, title, detail in changes:
        last = next((e for e in reversed(log[-40:]) if e.get("id") == i and e.get("user") == user), None)
        if last and action == "changed" and last.get("action") in ("added", "changed") and t - last.get("t", 0) < ACTIVITY_MERGE:
            last.update(at=at, t=t, title=title or last.get("title", ""), n=last.get("n", 1) + 1)
            if detail:
                last["detail"] = detail
            continue
        log.append({"at": at, "t": t, "user": user, "kind": kind, "action": action, "id": i, "title": title, "detail": detail, "n": 1})
    write_json(path, log[-ACTIVITY_MAX:], backup=False)


def get_activity(car_id, limit=100):
    log = read_json(activity_path(car_id), [])
    return [{k: v for k, v in e.items() if k != "t"} for e in reversed(log if isinstance(log, list) else [])][:max(1, min(ACTIVITY_MAX, int(limit)))]


def workspace_rev(car_id):
    return get_workspace(car_id)["rev"]


# ================================================================ note history (request 54)
# data/cars/<car>/note-history.json: { noteId: [{ id, at, t, user, title, body }] oldest first, at most NOTE_HIST_MAX }. Written on
# every workspace save that changes a note's title or text: the same person saving the same note again within NOTE_HIST_MERGE
# seconds updates their last version, so a version is one sitting, not one keystroke (except when the note goes back to an older
# version: Restore, so the version it replaced is kept). The first change also keeps the note as it
# was before (user "" = from before Note history). Histories of notes that are gone for good (not in the notes or the trash) go.
NOTE_HIST_MAX = 40
NOTE_HIST_MERGE = 10 * 60
NOTE_HIST_BODY = 400_000


def note_history_path(car_id):
    return os.path.join(car_dir(car_id), "note-history.json")


def _note_state(n):
    return str(n.get("title") or "")[:300], str(n.get("body") or "")[:NOTE_HIST_BODY]


def record_note_versions(car_id, user, cur, new, t=None):
    old = {n.get("id"): n for n in cur.get("notes") or [] if isinstance(n, dict)}
    changed = [n for n in new.get("notes") or [] if isinstance(n, dict) and n.get("id")
               and (n.get("id") not in old or _note_state(old[n.get("id")]) != _note_state(n))]
    if not changed:
        return
    t = t or time.time()
    path = note_history_path(car_id)
    doc = read_json(path, {})
    doc = doc if isinstance(doc, dict) else {}
    for n in changed:
        nid = str(n["id"])[:60]
        vers = doc.get(nid) if isinstance(doc.get(nid), list) else []
        was = old.get(n["id"])
        if not vers and was and any(_note_state(was)):
            title, body = _note_state(was)
            vers.append({"id": secrets.token_hex(6), "at": str(was.get("updated") or was.get("created") or now()), "t": 0, "user": "",
                         "title": title, "body": body})
        title, body = _note_state(n)
        last = vers[-1] if vers else None
        restored = any((v.get("title"), v.get("body")) == (title, body) for v in vers[:-1])   # a Restore keeps what it replaced
        if last and last.get("user") == user and t - (last.get("t") or 0) < NOTE_HIST_MERGE and not restored:
            last.update(at=now(), t=t, title=title, body=body)
        else:
            vers.append({"id": secrets.token_hex(6), "at": now(), "t": t, "user": user, "title": title, "body": body})
        doc[nid] = vers[-NOTE_HIST_MAX:]
    keep = {str(n.get("id")) for n in new.get("notes") or [] if isinstance(n, dict)}
    keep |= {str((x.get("rec") or {}).get("id")) for x in new.get("trash") or [] if isinstance(x, dict) and x.get("kind") == "notes"}
    write_json(path, {k: v for k, v in doc.items() if k in keep}, backup=False)


def note_history(car_id, note_id):
    """versions of a note, newest first, without their text"""
    doc = read_json(note_history_path(car_id), {})
    vers = doc.get(str(note_id)) if isinstance(doc, dict) and isinstance(doc.get(str(note_id)), list) else []
    return [{"id": v.get("id"), "at": v.get("at"), "user": v.get("user") or "", "title": v.get("title") or "",
             "words": len(str(v.get("body") or "").split()), "chars": len(str(v.get("body") or ""))} for v in reversed(vers) if isinstance(v, dict)]


def note_version(car_id, note_id, vid):
    doc = read_json(note_history_path(car_id), {})
    for v in (doc.get(str(note_id)) or []) if isinstance(doc, dict) else []:
        if isinstance(v, dict) and v.get("id") == vid:
            return {k: v.get(k) for k in ("id", "at", "user", "title", "body")}
    raise KeyError(vid)


# ================================================================ toolbox (per account, shared by all of that person's cars)
TOOLBOX_COLLECTIONS = ("tools",)


def toolbox_path(user):
    return p("users", norm_user(user), "toolbox.json")


def get_toolbox(user):
    tb = read_json(toolbox_path(user), None)
    if not isinstance(tb, dict):
        tb = {}
    tb["rev"] = tb.get("rev") if isinstance(tb.get("rev"), int) else 0
    tb["tools"] = [t for t in tb.get("tools") or [] if _tool_ok(t)] if isinstance(tb.get("tools"), list) else []
    tb["deleted"] = tb.get("deleted") if isinstance(tb.get("deleted"), dict) else {}
    return tb


def _share_list(names, owner, valid, groups=()):
    """A clean list of account names to share with: real accounts, not the owner, no repeats. With `groups`
    (ids of the owner's groups), "group:<id>" entries share with everyone in that group."""
    out = []
    for n in names if isinstance(names, list) else []:
        if isinstance(n, str) and n.startswith("group:"):
            if n[6:] in groups and n not in out:
                out.append(n)
            continue
        n = norm_user(n) if isinstance(n, str) else ""
        if n in valid and n != owner and n not in out:
            out.append(n)
    return out


TOOL_TEXT = {"id": 80, "name": 300, "brand": 120, "pn": 120, "price": 40, "url": 2000, "img": 2000, "source": 80,
             "notes": 2000, "acquired": 10, "created": 40, "updated": 40, "updatedBy": 40, "loc": 20, "bin": 20}
TOOL_MAX = 3000


def safe_link(u):
    """Only http(s) links are kept (a javascript: or data: link in a shared tool would run in a friend's browser)."""
    u = u.strip() if isinstance(u, str) else ""
    return u if re.match(r"https?://[^\s]+$", u, re.I) else ""


def _tool_ok(t):
    return isinstance(t, dict) and isinstance(t.get("id"), str) and 0 < len(t["id"]) <= TOOL_TEXT["id"]


def _clean_tool(t, owner, valid, groups=()):
    """One toolbox entry as stored: known text fields are strings of bounded length, links are http(s),
    share / co-owner lists name real accounts (shares may also name the owner's groups). `kind` is "tool" (default) or
    "part" (a part owned together, before locations; hidden since); `loc` / `bin` = the location (locations.py) and bin it's
    kept in ("" = the owner's own garage); `keptAt` is the old "whose garage it's in" (moved into `loc` by locations.migrate).
    Returns None for anything that isn't a tool."""
    if not _tool_ok(t):
        return None
    out = {}
    for k, v in t.items():
        if not isinstance(k, str) or len(k) > 40:
            continue
        if k in TOOL_TEXT:
            out[k] = (v if isinstance(v, str) else "" if v is None else str(v))[:TOOL_TEXT[k]]
        elif k == "shares":
            out[k] = _share_list(v, owner, valid, groups)
        elif k == "coowners":
            out[k] = _share_list(v, owner, valid)
        elif k == "kind":
            if v in ("tool", "part"):
                out[k] = v
        elif k == "keptAt":
            v = (v if v == "floats" else norm_user(v)) if isinstance(v, str) else ""
            out[k] = v if v in ("", "floats") or v in valid else ""
        elif k == "gone":
            out[k] = bool(v)
        elif k == "from":
            # where it was bought: { car, carName, shop, project, projectTitle } (strings or null)
            out[k] = {kk: vv[:200] if isinstance(vv, str) else None for kk, vv in v.items()
                      if isinstance(kk, str) and (vv is None or isinstance(vv, str))} if isinstance(v, dict) else None
        elif isinstance(v, (str, int, float, bool)) or v is None:
            out[k] = v[:2000] if isinstance(v, str) else v
    out["url"] = safe_link(out.get("url", ""))
    if out.get("img") and not (safe_link(out["img"]) or out["img"].startswith("/api/")):
        out["img"] = ""
    return out


def _clean_toolbox_doc(doc, owner, valid, groups=()):
    if not isinstance(doc, dict) or not isinstance(doc.get("tools", []), list):
        raise ValueError("bad toolbox")
    tools = [x for x in (_clean_tool(t, owner, valid, groups) for t in doc.get("tools", [])[:TOOL_MAX]) if x]
    deleted = {k: v for k, v in (doc.get("deleted") or {}).items() if isinstance(k, str) and isinstance(v, str)} \
        if isinstance(doc.get("deleted"), dict) else {}
    return {"tools": tools, "deleted": deleted, "shareAll": _share_list(doc.get("shareAll"), owner, valid, groups)}


def put_toolbox(user, doc, base_rev):
    """Save a person's toolbox like a workspace: returns (rev, merged_doc_or_None).
    Sharing: `shareAll` (the whole toolbox) and each tool's `shares` list account names that can see it;
    a tool's `coowners` own it together with this person (they see it as theirs and can edit it, see co_update_tool)."""
    owner = norm_user(user)
    valid = set(_accounts()["users"])
    groups = {g["id"] for g in groups_for(owner)}
    doc = _clean_toolbox_doc(doc, owner, valid, groups)   # other people's tools (`shared`) and anything unknown are dropped
    try:
        base = None if base_rev is None else int(base_rev)
    except (TypeError, ValueError):
        raise ValueError("bad revision")
    with _lock:
        cur = get_toolbox(user)
        if base is not None and base == int(cur["rev"]):
            new, merged = doc, None
            new["deleted"] = {**cur.get("deleted", {}), **doc["deleted"]}
        else:
            new = merge(cur, doc, TOOLBOX_COLLECTIONS)
            new["shareAll"] = _share_list(new.get("shareAll"), owner, valid, groups)
            merged = new
        new["rev"] = int(cur["rev"]) + 1
        write_json(toolbox_path(user), new)
        if merged is not None:
            merged["rev"] = new["rev"]
        return new["rev"], merged


def shared_tools(user):
    """Tools other accounts share with `user`, each with `owner` = whose toolbox it's in, `co` = True when
    `user` is a co-owner (owns it together with them) rather than just someone it's shown to, and `groups` = ids of
    the groups (both people in them) it's shared into. Parts (`kind: "part"`) only go to their co-owners."""
    user = norm_user(user)
    mine = {g["id"]: g for g in groups_for(user)}
    locs = _locations()["locations"]
    here_ok = {lid for lid, x in locs.items() if user in x["members"]}
    homes = {x["home"]: lid for lid, x in locs.items() if x.get("home")}
    out = []
    for name in sorted(_accounts()["users"]):
        if name == user:
            continue
        tb = get_toolbox(name)   # skips anything that isn't a tool, so one bad file can't break everyone's toolbox
        # a group share counts while both of you are in that group
        both = {gid for gid, g in mine.items() if name in g["members"]}
        via_all = [x[6:] for x in tb.get("shareAll") or [] if isinstance(x, str) and x[6:] in both and x.startswith("group:")]
        everything = user in (tb.get("shareAll") or [])
        for t in tb["tools"]:
            if t.get("gone"):
                continue
            co = user in (t.get("coowners") or [])
            if t.get("kind") == "part" and not co:
                continue
            via = sorted(set(via_all + [x[6:] for x in t.get("shares") or [] if isinstance(x, str) and x.startswith("group:") and x[6:] in both]))
            here = t.get("loc") if t.get("loc") in locs else homes.get(name)
            at = t.get("kind") != "part" and here in here_ok
            if co or everything or via or at or user in (t.get("shares") or []):
                out.append(dict(t, owner=name, co=co, groups=via, at=here if at else None))
    return out


def shared_tools_sig(user):
    """Changes when a tool shared with `user` changes (polled with the toolbox revision), or a group or location of theirs does,
    or a spare part they can see."""
    import locations   # locations imports store
    raw = "|".join(f"{t['owner']}:{t.get('id')}:{t.get('updated', '')}:{t['co']}:{','.join(t['groups'])}:{t.get('at')}" for t in shared_tools(user))
    raw += "|" + "|".join(f"{g['id']}:{g['name']}:{','.join(g['members'])}" for g in groups_for(user))
    raw += "|" + locations.sig(user) + "|" + locations.parts_sig(user)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def _iso_ms():
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())


def import_bought(tb, car, shopping, projects, me):
    """The server's copy of Toolbox.importBought (toolbox.js; keep the two in step): put the car's shopping items of kind Tool
    that `me` bought into `me`'s toolbox `tb`, hide ones `me` no longer holds, and copy `owners` (co-owners) / `place` (the
    location it's kept in) when they changed on the list (`from.sync`). Parts stay on the shopping list (spare parts, locations.py);
    entries from before that (`kind: "part"`) are hidden. Returns True if `tb` changed."""
    changed = False
    by_id = {t["id"]: t for t in tb["tools"]}
    valid = set(_accounts()["users"])
    for s in shopping:
        if not isinstance(s, dict) or not s.get("name") or not isinstance(s.get("id"), str):
            continue
        owners = [u for u in s.get("owners") or [] if isinstance(u, str) and u != me]
        wanted = s.get("kind") == "tool"
        tid = f"shop-{car['id']}-{s['id']}"
        ex = by_id.get(tid)
        if not wanted or (s.get("buyer") and s["buyer"] != me):
            if ex and not ex.get("gone"):
                ex["gone"], ex["updated"], changed = True, _iso_ms(), True
            continue
        if s.get("status") == "need" or (s.get("buyer") or car.get("owner")) != me:
            continue
        kind = "tool"
        place = s.get("place") if isinstance(s.get("place"), str) else ""
        sync = json.dumps([owners, place], separators=(",", ":"), ensure_ascii=False)   # same text as JSON.stringify
        if ex:
            if ex.get("gone"):
                ex["gone"], ex["updated"], changed = False, _iso_ms(), True
            if (ex.get("kind") or "tool") != kind:
                ex["kind"], ex["updated"], changed = kind, _iso_ms(), True
            frm = ex.get("from") if isinstance(ex.get("from"), dict) else {}
            if (frm.get("sync") or '[[],""]') != sync:
                ex["coowners"] = _share_list(owners, me, valid)
                if place:   # a place picked on the list moves it; clearing it there leaves the tool where it is
                    ex["loc"], ex["bin"] = place, ""
                ex["from"] = dict(frm, sync=sync)
                ex["updated"], changed = _iso_ms(), True
            continue
        if tid in tb["deleted"]:
            continue
        pj = next((x for x in projects if isinstance(x, dict) and x.get("id") == s.get("project")), None) if s.get("project") else None
        t = _clean_tool({"id": tid, "kind": kind, "name": s["name"], "brand": "", "pn": s.get("pn") or "", "price": s.get("price") or "",
                         "url": s.get("url") or "", "img": s.get("img") or "", "source": s.get("source") or "", "notes": s.get("notes") or "",
                         "acquired": str(s.get("updated") or _iso_ms())[:10], "coowners": owners, "loc": place, "bin": "",
                         "from": {"car": car["id"], "carName": car.get("name") or "", "shop": s["id"], "project": s.get("project") or None,
                                  "projectTitle": (pj or {}).get("title") or "", "sync": sync},
                         "created": _iso_ms(), "updated": _iso_ms()}, me, valid)
        tb["tools"].insert(0, t)
        by_id[tid] = t
        changed = True
    return changed


def sync_bought(car, ws, skip=None):
    """Run import_bought for everyone on the car (owner + shares) except `skip` (whose own browser does it)."""
    if not car:
        return
    people = [car.get("owner")] + [x.get("user") for x in car.get("shares") or []]
    for me in dict.fromkeys(u for u in people if u and u != skip and user_exists(u)):
        with _lock:
            tb = get_toolbox(me)
            if import_bought(tb, car, ws.get("shopping") or [], ws.get("projects") or [], me):
                tb["rev"] = int(tb["rev"]) + 1
                write_json(toolbox_path(me), tb)


CO_FIELDS = ("name", "brand", "pn", "price", "url", "img", "notes", "acquired")   # where it's kept: locations.place_tool


def co_update_tool(user, owner, tool_id, fields, leave=False):
    """A co-owner edits a tool kept in `owner`'s toolbox (only the descriptive fields), or leaves it (`leave`)."""
    user, owner = norm_user(user), norm_user(owner)
    if owner not in _accounts()["users"]:
        raise ValueError("no such account")
    with _lock:
        tb = get_toolbox(owner)
        t = next((x for x in tb["tools"] if x.get("id") == tool_id and not x.get("gone")), None)
        if not t or user not in (t.get("coowners") or []):
            raise Denied("you aren't a co-owner of that tool")
        if leave:
            t["coowners"] = [u for u in t["coowners"] if u != user]
        else:
            valid = set(_accounts()["users"])
            patch = _clean_tool({"id": tool_id, **{k: v for k, v in (fields or {}).items() if k in CO_FIELDS}}, owner, valid)
            for k in CO_FIELDS:
                if k in (fields or {}):
                    t[k] = patch.get(k, "")
        t["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
        t["updatedBy"] = user
        tb["rev"] = int(tb["rev"]) + 1
        write_json(toolbox_path(owner), tb)
        return dict(t, owner=owner, co=not leave)


# ================================================================ groups (people who share tools with each other)
# data/groups.json { "groups": { id: { id, name, owner, members: [user], created } } }. The owner is always a member.
# Tools are shared into a group with "group:<id>" in a tool's `shares` or the toolbox's `shareAll`; everyone in the
# group sees them while the tool's owner is still in it (checked when reading, see shared_tools).
GROUP_ID_RE = re.compile(r"[0-9a-f]{10}")


def _groups():
    d = read_json(p("groups.json"), None)
    g = d.get("groups") if isinstance(d, dict) else None
    return g if isinstance(g, dict) else {}


def _save_groups(groups):
    write_json(p("groups.json"), {"groups": groups})


def _group_view(g, valid):
    members = [m for m in g.get("members") or [] if m in valid]
    return {"id": g["id"], "name": g.get("name") or "Group", "owner": g.get("owner"), "members": members, "created": g.get("created", ""),
            "roles": [r for r in g.get("roles") or [] if isinstance(r, str)]}


def all_groups():
    """Every group (admins' view)."""
    valid = set(_accounts()["users"])
    return sorted([_group_view(g, valid) for g in _groups().values() if isinstance(g, dict) and g.get("id")], key=lambda g: g["name"].lower())


def admin_save_group(gid, body):
    """An admin creates (gid None) or changes a group: name, members, owner, roles (permissions for everyone in it)."""
    acc = _accounts()
    valid, roles = set(acc["users"]), set(acc.get("roles", {}))
    with _lock:
        groups = _groups()
        if gid is None:
            gid = secrets.token_hex(5)
            groups[gid] = {"id": gid, "name": _group_name(body.get("name")), "owner": None, "members": [], "created": now(), "roles": []}
        g = groups.get(gid)
        if not isinstance(g, dict):
            raise Denied("no such group")
        if "name" in body:
            g["name"] = _group_name(body["name"])
        if "members" in body:
            g["members"] = [m for m in dict.fromkeys(norm_user(x) for x in body["members"] or [] if isinstance(x, str)) if m in valid]
        if "roles" in body:
            g["roles"] = sorted({str(r) for r in body["roles"] or []} & roles)
        if "owner" in body and norm_user(body["owner"]) in valid:
            g["owner"] = norm_user(body["owner"])
        if g.get("owner") and g["owner"] not in g["members"]:
            g["members"].insert(0, g["owner"])
        if not g.get("owner") and g["members"]:
            g["owner"] = g["members"][0]
        if not g["members"]:
            raise ValueError("a group needs at least one person in it")
        _save_groups(groups)
        return _group_view(g, valid)


def groups_for(user):
    """The groups `user` is in (members limited to accounts that still exist)."""
    user = norm_user(user)
    valid = set(_accounts()["users"])
    out = [_group_view(g, valid) for g in _groups().values() if isinstance(g, dict) and g.get("id")]
    return sorted([g for g in out if user in g["members"]], key=lambda g: g["name"].lower())


def _group_name(name):
    name = (name if isinstance(name, str) else "").strip()[:60]
    if not name:
        raise ValueError("give the group a name")
    return name


def create_group(user, name, members):
    user = norm_user(user)
    valid = set(_accounts()["users"])
    with _lock:
        groups = _groups()
        gid = secrets.token_hex(5)
        groups[gid] = {"id": gid, "name": _group_name(name), "owner": user,
                       "members": [user] + _share_list(members, user, valid), "created": now()}
        _save_groups(groups)
        return _group_view(groups[gid], valid)


def update_group(user, gid, body):
    """The group's owner (or an admin) renames it / sets its members; any member can add people or leave (`leave`)."""
    user = norm_user(user)
    valid = set(_accounts()["users"])
    with _lock:
        groups = _groups()
        g = groups.get(gid)
        if not isinstance(g, dict) or user not in (g.get("members") or []) and not is_admin(user):
            raise Denied("you aren't in that group")
        boss = g.get("owner") == user or is_admin(user)
        if body.get("leave"):
            g["members"] = [m for m in g["members"] if m != user]
            if not [m for m in g["members"] if m in valid]:
                del groups[gid]
                _save_groups(groups)
                return None
            if g.get("owner") == user:
                g["owner"] = next(m for m in g["members"] if m in valid)
        else:
            if "name" in body:
                g["name"] = _group_name(body["name"])
            if "members" in body:
                want = [g["owner"]] + _share_list(body["members"], g["owner"], valid)
                if g.get("roles") and not is_admin(user) and sorted(want) != sorted(m for m in g["members"] if m in valid):
                    raise Denied("this group gives its members permissions, so only an admin can change who's in it")
                if not boss and any(m not in want for m in g["members"] if m in valid):
                    raise Denied(f"only {g['owner']} (who made the group) can take people out")
                g["members"] = want
        _save_groups(groups)
        return _group_view(g, valid)


def delete_group(user, gid):
    user = norm_user(user)
    with _lock:
        groups = _groups()
        g = groups.get(gid)
        if not isinstance(g, dict):
            raise Denied("no such group")
        if g.get("owner") != user and not is_admin(user):
            raise Denied(f"only {g.get('owner')} (who made the group) can delete it")
        del groups[gid]
        _save_groups(groups)


def _locations():
    """data/locations.json (locations.py has the rules): { "locations": { id: {...} }, "migrated": 1 }, malformed entries dropped."""
    d = read_json(p("locations.json"), None)
    d = d if isinstance(d, dict) else {}
    locs = d.get("locations") if isinstance(d.get("locations"), dict) else {}
    out = {}
    for lid, x in locs.items():
        if not (isinstance(lid, str) and isinstance(x, dict) and isinstance(x.get("members"), list)):
            continue
        x["id"] = lid
        x["name"] = x.get("name") if isinstance(x.get("name"), str) else "Location"
        x["members"] = [m for m in x["members"] if isinstance(m, str)]
        x["bins"] = [b for b in x.get("bins") or [] if isinstance(b, dict) and isinstance(b.get("id"), str) and isinstance(b.get("name"), str)] \
            if isinstance(x.get("bins"), list) else []
        x["owner"] = x.get("owner") if isinstance(x.get("owner"), str) and x["owner"] in x["members"] else None
        out[lid] = x
    return {**{k: v for k, v in d.items() if k != "locations"}, "locations": out}


def _drop_from_locations(name):
    """An account is deleted: out of every location; its own garage and locations nobody is left in go."""
    with _lock:
        d = _locations()
        for lid, x in list(d["locations"].items()):
            if x.get("home") == name:
                del d["locations"][lid]
                continue
            if name in x["members"]:
                x["members"] = [m for m in x["members"] if m != name]
                if x.get("owner") == name:
                    x["owner"] = None
                if not x["members"]:
                    del d["locations"][lid]
        write_json(p("locations.json"), d)


def _drop_from_groups(name):
    groups = _groups()
    for gid, g in list(groups.items()):
        if not isinstance(g, dict):
            continue
        g["members"] = [m for m in g.get("members") or [] if m != name]
        if not g["members"]:
            del groups[gid]
        elif g.get("owner") == name:
            g["owner"] = g["members"][0]
    _save_groups(groups)


# ================================================================ files (photos / PDFs of service reports, per car)
# data/cars/<car>/files/<id>.<ext> + index.json { id: { id, name, type, size, created, by } }. The type comes from the
# file's first bytes, never from what the browser says, so nothing but pictures and PDFs is ever served back.
FILE_MAX = 40 * 1024 * 1024
FILE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
              "image/heic": ".heic", "application/pdf": ".pdf"}
FILE_ID_RE = re.compile(r"[0-9a-f]{16}")


def sniff_type(head):
    if head[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if head[:5] == b"%PDF-":
        return "application/pdf"
    if head[4:8] == b"ftyp" and head[8:12] in (b"heic", b"heix", b"mif1", b"msf1", b"heim", b"heis", b"hevc"):
        return "image/heic"
    return None


def files_dir(car_id):
    return os.path.join(car_dir(car_id), "files")


def _files_index(car_id):
    idx = read_json(os.path.join(files_dir(car_id), "index.json"), {})
    return idx if isinstance(idx, dict) else {}


def save_file(user, car_id, name, stream, size):
    """Store an uploaded photo / PDF for a car (edit access). `stream` has exactly `size` bytes. Returns its record."""
    require(user, car_id, "edit")
    if size <= 0 or size > FILE_MAX:
        raise ValueError(f"files can be up to {FILE_MAX // (1024 * 1024)} MB")
    d = files_dir(car_id)
    os.makedirs(d, exist_ok=True)
    fid = secrets.token_hex(8)
    tmp = os.path.join(d, fid + ".part")
    try:
        got = 0
        with open(tmp, "wb") as f:
            while got < size:
                buf = stream.read(min(size - got, 1 << 20))
                if not buf:
                    raise ValueError("upload interrupted")
                f.write(buf)
                got += len(buf)
        with open(tmp, "rb") as f:
            typ = sniff_type(f.read(16))
        if not typ:
            raise ValueError("only photos (JPEG, PNG, WebP, HEIC, GIF) and PDFs can be attached")
        os.replace(tmp, os.path.join(d, fid + FILE_TYPES[typ]))
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    name = re.sub(r"[\x00-\x1f/\\\\]+", " ", str(name or "")).strip()[:200] or ("scan" + FILE_TYPES[typ])
    meta = {"id": fid, "name": name, "type": typ, "size": size, "created": now(), "by": norm_user(user)}
    with _lock:
        idx = _files_index(car_id)
        idx[fid] = meta
        write_json(os.path.join(d, "index.json"), idx, backup=False)
    return meta


def file_for(user, car_id, fid):
    """(path, record) of a car's stored file (view access); KeyError if there's no such file."""
    require(user, car_id, "view")
    meta = _files_index(car_id).get(fid) if FILE_ID_RE.fullmatch(fid or "") else None
    if not meta or meta.get("type") not in FILE_TYPES:
        raise KeyError("no such file")
    return os.path.join(files_dir(car_id), fid + FILE_TYPES[meta["type"]]), meta


def delete_file(user, car_id, fid):
    require(user, car_id, "edit")
    if not FILE_ID_RE.fullmatch(fid or ""):
        raise KeyError("no such file")
    with _lock:
        idx = _files_index(car_id)
        meta = idx.pop(fid, None)
        if meta:
            path = os.path.join(files_dir(car_id), fid + FILE_TYPES.get(meta.get("type"), ""))
            if os.path.isfile(path):
                os.remove(path)
            write_json(os.path.join(files_dir(car_id), "index.json"), idx, backup=False)
    return bool(meta)


def inbox_path(car_id):
    return os.path.join(car_dir(car_id), "inbox.json")


# ================================================================ migration
def legacy_garage():
    """Cars from the single-user layout (data/users/local/...), if any are still waiting to be claimed."""
    g = read_json(p("users", "local", "garage.json"), None)
    return g if g and isinstance(g.get("cars"), list) else None


def migrate_old_files():
    """Oldest layout (data/workspace.json) -> legacy 'local' layout, so the account migration can pick it up."""
    old_ws = p("workspace.json")
    if os.path.exists(old_ws) and not legacy_garage() and not all_car_ids():
        target = p("users", "local", "cars", DEFAULT_CAR["id"], "workspace.json")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.move(old_ws, target)
        write_json(p("users", "local", "garage.json"), {"cars": [dict(DEFAULT_CAR)], "active": DEFAULT_CAR["id"]})


def claim_legacy(owner):
    """Move the pre-login garage (user 'local') into per-car storage owned by `owner`."""
    g = legacy_garage()
    if not g:
        return 0
    owner = norm_user(owner)
    n = 0
    with _lock:
        order = []
        for car in g["cars"]:
            cid = car["id"] if CAR_ID_RE.match(car.get("id", "")) and not os.path.exists(p("cars", car["id"])) else new_car_id(car)
            dst = p("cars", cid)
            src = p("users", "local", "cars", car["id"])
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            if os.path.isdir(src):
                shutil.move(src, dst)
            os.makedirs(dst, exist_ok=True)
            for junk in ("workspace.json.bak", "workspace.json.tmp", "inbox.json.bak"):
                if os.path.exists(os.path.join(dst, junk)):
                    os.remove(os.path.join(dst, junk))
            car = dict(car, id=cid, owner=owner, shares=[])
            car.setdefault("created", now())
            save_car(car)
            order.append(cid)
            n += 1
        save_garage(owner, {"active": g.get("active") if g.get("active") in order else (order[0] if order else None), "order": order})
        shutil.move(p("users", "local"), p("users", f"_migrated-local-{int(time.time())}"))
    return n
