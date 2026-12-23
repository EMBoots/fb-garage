"""Locations (owner request 40): places where tools and spare parts are kept (a garage, a shared shop, a storage unit).

Sharing goes by location: everyone who's a member of a location sees, and can use, every tool and spare part kept there.
data/locations.json = { "locations": { id: { id, name, kind, owner (account or null), members: [account], bins: [{ id, name }],
home (account, for that person's own garage), created, createdBy, updated } }, "migrated": 1 }

- Every account gets its own garage (`home`), made the first time it's needed. It can't be deleted or left by its person.
- Anyone can make more; a non-admin can make up to LOC_MAX (their own garage doesn't count).
- Any member can rename it, add people and change its bins. Taking people out: the owner (or an admin) when it has one, any member
  when it doesn't. Anyone can leave; a location nobody is in any more is deleted. Deleting: the owner or an admin (any member of a
  location without an owner). Things kept in a deleted location go back to being private to whoever owns them.
- Tools stay in their owner's toolbox.json with `loc` (location id) and `bin` (bin id); store.shared_tools gives members the tools
  kept in their locations. Spare parts stay on their car's shopping list with `place` (location id), `bin` and `fits` ([car id]);
  parts_for() collects the ones a person may see across every car.
"""
import copy
import json
import os
import re
import secrets
import time

import store

LOC_MAX = 5
KINDS = ("home", "shop", "storage", "other")
NAME_MAX = 60
BIN_MAX = 40
ID_RE = re.compile(r"[0-9a-f]{10}")


def _data():
    return store._locations()


def _save(d):
    store.write_json(store.p("locations.json"), d)


def _new_id(d):
    while True:
        i = secrets.token_hex(5)
        if i not in d["locations"]:
            return i


def _name(v, what="location"):
    v = (v if isinstance(v, str) else "").strip()[:NAME_MAX]
    if not v:
        raise ValueError(f"give the {what} a name")
    return v


def _valid():
    return set(store._accounts()["users"])


def view(loc, user):
    """A location as the client gets it, with what `user` may do there."""
    user = store.norm_user(user)
    admin = store.is_admin(user)
    member = user in loc["members"]
    return {**{k: loc.get(k) for k in ("id", "name", "kind", "owner", "members", "bins", "home", "created", "createdBy")},
            "member": member, "own": loc.get("home") == user,
            "canRemove": admin or (member and (not loc.get("owner") or loc["owner"] == user)),
            "canDelete": not loc.get("home") and (admin or loc.get("owner") == user or (member and not loc.get("owner")))}


def _make(d, name, kind, owner, members, by, home=None):
    lid = _new_id(d)
    d["locations"][lid] = {"id": lid, "name": name, "kind": kind if kind in KINDS else "other", "owner": owner,
                           "members": list(dict.fromkeys(m for m in members if m)), "bins": [], "home": home,
                           "created": store.now(), "createdBy": by, "updated": store.now()}
    return d["locations"][lid]


def home_of(user, d=None):
    """`user`'s own garage (made if it doesn't exist yet). Returns its id."""
    user = store.norm_user(user)
    with store._lock:
        own = d is None
        d = d or _data()
        for loc in d["locations"].values():
            if loc.get("home") == user:
                return loc["id"]
        loc = _make(d, f"{user}'s garage", "home", user, [user], user, home=user)
        if own:
            _save(d)
        return loc["id"]


def list_for(user):
    """The locations `user` is in, their own garage first."""
    user = store.norm_user(user)
    home_of(user)
    d = _data()
    mine = [loc for loc in d["locations"].values() if user in loc["members"]]
    mine.sort(key=lambda x: (x.get("home") != user, x["name"].lower()))
    return [view(x, user) for x in mine]


def made_by(user):
    """How many locations `user` made (their own garage not counted)."""
    user = store.norm_user(user)
    return sum(1 for x in _data()["locations"].values() if x.get("createdBy") == user and not x.get("home"))


