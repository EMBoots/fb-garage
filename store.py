"""
Garage storage: accounts, sessions, cars (with sharing) and per-car workspaces.

Everything is plain JSON under the data folder (GARAGE_DATA, default ./data):

    accounts.json                    users: name -> scrypt password hash, admin flag, role ids; roles: id -> name, permissions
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
COLLECTIONS = ("notes", "checklists", "shopping", "history", "projects")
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


def list_users():
    return [{"user": k, "admin": bool(v.get("admin")), "display": v.get("display", k), "created": v.get("created"),
             "roles": v.get("roles", [])}
            for k, v in sorted(_accounts()["users"].items())]


# ================================================================ roles
# A role is a named set of permissions that admins give to accounts. Admins have every permission.
PERMISSIONS = {"manuals.upload": "Upload manuals"}
DEFAULT_ROLES = {"uploader": {"name": "Manual uploader", "perms": ["manuals.upload"]}}


def _roles(acc):
    if "roles" not in acc:   # first use: start with a ready-made role (deleting it later sticks)
        acc["roles"] = json.loads(json.dumps(DEFAULT_ROLES))
    return acc["roles"]


def list_roles():
    with _lock:
        acc = _accounts()
        if "roles" not in acc and acc["users"]:
            _roles(acc)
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
    return {x for r in rec.get("roles", []) for x in roles.get(r, {}).get("perms", []) if x in PERMISSIONS}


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
        del acc["users"][name]
        write_json(p("accounts.json"), acc)
        udir = p("users", name)
        if os.path.isdir(udir):
            shutil.rmtree(udir)
    end_sessions_for(name)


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
    n, until = _fails.get(key, (0, 0))
    return max(0, int(until - time.time()))


def throttle_fail(key):
    n, _ = _fails.get(key, (0, 0))
    n += 1
    wait = 0 if n < 5 else min(900, 30 * 2 ** (n - 5))
    _fails[key] = (n, time.time() + wait)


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
    mine.sort(key=lambda c: (order.get(c["id"], 10_000), c["role"] != "owner", c.get("name", "")))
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
    user = norm_user(user)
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


def update_car(user, car_id, fields):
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
    out["deleted"] = {k: v for k, v in deleted.items() if v >= cutoff}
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


def put_workspace(user, car_id, doc, base_rev):
    """Save a workspace. Returns (rev, merged_doc_or_None). merged_doc is set when others changed it meanwhile."""
    with _lock:
        require(user, car_id, "edit")
        cur = get_workspace(car_id)
        if base_rev is not None and int(base_rev) == int(cur["rev"]):
            new, merged = dict(doc), None
            new["deleted"] = {**cur.get("deleted", {}), **(doc.get("deleted") or {})}
        else:
            new = merge(cur, doc)
            merged = new
        new["rev"] = int(cur["rev"]) + 1
        write_json(os.path.join(car_dir(car_id), "workspace.json"), new)
        if merged is not None:
            merged["rev"] = new["rev"]
        return new["rev"], merged


def workspace_rev(car_id):
    return get_workspace(car_id)["rev"]


# ================================================================ toolbox (per account, shared by all of that person's cars)
TOOLBOX_COLLECTIONS = ("tools",)


def toolbox_path(user):
    return p("users", norm_user(user), "toolbox.json")


def get_toolbox(user):
    tb = read_json(toolbox_path(user), None) or {"rev": 0, "tools": [], "deleted": {}}
    tb.setdefault("rev", 0)
    tb.setdefault("tools", [])
    tb.setdefault("deleted", {})
    return tb


def _share_list(names, owner, valid):
    """A clean list of account names to share with: real accounts, not the owner, no repeats."""
    out = []
    for n in names if isinstance(names, list) else []:
        n = norm_user(n) if isinstance(n, str) else ""
        if n in valid and n != owner and n not in out:
            out.append(n)
    return out


def put_toolbox(user, doc, base_rev):
    """Save a person's toolbox like a workspace: returns (rev, merged_doc_or_None).
    Sharing: `shareAll` (the whole toolbox) and each tool's `shares` list account names that can see it."""
    if not isinstance(doc, dict) or not isinstance(doc.get("tools", []), list):
        raise ValueError("bad toolbox")
    doc = {k: v for k, v in doc.items() if k != "shared"}   # other people's tools come with GET; never stored here
    owner = norm_user(user)
    valid = set(_accounts()["users"])
    with _lock:
        cur = get_toolbox(user)
        if base_rev is not None and int(base_rev) == int(cur["rev"]):
            new, merged = dict(doc), None
            new["deleted"] = {**cur.get("deleted", {}), **(doc.get("deleted") or {})}
        else:
            new = merge(cur, doc, TOOLBOX_COLLECTIONS)
            merged = new
        new["shareAll"] = _share_list(new.get("shareAll"), owner, valid)
        for t in new.get("tools", []):
            if "shares" in t:
                t["shares"] = _share_list(t.get("shares"), owner, valid)
        new["rev"] = int(cur["rev"]) + 1
        write_json(toolbox_path(user), new)
        if merged is not None:
            merged["rev"] = new["rev"]
        return new["rev"], merged


def shared_tools(user):
    """Tools other accounts share with `user` (their whole toolbox, or single tools), each with `owner` = who has it."""
    user = norm_user(user)
    names = sorted(_accounts()["users"])
    out = []
    for name in names:
        if name == user:
            continue
        tb = read_json(toolbox_path(name), None)
        if not tb:
            continue
        everything = user in (tb.get("shareAll") or [])
        for t in tb.get("tools", []):
            if t.get("gone"):
                continue
            if everything or user in (t.get("shares") or []):
                out.append(dict(t, owner=name))
    return out


def shared_tools_sig(user):
    """Changes when a tool shared with `user` changes (polled with the toolbox revision)."""
    raw = "|".join(f"{t['owner']}:{t.get('id')}:{t.get('updated', '')}" for t in shared_tools(user))
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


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