def create(user, body):
    user = store.norm_user(user)
    body = body if isinstance(body, dict) else {}
    valid = _valid()
    with store._lock:
        if not store.is_admin(user) and made_by(user) >= LOC_MAX:
            raise store.Denied(f"you can have up to {LOC_MAX} locations of your own; delete one or ask an admin")
        d = _data()
        members = [user] + [m for m in (store.norm_user(x) for x in body.get("members") or [] if isinstance(x, str)) if m in valid and m != user]
        loc = _make(d, _name(body.get("name")), body.get("kind"), user if body.get("owned", True) else None, members, user)
        _save(d)
        return view(loc, user)


def _bins(old, new):
    """A clean bin list: [{id, name}] in the given order; new bins get an id."""
    known = {b["id"] for b in old}
    out, seen = [], set()
    for b in new if isinstance(new, list) else []:
        if not isinstance(b, dict):
            continue
        name = (b.get("name") if isinstance(b.get("name"), str) else "").strip()[:NAME_MAX]
        if not name:
            continue
        bid = b.get("id") if isinstance(b.get("id"), str) and b.get("id") in known else secrets.token_hex(4)
        if bid in seen:
            continue
        seen.add(bid)
        out.append({"id": bid, "name": name})
    if len(out) > BIN_MAX:
        raise ValueError(f"a location can have up to {BIN_MAX} bins")
    return out


def update(user, lid, body):
    """Rename / change kind, bins, members, owner, or leave (`leave`). Returns the location (None once it's gone)."""
    user = store.norm_user(user)
    body = body if isinstance(body, dict) else {}
    admin = store.is_admin(user)
    valid = _valid()
    with store._lock:
        d = _data()
        loc = d["locations"].get(lid)
        if not loc or (user not in loc["members"] and not admin):
            raise store.Denied("you aren't in that location")
        if body.get("leave"):
            if loc.get("home") == user:
                raise store.Denied("that's your own garage; it stays yours")
            loc["members"] = [m for m in loc["members"] if m != user]
            if loc.get("owner") == user:
                loc["owner"] = None
            if not loc["members"]:
                del d["locations"][lid]
                _save(d)
                return None
            loc["updated"] = store.now()
            _save(d)
            return view(loc, user)
        can_remove = admin or not loc.get("owner") or loc["owner"] == user
        if "name" in body:
            loc["name"] = _name(body["name"])
        if "kind" in body and body["kind"] in KINDS and not loc.get("home"):
            loc["kind"] = body["kind"]
        if "bins" in body:
            loc["bins"] = _bins(loc["bins"], body["bins"])
        if "members" in body:
            want = [m for m in dict.fromkeys(store.norm_user(x) for x in body["members"] or [] if isinstance(x, str)) if m in valid]
            gone = [m for m in loc["members"] if m not in want]
            if gone and not can_remove:
                raise store.Denied(f"only {loc['owner']} (who owns this location) or an admin can take people out")
            if loc.get("home") and loc["home"] in gone:
                raise store.Denied(f"{loc['home']} can't be taken out of their own garage")
            loc["members"] = want
            if loc.get("owner") and loc["owner"] not in want:
                loc["owner"] = None
        if "owner" in body and not loc.get("home"):
            new = store.norm_user(body["owner"]) if body["owner"] else None
            if loc.get("owner") and loc["owner"] != user and not admin:
                raise store.Denied("only the owner or an admin can change who owns it")
            if new and new not in loc["members"]:
                raise ValueError("the owner has to be one of the people in it")
            loc["owner"] = new
        if not loc["members"]:
            raise ValueError("a location needs at least one person in it")
        loc["updated"] = store.now()
        _save(d)
        return view(loc, user)


def delete(user, lid):
    user = store.norm_user(user)
    with store._lock:
        d = _data()
        loc = d["locations"].get(lid)
        if not loc:
            raise store.Denied("no such location")
        if not view(loc, user)["canDelete"]:
            raise store.Denied("only the owner or an admin can delete it" if loc.get("owner") else "you aren't in that location")
        del d["locations"][lid]
        _save(d)


# ---------------------------------------------------------------- spare parts across cars
def _pn(s):
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper())


def is_spare(s):
    """Bought, not a tool, not fitted, and put somewhere (a location, the old shelf flag or a typed place)."""
    return (isinstance(s, dict) and s.get("status") == "have" and s.get("kind") != "tool" and not s.get("fitted")
            and bool(s.get("place") or s.get("shelf") or s.get("loc")))


def fitted_on(s, jobs):
    """The day a part went on the car ("" = it hasn't): marked by hand, or linked to a finished job (`jobs` = { shopping id: date }, `_jobs`)
    unless somebody put it away or decided otherwise. A copy of fittedOn in workspace.js: keep them in step."""
    if s.get("fitted") or s.get("fitJob") is not None or not _loose(s):
        return str(s.get("fitted") or "")
    return jobs.get(s.get("id"), "")


def _jobs(ws):
    """{ shopping item id: date } of the parts linked to the car's finished jobs (`shop`), the newest entry first like the app"""
    out = {}
    for e in ws.get("history") or []:
        if isinstance(e, dict) and e.get("status") == "done" and isinstance(e.get("shop"), list):
            for i in e["shop"]:
                if isinstance(i, str):
                    out.setdefault(i, str(e.get("date") or e.get("created") or "")[:10])
    return out


def _loose(s):
    return isinstance(s, dict) and s.get("status") == "have" and s.get("kind") != "tool" and not s.get("fitted") \
        and not (s.get("place") or s.get("shelf") or s.get("loc"))


def _car_text(car, ws):
    """Part numbers seen on a car (shopping list, history, specs), for "also fits" hints."""
    bits = [x.get("pn") for x in ws.get("shopping") or [] if isinstance(x, dict)]
    bits += [f"{x.get('title', '')} {x.get('notes', '')}" for x in ws.get("history") or [] if isinstance(x, dict)]
    specs = car.get("specs") if isinstance(car.get("specs"), dict) else {}
    bits += [v.get("v") for v in specs.values() if isinstance(v, dict)]
    return " " + " ".join(re.sub(r"[^A-Z0-9 ]", "", str(b or "").upper()) for b in bits) + " "


def parts_for(user):
    """Spare parts `user` may see: every spare part of the cars they can open, parts kept in their locations and parts they
    co-own; plus bought-but-unsorted ones and ones fitted in the last 60 days on cars they can edit."""
    user = store.norm_user(user)
    mine = {lid for lid, x in _data()["locations"].items() if user in x["members"]}
    cars, wss = {}, {}
    for cid in store.all_car_ids():
        car = store.load_car(cid)
        if not car:
            continue
        cars[cid] = (car, store.access(user, car))
        wss[cid] = store.get_workspace(cid)
    reach = [cid for cid, (car, role) in cars.items() if role]
    texts = {}
    cutoff = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 60 * 86400))
    out = []
    for cid, (car, role) in cars.items():
        edit = role in ("owner", "edit")
        jobs = _jobs(wss[cid])
        for s in wss[cid].get("shopping") or []:
            if not isinstance(s, dict) or not isinstance(s.get("id"), str):
                continue
            if any(not isinstance(s.get(k) or [], list) for k in ("owners", "fits")) or not isinstance(s.get("place") or "", str):
                continue   # saved before clean_workspace checked it: one odd record mustn't empty everyone's toolbox
            co = user in (s.get("owners") or [])
            on = fitted_on(s, jobs) if s.get("status") == "have" and s.get("kind") != "tool" else ""
            spare, loose = is_spare(s), _loose(s) and not on
            fitted = on and on >= cutoff
            if spare:
                if not (role or co or s.get("place") in mine):
                    continue
            elif not ((loose or fitted) and (edit or co)):
                continue
            fits = [{"car": c, "name": cars[c][0].get("name") or c, "why": "marked"} for c in s.get("fits") or [] if c in reach and c != cid]
            pn = _pn(s.get("pn"))
            if spare and len(pn) >= 4:
                for c in reach:
                    if c == cid or any(f["car"] == c for f in fits):
                        continue
                    if c not in texts:
                        texts[c] = _car_text(cars[c][0], wss[c]).replace(" ", "")
                    if pn in texts[c]:
                        fits.append({"car": c, "name": cars[c][0].get("name") or c, "why": "same part number"})
            out.append({**{k: s.get(k) for k in ("id", "name", "pn", "qty", "price", "img", "url", "part", "notes", "place", "bin", "owners", "buyer",
                                                 "fitted", "source", "updated")},
                        "fitted": on, "fitsIds": [c for c in s.get("fits") or [] if c in reach], "car": cid, "carName": car.get("name") or cid,
                        "carOwner": car.get("owner"), "state": "spare" if spare else "loose" if loose else "fitted", "typed": s.get("loc") or "",
                        "can": "edit" if (edit or co) else "bin" if s.get("place") in mine else "view", "alsoFits": fits})
    return out


def parts_sig(user):
    raw = "|".join(f"{x['car']}:{x['id']}:{x.get('updated') or ''}:{x['state']}" for x in parts_for(user))
    return raw


def patch_part(user, car_id, sid, fields):
    """Move a spare part (location / bin), mark it fitted or not, set which cars it also fits. People who can edit the car (or
    co-own the part) can change all of that; other members of the part's location can only move it to another bin there."""
    user = store.norm_user(user)
    fields = fields if isinstance(fields, dict) else {}
    with store._lock:
        car = store.load_car(car_id)
        if not car:
            raise store.Denied("no such car")
        role = store.access(user, car)
        old = store.get_workspace(car_id)
        ws = copy.deepcopy(old)
        s = next((x for x in ws.get("shopping") or [] if isinstance(x, dict) and x.get("id") == sid), None)
        if not s:
            raise store.Denied("no such part")
        d = _data()
        mine = {lid for lid, x in d["locations"].items() if user in x["members"]}
        full = role in ("owner", "edit") or user in (s.get("owners") or [])
        if not full and not (s.get("place") in mine and set(fields) <= {"bin"}):
            raise store.Denied("you can only move it to another bin in this location")
        place = fields["place"] if "place" in fields else s.get("place")
        if "place" in fields:
            if place and place not in mine and place != s.get("place"):
                raise store.Denied("you can only put it in a location you're in")
            s["place"] = place or ""
            s["shelf"] = bool(place) or bool(s.get("shelf"))
            s.pop("loc", None)
            if "bin" not in fields:
                s["bin"] = ""
        if "bin" in fields:
            loc = d["locations"].get(place or "")
            b = fields["bin"] if isinstance(fields["bin"], str) else ""
            if b and not (loc and any(x["id"] == b for x in loc["bins"])):
                raise ValueError("no such bin in that location")
            s["bin"] = b
        if "fitted" in fields:
            s["fitted"] = fields["fitted"] if isinstance(fields["fitted"], str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", fields["fitted"]) else ""
            s["fitJob"] = ""   # decided by hand: a job it's linked to doesn't count any more
        if "fits" in fields:
            reach = {c for c in store.all_car_ids() if store.access(user, store.load_car(c))}
            keep = [c for c in s.get("fits") or [] if c not in reach]   # cars this person can't see stay as they were
            s["fits"] = keep + [c for c in dict.fromkeys(fields["fits"] or []) if isinstance(c, str) and c in reach and c != car_id]
        s["updated"] = store._iso_ms()
        ws["rev"] = int(old.get("rev") or 0) + 1
        store.write_json(os.path.join(store.car_dir(car_id), "workspace.json"), ws)
        try:
            store.log_activity(car_id, user, store.workspace_changes(old, ws))
        except Exception as e:   # never fail over the feed
            print(f"[activity] {car_id}: {e}", flush=True)
        return {"rev": ws["rev"]}


def place_tool(user, owner, tid, fields):
    """Someone other than the tool's owner moves it: a co-owner to any of their locations / any bin, another member of the
    location it's in to another bin there."""
    user, owner = store.norm_user(user), store.norm_user(owner)
    fields = fields if isinstance(fields, dict) else {}
    with store._lock:
        tb = store.get_toolbox(owner)
        t = next((x for x in tb["tools"] if x.get("id") == tid and not x.get("gone")), None)
        if not t:
            raise store.Denied("no such tool")
        d = _data()
        mine = {lid for lid, x in d["locations"].items() if user in x["members"]}
        co = user in (t.get("coowners") or [])
        here = t.get("loc") or home_of(owner, d)
        if not co and not (here in mine and set(fields) <= {"bin"}):
            raise store.Denied("you can only move it to another bin in this location")
        if "loc" in fields:
            if fields["loc"] and fields["loc"] not in mine:
                raise store.Denied("you can only put it in a location you're in")
            t["loc"] = fields["loc"] or ""
            here = t["loc"] or home_of(owner, d)
            if "bin" not in fields:
                t["bin"] = ""
        if "bin" in fields:
            loc = d["locations"].get(here)
            b = fields["bin"] if isinstance(fields["bin"], str) else ""
            if b and not (loc and any(x["id"] == b for x in loc["bins"])):
                raise ValueError("no such bin in that location")
            t["bin"] = b
        t["updated"] = store._iso_ms()
        t["updatedBy"] = user
        tb["rev"] = int(tb["rev"]) + 1
        store.write_json(store.toolbox_path(owner), tb)
        _save(d)   # home_of may have made a garage
        return dict(t, owner=owner, co=co)


# ---------------------------------------------------------------- moving from people-based sharing (runs once)
def migrate():
    """Turn the old sharing into locations, once (`migrated` in locations.json):
    - everyone gets their own garage; people they shared their whole toolbox with become members of it;
    - a group something was shared into becomes a location with the same people (owner = the group's);
    - a tool goes to: the floating co-owners' location ("floats"), the garage of the person it was kept at, its group's location,
      a location for the people it was shared with one by one, or else its owner's garage. Shares the location covers are dropped;
      any left over stay on the tool ("also shared with"), so nobody loses sight of anything;
    - spare parts on shopping lists go to the car owner's garage (or where they were kept), and a typed place becomes a bin;
    - "parts owned together" copies in toolboxes are hidden (parts come from the shopping lists now).
    Returns False when it had already run, or there was nothing to move."""
    with store._lock:
        d = _data()
        if d.get("migrated"):
            return False
        valid = _valid()
        boxes = {u: store.get_toolbox(u) for u in sorted(valid)}
        groups = store._groups()
        homes = {}
        for u in sorted(valid):
            homes[u] = home_of(u, d)
            loc = d["locations"][homes[u]]
            for x in boxes[u].get("shareAll") or []:
                if isinstance(x, str) and not x.startswith("group:") and x in valid and x not in loc["members"]:
                    loc["members"].append(x)
        used = {x[6:] for tb in boxes.values() for x in (tb.get("shareAll") or []) + [y for t in tb["tools"] for y in t.get("shares") or []]
                if isinstance(x, str) and x.startswith("group:")}
        gloc = {}
        for gid in sorted(used):
            g = groups.get(gid)
            if isinstance(g, dict) and g.get("members"):
                members = [m for m in g["members"] if m in valid]
                if members:
                    owner = g.get("owner") if g.get("owner") in members else None
                    gloc[gid] = _make(d, (g.get("name") or "Group")[:NAME_MAX], "shop", owner, members, owner or members[0])["id"]
        adhoc = {}

        def together(owner, people, name):
            key = (owner, frozenset(people))
            if key not in adhoc:
                adhoc[key] = _make(d, name[:NAME_MAX], "other", owner, sorted(people, key=lambda m: m != (owner or "")), owner or sorted(people)[0])["id"]
            return adhoc[key]

        def bin_in(lid, typed):
            loc = d["locations"][lid]
            typed = typed.strip()[:NAME_MAX]
            b = next((b for b in loc["bins"] if b["name"].lower() == typed.lower()), None)
            if not b:
                b = {"id": secrets.token_hex(4), "name": typed}
                loc["bins"].append(b)
            return b["id"]

        for u, tb in boxes.items():
            changed = False
            for t in tb["tools"]:
                if t.get("kind") == "part":
                    if not t.get("gone"):
                        t["gone"], t["updated"], changed = True, store._iso_ms(), True
                    continue
                if t.get("loc"):
                    continue
                shares = [x for x in t.get("shares") or [] if isinstance(x, str)]
                # whole-toolbox people (they're in the owner's garage now) keep seeing tools that go somewhere else
                shares += [x for x in tb.get("shareAll") or [] if isinstance(x, str) and not x.startswith("group:") and x in valid and x not in shares]
                grp = [x[6:] for x in shares if x.startswith("group:") and x[6:] in gloc]
                ppl = [x for x in t.get("shares") or [] if isinstance(x, str) and not x.startswith("group:") and x in valid]
                co = [x for x in t.get("coowners") or [] if x in valid]
                kept = t.get("keptAt") or ""
                if kept == "floats" and co:
                    lid = together(None, [u] + co, "Shared: " + ", ".join([u] + co))
                elif kept and kept != "floats" and kept in homes and kept != u:
                    lid = homes[kept]
                elif grp:
                    lid = gloc[grp[0]]
                elif ppl and not set(ppl) <= set(d["locations"][homes[u]]["members"]):
                    lid = together(u, [u] + ppl, "Shared with " + ", ".join(ppl))
                else:
                    lid = homes[u]
                members = set(d["locations"][lid]["members"])
                t["loc"] = lid
                t["shares"] = [x for x in shares if not ((x.startswith("group:") and gloc.get(x[6:]) == lid) or x in members)]
                t.pop("keptAt", None)
                t["updated"], changed = store._iso_ms(), True
            sa = tb.get("shareAll") or []
            left = [x for x in sa if isinstance(x, str) and x.startswith("group:")]
            if left != sa:
                tb["shareAll"], changed = left, True
            if changed:
                tb["rev"] = int(tb["rev"]) + 1
                store.write_json(store.toolbox_path(u), tb)
        for cid in store.all_car_ids():
            car = store.load_car(cid)
            if not car:
                continue
            ws = store.get_workspace(cid)
            changed = False
            for s in ws.get("shopping") or []:
                if not isinstance(s, dict) or s.get("place") or not isinstance(s.get("id"), str):
                    continue
                owners = [x for x in s.get("owners") or [] if x in valid]
                kept = s.get("keptAt") or ""
                buyer = s.get("buyer") if s.get("buyer") in valid else car.get("owner")
                if s.get("kind") == "tool":
                    # a bought tool: the list's "kept at" becomes the location its toolbox copy went to above
                    if s.get("status") == "need" or not (owners or kept):
                        continue
                    t = next((x for x in (boxes.get(buyer) or {}).get("tools", []) if x.get("id") == f"shop-{cid}-{s['id']}"), None)
                    if not (t and t.get("loc")):
                        continue
                    s["place"] = t["loc"]
                    s.pop("keptAt", None)
                    sync = json.dumps([[o for o in owners if o != buyer], t["loc"]], separators=(",", ":"), ensure_ascii=False)
                    t["from"] = dict(t.get("from") or {}, sync=sync)
                    boxes[buyer]["rev"] = int(boxes[buyer]["rev"]) + 1
                    store.write_json(store.toolbox_path(buyer), boxes[buyer])
                    s["updated"], changed = store._iso_ms(), True
                    continue
                if s.get("status") != "have" or s.get("fitted"):
                    continue
                if not (s.get("shelf") or s.get("loc") or owners):
                    continue
                if kept == "floats" and owners:
                    people = [buyer] + [o for o in owners if o != buyer]
                    lid = together(None, people, "Shared: " + ", ".join(people))
                elif kept and kept in homes:
                    lid = homes[kept]
                elif car.get("owner") in homes:
                    lid = homes[car["owner"]]
                else:
                    continue
                s["place"] = lid
                s["bin"] = bin_in(lid, s["loc"]) if isinstance(s.get("loc"), str) and s["loc"].strip() else ""
                s["shelf"] = True
                s.pop("loc", None)
                s.pop("keptAt", None)
                s["updated"], changed = store._iso_ms(), True
            if changed:
                ws["rev"] = int(ws.get("rev") or 0) + 1
                store.write_json(os.path.join(store.car_dir(cid), "workspace.json"), ws)
        d["migrated"] = 1
        _save(d)
        return any(tb["tools"] for tb in boxes.values()) or bool(store.all_car_ids())   # False on a fresh install (nothing to move)


def sig(user):
    """Changes when anything about `user`'s locations changes (polled with the toolbox revision)."""
    user = store.norm_user(user)
    mine = [x for x in _data()["locations"].values() if user in x["members"]]
    return json.dumps(sorted([x["id"], x["name"], x.get("owner"), x["members"], x["bins"], x.get("updated")] for x in mine), default=str)
