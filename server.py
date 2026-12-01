"""
Garage - local server.

Serves the app, the extracted LEMON manuals, full-text search, per-car workspaces
(notes / checklists / shopping lists) and RockAuto lookups for each car.

Data layout (ready for per-user logins later):
    data/manuals.json                         registry of installed manuals
    data/manual.db, data/tree.json            search index + manual trees
    data/rockauto/<carcode>.json              cached RockAuto part types per vehicle
    data/users/<user>/garage.json             that user's cars
    data/users/<user>/cars/<car>/workspace.json
    data/users/<user>/cars/<car>/inbox.json   items sent by the browser clipper

    python server.py            -> http://localhost:8765
"""
import html
import json
import os
import re
import shutil
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(ROOT, "app")
DATA = os.path.join(ROOT, "data")
USERS = os.path.join(DATA, "users")
PORT = int(os.environ.get("GARAGE_PORT") or os.environ.get("PORT") or "8765")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
RA_BASE = "https://www.rockauto.com/en/catalog/"

_reg_cache = {"mtime": 0, "dirs": {}, "reg": {}}


def registry():
    """Installed manuals (data/manuals.json), reloaded when the file changes."""
    path = os.path.join(DATA, "manuals.json")
    mt = os.path.getmtime(path)
    if mt != _reg_cache["mtime"]:
        with open(path, encoding="utf-8") as f:
            reg = json.load(f)
        _reg_cache.update(mtime=mt, reg=reg, dirs={k: os.path.join(ROOT, v["dir"]) for k, v in reg.items()})
    return _reg_cache


def manual_dirs():
    return registry()["dirs"]


_ra_lock = threading.Lock()
_ra_cache = {}  # url -> (time, data)


# ---------------------------------------------------------------- manual ----
MAIN_RE = re.compile(r'<div class="main">(.*)</div><div class="theme-colors footer">', re.S)
CRUMB_RE = re.compile(r'<a class="breadcrumb-part"[^>]*>(.*?)</a>', re.S)
TAG_RE = re.compile(r"<[^>]+>")


def db():
    c = sqlite3.connect(os.path.join(DATA, "manual.db"))
    return c


def manual_page(m, p):
    d = manual_dirs().get(m)
    if not d:
        return None
    path = os.path.join(d, "pages", f"{int(p)}.html")
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8", errors="ignore") as f:
        raw = f.read()
    mm = MAIN_RE.search(raw)
    body = mm.group(1) if mm else ""
    title = ""
    t = re.search(r"<h1>(.*?)</h1>", body, re.S)
    if t:
        title = html.unescape(TAG_RE.sub("", t.group(1))).strip()
        body = body[: t.start()] + body[t.end():]
    crumbs = [html.unescape(TAG_RE.sub("", c)).strip() for c in CRUMB_RE.findall(raw)][4:]
    # rewrite asset + page links so they work inside the app
    body = re.sub(r"""(src|href)=(['"])\.\./(images|icons)/""", lambda x: f"{x.group(1)}={x.group(2)}/m/{m}/{x.group(3)}/", body)
    body = re.sub(r"""href=(['"])\.\./pages/(\d+)\.html(#[^'"]*)?\1""", lambda x: f'href="#page:{m}:{x.group(2)}" data-page="{m}:{x.group(2)}"', body)
    body = re.sub(r"""href=(['"])\.\./404\.html\1""", 'href="#" data-dead="1"', body)
    body = re.sub(r"<button id='(expand|collapse)-all'>.*?</button>", "", body)
    tree_page = bool(re.fullmatch(r"\s*<ul>.*</ul>\s*", body, re.S))
    return {"m": m, "p": int(p), "title": title, "crumbs": crumbs, "html": body, "tree": bool(tree_page)}


def search(q, limit=60, manuals=None):
    q = q.strip()
    if not q:
        return []
    # build a safe FTS query: each word as a prefix term, AND-ed
    words = re.findall(r"[A-Za-z0-9]+", q)
    if not words:
        return []
    fts = " ".join(f'"{w}"*' for w in words)
    con = db()
    sql = ("SELECT m, p, title, crumbs, snippet(pages, 4, '<mark>', '</mark>', ' … ', 18), "
           "bm25(pages, 0, 0, 8.0, 3.0, 1.0) AS score FROM pages WHERE pages MATCH ?")
    args = [fts]
    if manuals:
        sql += " AND m IN (%s)" % ",".join("?" * len(manuals))
        args.extend(manuals)
    sql += " ORDER BY score LIMIT ?"
    args.append(limit * 3)
    try:
        rows = con.execute(sql, args).fetchall()
    except sqlite3.OperationalError:
        rows = []
    con.close()
    seen, out = set(), []
    for m, p, title, crumbs, snip, score in rows:
        key = (m, title, snip)
        if key in seen:
            continue
        seen.add(key)
        out.append({"m": m, "p": p, "title": title, "crumbs": crumbs, "snippet": snip})
        if len(out) >= limit:
            break
    return out


def table_rows(body):
    """LEMON data tables use single-cell heading rows (often unclosed <tr>), e.g.
    Replace > Front > One Side | 1.0.  Returns [{"ctx": [headings], "cells": [...]}] per data row."""
    rows, ctx, last_data = [], [], False
    for chunk in re.split(r"<tr>", body)[1:]:
        cells_raw = re.findall(r"<td>(.*?)</td>", chunk, re.S)
        if not cells_raw:
            continue
        cells = [" ".join(html.unescape(TAG_RE.sub("", c)).split()) for c in cells_raw]
        if len(cells) == 1:
            if "<b>" in cells_raw[0]:
                ctx = [cells[0]]                 # bold = top-level heading (Replace, Overhaul...)
            elif last_data:
                ctx = ctx[:1] + [cells[0]]       # sibling qualifier after data rows
            else:
                ctx.append(cells[0])             # nested qualifier
            last_data = False
        else:
            rows.append({"ctx": [c for c in ctx if c.lower() != "note"], "cells": cells})
            last_data = True
    return rows


def parts_info(query, limit=40, manuals=None):
    """OEM part numbers from manuals that have Parts Information pages."""
    words = re.findall(r"[A-Za-z0-9]+", query)
    if not words:
        return []
    fts = " ".join(f'"{w}"*' for w in words)
    con = db()
    rows = con.execute(
        "SELECT m, p, crumbs FROM pages WHERE pages MATCH ? AND title = 'Parts Information' ORDER BY bm25(pages,0,0,1,6,1) LIMIT ?",
        ("crumbs : (" + fts + ")", limit),
    ).fetchall()
    con.close()
    out = []
    for m, p, crumbs in rows:
        if manuals and m not in manuals:
            continue
        pg = manual_page(m, p)
        if not pg:
            continue
        comp = crumbs.split(" > ")[-2] if " > " in crumbs else crumbs
        for r in table_rows(pg["html"]):
            c = r["cells"]
            if len(c) >= 4 and c[2] != "OEM Part #":
                out.append({"component": comp, "part": " · ".join(r["ctx"] + [c[0]]), "mfr": c[1], "oem": c[2],
                            "price": c[3], "notes": c[4] if len(c) > 4 else "", "m": m, "p": p})
    return out


def labor(m, p):
    pg = manual_page(m, p)
    if not pg:
        return None
    body = pg["html"]
    out = []
    if "labor-times-table" in body:      # V8 manual format
        for r in table_rows(body):
            c = r["cells"]
            if len(c) >= 2 and re.match(r"^\d+(\.\d+)?$", c[1] or ""):
                out.append({"job": " · ".join(r["ctx"] + [c[0]]), "hrs": c[1], "skill": c[3] if len(c) > 3 else "",
                            "notes": c[4] if len(c) > 4 else ""})
    else:                                # Base manual format: Applies To | Note | Standard Hours | ...
        heads = [" ".join(TAG_RE.sub("", x).split()).lower() for x in re.findall(r"<th[^>]*>(.*?)</th>", body, re.S)]
        hi = heads.index("standard hours") if "standard hours" in heads else 2
        combo = ""
        for chunk in re.split(r"<tr[^>]*>", body)[1:]:
            cells = [" ".join(html.unescape(TAG_RE.sub(" ", c)).split()) for c in re.findall(r"<td[^>]*>(.*?)</td>", chunk, re.S)]
            if not cells:
                continue
            if len(cells) == 1:
                combo = cells[0].replace("Combination Procedure:", "").strip().rstrip(":")
                continue
            if len(cells) > hi and re.match(r"^\d+(\.\d+)?$", cells[hi]):
                applies = ", ".join(x for x in (cells[0], cells[1]) if x)
                job = ("+ " + combo + (" – " + applies if applies else "")) if combo else (applies or pg["title"])
                out.append({"job": job, "hrs": cells[hi], "skill": cells[hi + 2] if len(cells) > hi + 2 else "", "notes": ""})
    return {"title": pg["title"], "crumbs": pg["crumbs"], "rows": out}


# -------------------------------------------------------------- RockAuto ----
def http_get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="ignore")


def ra_code(car_url):
    m = re.search(r",(\d+)$", car_url or "")
    return m.group(1) if m else None


def ra_types(car_url):
    """All part types RockAuto lists for one vehicle (cached to data/rockauto/<carcode>.json)."""
    code = ra_code(car_url)
    if not code or not car_url.startswith(RA_BASE):
        raise ValueError("this car has no RockAuto catalog link yet (set it in Car settings)")
    cache = os.path.join(DATA, "rockauto", code + ".json")
    with _ra_lock:
        if os.path.exists(cache) and time.time() - os.path.getmtime(cache) < 30 * 86400:
            with open(cache, encoding="utf-8") as f:
                return json.load(f)
        path = car_url[len("https://www.rockauto.com"):]
        top = http_get(car_url)
        cats = sorted(set(re.findall(r'href="' + re.escape(path) + r',([^",]+)"', top)))
        types = []
        for c in cats:
            time.sleep(0.6)  # be polite
            try:
                page = http_get(car_url + "," + html.unescape(c).replace("&", "%26"))
            except Exception:
                continue
            for seg, pid in re.findall(r'href="' + re.escape(path) + "," + re.escape(c) + r',([^",]+),(\d+)"', page):
                url = f"{car_url},{html.unescape(c)},{html.unescape(seg)},{pid}".replace("&", "%26")
                if any(t["url"] == url for t in types):
                    continue
                types.append({"cat": html.unescape(c).replace("+", " "), "name": html.unescape(seg).replace("+", " "), "url": url})
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(types, f)
        return types


def ra_find_vehicle(year, make, model):
    """Engine options RockAuto lists for a year/make/model, for linking a new car."""
    slug = lambda v: re.sub(r"\s+", "+", v.strip().lower())
    url = f"{RA_BASE}{slug(make)},{int(year)},{slug(model)}"
    page = http_get(url)
    path = url[len("https://www.rockauto.com"):]
    out = []
    for seg, code in re.findall(r'href="' + re.escape(path) + r',([^",]+),(\d+)"', page):
        full = f"{url},{html.unescape(seg)},{code}"
        if not any(o["url"] == full for o in out):
            out.append({"label": html.unescape(seg).replace("+", " ").upper(), "code": code, "url": full})
    return {"url": url, "options": out}


def ra_parse_listing(page):
    out = []
    blocks = re.split(r'<tbody id="listingcontainer\[(\d+)\]"', page)
    for i in range(1, len(blocks) - 1, 2):
        n, seg = blocks[i], blocks[i + 1]

        def grab(pat):
            m = re.search(pat, seg, re.S)
            return html.unescape(TAG_RE.sub("", m.group(1))).strip() if m else ""

        mfr = grab(r'class="listing-final-manufacturer[^"]*">(.*?)</span>')
        pn = grab(r'class="listing-final-partnumber[^"]*"[^>]*>(.*?)</span>')
        if not mfr or not pn:
            continue
        desc = grab(r'class="span-link-underline-remover">(.*?)</span>')
        price = grab(r'id="dprice\[' + n + r'\]\[v\]">(.*?)</span>')
        img = re.search(r'src="(/info/[^"]+)"', seg)
        info = re.search(r'href="(https://www\.rockauto\.com/en/moreinfo\.php\?[^"]+)"', seg)
        notes = grab(r'class="listing-footnote-text">(.*?)</span></span>')
        out.append({"mfr": mfr, "pn": pn, "desc": desc, "price": price,
                    "img": ("https://www.rockauto.com" + img.group(1)) if img else "",
                    "info": html.unescape(info.group(1)) if info else "",
                    "notes": " ".join(notes.split())[:200]})
    return out


def ra_cached(url, fn, ttl=6 * 3600):
    hit = _ra_cache.get(url)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    data = fn(url)
    _ra_cache[url] = (time.time(), data)
    return data


def match_types(types, q, limit=12):
    """Rank a store's part types against a query like 'brake pads'."""
    words = [w for w in re.findall(r"[a-z0-9]+", q.lower()) if len(w) > 1]
    if not words:
        return []
    scored = []
    for t in types:
        name = t["name"].lower()
        hits = sum(1 for w in words if w in name or (w.endswith("s") and w[:-1] in name))
        if hits:
            score = hits * 10 - len(name) / 20 + (5 if name.rstrip("s") == " ".join(words).rstrip("s") else 0) + (4 if hits == len(words) else 0)
            scored.append((score, t))
    scored.sort(key=lambda x: -x[0])
    return [t for _, t in scored[:limit]]


def ra_match_types(car_url, q, limit=12):
    return match_types(ra_types(car_url), q, limit)


# ------------------------------------------------------------- PartsGeek ----
PG = "https://www.partsgeek.com"
_pg_lock = threading.Lock()


def pg_slug(v):
    return re.sub(r"[^a-z0-9]+", "_", str(v).strip().lower()).strip("_")


def pg_base(car):
    """Vehicle catalog prefix, e.g. https://www.partsgeek.com/catalog/1994/cadillac/fleetwood"""
    if car.get("partsgeek"):
        return car["partsgeek"].rstrip("/")
    if not (car.get("year") and car.get("make") and car.get("model")):
        raise ValueError("this car needs a year, make and model for PartsGeek")
    return f"{PG}/catalog/{int(car['year'])}/{pg_slug(car['make'])}/{pg_slug(car['model'])}"


def pg_types(car):
    """Every part type PartsGeek lists for the vehicle (cached 30 days in data/partsgeek/)."""
    base = pg_base(car)
    year, make, model = base.split("/catalog/")[1].split("/")[:3]
    cache = os.path.join(DATA, "partsgeek", f"{year}_{make}_{model}.json")
    with _pg_lock:
        if os.path.exists(cache) and time.time() - os.path.getmtime(cache) < 30 * 86400:
            with open(cache, encoding="utf-8") as f:
                return json.load(f)
        page = http_get(f"{PG}/ymm/{year}/{make}/{model}.html")
        types, seen = [], set()
        for path, cat, typ, rp in re.findall(r'href="' + re.escape(base) + r'(/([a-z0-9_]+)/([a-z0-9_]+)\.html(?:\?rp=([a-z0-9_]+))?)"', page):
            url = base + path
            if url in seen:
                continue
            seen.add(url)
            types.append({"cat": cat.replace("_", " "), "name": (rp or typ).replace("_", " "), "url": url})
        if not types:
            raise ValueError("PartsGeek has no catalog for this year/make/model")
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(types, f)
        return types


def pg_parse_listing(page, url):
    out = []
    chunks = page.split('class="product-info-container"')
    for i in range(1, len(chunks)):
        seg, before = chunks[i], chunks[i - 1][-4000:]

        def grab(pat, s=seg):
            m = re.search(pat, s, re.S)
            return " ".join(html.unescape(TAG_RE.sub(" ", m.group(1))).split()) if m else ""

        brand = grab(r'class="product-title-red">(.*?)</span>')
        title = grab(r'class="product-title">(.*?)</div>')
        name = title[len(brand):].strip() if title.startswith(brand) else title
        imgs = re.findall(r'src="(https://www\.partsgeek\.com/assets/products/[^"]+)"', before)
        pm = re.search(r'class="product-price[^"]*">\s*<span>\$</span>\s*([0-9][0-9,]*\.\d\d)', seg)
        price = "$" + pm.group(1).replace(",", "") if pm else ""
        lst = grab(r'class="product-strike">(.*?)</span>')
        out.append({
            "src": "PartsGeek", "mfr": brand, "pn": grab(r'Part Number:</span>(.*?)</div>'),
            "desc": name, "notes": "; ".join(x for x in (grab(r'Notes:</span>(.*?)</div>'), grab(r'Product Remark:</span>(.*?)</div>'),
                                                      grab(r'Position:</span>(.*?)</div>')) if x)[:200],
            "price": price, "list": lst, "img": imgs[-1] if imgs else "", "url": url, "info": url,
        })
    return [o for o in out if o["mfr"] or o["desc"]]


def pg_match_types(car, q, limit=12):
    return match_types(pg_types(car), q, limit)


def compare(car, q):
    """Best-matching part type at each store + its listings, for side-by-side price comparison."""
    res = {}
    stores = []
    if car.get("rockauto"):
        stores.append(("rockauto", lambda: ra_match_types(car["rockauto"], q, 8), lambda u: ra_cached(u, lambda x: ra_parse_listing(http_get(x)))))
    stores.append(("partsgeek", lambda: pg_match_types(car, q, 8), lambda u: ra_cached(u, lambda x: pg_parse_listing(http_get(x), x))))

    def run(key, find, listing):
        try:
            types = find()
            items = listing(types[0]["url"]) if types else []
            if key == "rockauto":
                for it in items:
                    it.update(src="RockAuto", url=types[0]["url"])
            res[key] = {"types": types, "chosen": types[0] if types else None, "items": items}
        except Exception as e:
            res[key] = {"error": str(e), "types": [], "items": []}

    threads = [threading.Thread(target=run, args=s) for s in stores]
    [t.start() for t in threads]
    [t.join(60) for t in threads]
    return res


# --------------------------------------------------------------- garages ----
_ws_lock = threading.Lock()
SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,40}$")

DEFAULT_CAR = {
    "id": "fleetwood94", "name": "1994 Cadillac Fleetwood", "nickname": "",
    "year": 1994, "make": "Cadillac", "model": "Fleetwood", "trim": "Base",
    "engine": "5.7L LT1", "trans": "4L60-E", "vin": "", "mileage": "",
    "manuals": ["v8", "base"],
    "rockauto": "https://www.rockauto.com/en/catalog/cadillac,1994,fleetwood,5.7l+v8,1027381",
    "template": "fleetwood94",
    "paint": {"body": "#6d1a2a", "roof": "#2b1418", "interior": "#8a6e57", "finish": "metallic", "overrides": {}},
}


def current_user(handler):
    # Single local user for now. A login would set this from a session cookie;
    # every path below is already scoped by user.
    return "local"


def user_dir(user):
    return os.path.join(USERS, user)


def car_dir(user, car_id):
    if not SAFE_ID.match(car_id or ""):
        raise ValueError("bad car id")
    return os.path.join(user_dir(user), "cars", car_id)


def read_json(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def write_json(path, obj):
    with _ws_lock:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, indent=1)
        if os.path.exists(path):
            shutil.copyfile(path, path + ".bak")
        os.replace(tmp, path)


def garage_load(user):
    g = read_json(os.path.join(user_dir(user), "garage.json"), None)
    if g is None:
        g = {"cars": [json.loads(json.dumps(DEFAULT_CAR))], "active": DEFAULT_CAR["id"]}
        write_json(os.path.join(user_dir(user), "garage.json"), g)
    return g


def garage_save(user, g):
    for c in g.get("cars", []):
        if not SAFE_ID.match(c.get("id", "")):
            raise ValueError("bad car id " + str(c.get("id")))
    write_json(os.path.join(user_dir(user), "garage.json"), g)


def new_car_id(g, car):
    base = re.sub(r"[^a-z0-9]+", "", f"{car.get('make', '')}{car.get('model', '')}".lower())[:20] or "car"
    base += str(car.get("year", ""))[-2:]
    cid, n = base, 2
    ids = {c["id"] for c in g["cars"]}
    while cid in ids:
        cid, n = f"{base}-{n}", n + 1
    return cid


def migrate():
    """One-time moves from the single-car layout."""
    old_ws = os.path.join(DATA, "workspace.json")
    if os.path.exists(old_ws):
        target = os.path.join(car_dir("local", DEFAULT_CAR["id"]), "workspace.json")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if not os.path.exists(target):
            shutil.move(old_ws, target)
            print("moved data/workspace.json ->", os.path.relpath(target, ROOT))
        elif os.path.getmtime(old_ws) > os.path.getmtime(target):
            # an old copy of the server kept saving after the first move: keep the newer file
            shutil.copyfile(target, target + ".pre-migrate")
            shutil.move(old_ws, target)
            print("newer data/workspace.json moved in; previous copy kept as workspace.json.pre-migrate")
        else:
            os.replace(old_ws, os.path.join(os.path.dirname(target), "workspace.old-layout.json"))
        for ext in (".bak", ".tmp"):
            if os.path.exists(old_ws + ext):
                os.remove(old_ws + ext)
    old_ra = os.path.join(DATA, "rockauto_types.json")
    if os.path.exists(old_ra):
        os.makedirs(os.path.join(DATA, "rockauto"), exist_ok=True)
        shutil.move(old_ra, os.path.join(DATA, "rockauto", "1027381.json"))
    garage_load("local")


def find_car(user, car_id):
    return next((c for c in garage_load(user)["cars"] if c["id"] == car_id), None)


# ---------------------------------------------------------------- server ----
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        # app code should always be fresh; manual images can be cached
        if not self.path.startswith("/m/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_json(self, obj, code=200):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def translate_path(self, path):
        path = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        if path.startswith("/m/"):
            parts = path.split("/", 3)
            base = manual_dirs().get(parts[2]) if len(parts) > 2 else None
            if base and len(parts) > 3:
                full = os.path.normpath(os.path.join(base, parts[3]))
                if full.startswith(os.path.normpath(base)):
                    return full
            return os.path.join(APP, "__missing__")
        if path == "/data/tree.json":
            return os.path.join(DATA, "tree.json")
        rel = path.lstrip("/") or "index.html"
        full = os.path.normpath(os.path.join(APP, rel))
        return full if full.startswith(os.path.normpath(APP)) else os.path.join(APP, "__missing__")

    def body_json(self):
        n = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        user = current_user(self)
        ms = [x for x in q.get("ms", "").split(",") if x] or None
        try:
            if u.path == "/api/me":
                return self.send_json({"user": user, "login": False})
            if u.path == "/api/manuals":
                return self.send_json({k: {"label": v["label"], "short": v.get("short", k)} for k, v in registry()["reg"].items()})
            if u.path == "/api/garage":
                return self.send_json(garage_load(user))
            m = re.fullmatch(r"/api/cars/([^/]+)/(workspace|inbox)", u.path)
            if m:
                path = os.path.join(car_dir(user, m.group(1)), m.group(2) + ".json")
                empty = {"notes": [], "checklists": [], "shopping": [], "version": 1} if m.group(2) == "workspace" else []
                return self.send_json(read_json(path, empty))
            if u.path == "/api/search":
                return self.send_json(search(q.get("q", ""), int(q.get("limit", 60)), ms))
            if u.path == "/api/page":
                pg = manual_page(q.get("m"), q.get("p", 0))
                return self.send_json(pg or {"error": "not found"}, 200 if pg else 404)
            if u.path == "/api/labor":
                return self.send_json(labor(q.get("m"), q.get("p", 0)) or {"rows": []})
            if u.path == "/api/partsinfo":
                return self.send_json(parts_info(q.get("q", ""), manuals=ms))
            if u.path.startswith("/api/partsgeek/") or u.path == "/api/compare":
                car = find_car(user, q.get("car", ""))
                if not car:
                    return self.send_json({"error": "no such car"}, 404)
                if u.path == "/api/compare":
                    return self.send_json(compare(car, q.get("q", "")))
                if u.path == "/api/partsgeek/types":
                    return self.send_json(pg_match_types(car, q.get("q", "")))
                if u.path == "/api/partsgeek/list":
                    url = q.get("url", "")
                    if not url.startswith(pg_base(car) + "/"):
                        return self.send_json({"error": "only this car's PartsGeek catalog is allowed"}, 400)
                    return self.send_json({"url": url, "items": ra_cached(url, lambda x: pg_parse_listing(http_get(x), x))})
            if u.path.startswith("/api/rockauto/"):
                car = find_car(user, q.get("car", "")) if q.get("car") else None
                car_url = (car or {}).get("rockauto", "")
                if u.path == "/api/rockauto/types":
                    return self.send_json(ra_match_types(car_url, q.get("q", "")))
                if u.path == "/api/rockauto/list":
                    url = q.get("url", "")
                    if not car_url or not url.startswith(car_url + ","):
                        return self.send_json({"error": "only this car's RockAuto catalog is allowed"}, 400)
                    items = ra_cached(url, lambda x: ra_parse_listing(http_get(x)))
                    return self.send_json({"url": url, "items": items})
                if u.path == "/api/rockauto/partnum":
                    pn = re.sub(r"[^A-Za-z0-9\-]", "", q.get("q", ""))
                    url = "https://www.rockauto.com/en/partsearch/?partnum=" + pn
                    items = ra_cached(url, lambda x: ra_parse_listing(http_get(x))) if pn else []
                    return self.send_json({"url": url, "items": items})
                if u.path == "/api/rockauto/vehicle":
                    return self.send_json(ra_find_vehicle(q.get("year", "0"), q.get("make", ""), q.get("model", "")))
        except ValueError as e:
            return self.send_json({"error": str(e)}, 400)
        except Exception as e:  # network errors etc.
            return self.send_json({"error": str(e)}, 502)
        return super().do_GET()

    def do_PUT(self):
        u = urllib.parse.urlsplit(self.path)
        user = current_user(self)
        try:
            if u.path == "/api/garage":
                garage_save(user, self.body_json())
                return self.send_json({"ok": True})
            m = re.fullmatch(r"/api/cars/([^/]+)/workspace", u.path)
            if m:
                write_json(os.path.join(car_dir(user, m.group(1)), "workspace.json"), self.body_json())
                return self.send_json({"ok": True, "saved": time.time()})
        except Exception as e:
            return self.send_json({"error": str(e)}, 400)
        return self.send_json({"error": "no"}, 404)

    def do_POST(self):
        u = urllib.parse.urlsplit(self.path)
        user = current_user(self)
        try:
            if u.path == "/api/cars":
                car = self.body_json()
                g = garage_load(user)
                base = json.loads(json.dumps(DEFAULT_CAR))
                base.update({"manuals": [], "rockauto": "", "vin": "", "mileage": "", "nickname": ""})
                base.update({k: v for k, v in car.items() if k != "id"})
                base["id"] = new_car_id(g, base)
                g["cars"].append(base)
                g["active"] = base["id"]
                garage_save(user, g)
                return self.send_json(base)
            m = re.fullmatch(r"/api/cars/([^/]+)/inbox", u.path)
            if m:   # browser clipper: append; the app merges it into the shopping list
                if not find_car(user, m.group(1)):
                    return self.send_json({"error": "no such car"}, 404)
                item = self.body_json()
                item = {k: str(item.get(k, ""))[:2000] for k in ("name", "url", "price", "img", "source", "kind", "part", "notes", "pn")}
                item["id"] = uuid.uuid4().hex[:12]
                path = os.path.join(car_dir(user, m.group(1)), "inbox.json")
                inbox = read_json(path, [])
                inbox.append(item)
                write_json(path, inbox)
                return self.send_json({"ok": True})
        except Exception as e:
            return self.send_json({"error": str(e)}, 400)
        return self.send_json({"error": "no"}, 404)

    def do_DELETE(self):
        u = urllib.parse.urlsplit(self.path)
        user = current_user(self)
        try:
            m = re.fullmatch(r"/api/cars/([^/]+)/inbox", u.path)
            if m:   # the app took these items
                ids = set(dict(urllib.parse.parse_qsl(u.query)).get("ids", "").split(","))
                path = os.path.join(car_dir(user, m.group(1)), "inbox.json")
                write_json(path, [i for i in read_json(path, []) if i.get("id") not in ids])
                return self.send_json({"ok": True})
            m = re.fullmatch(r"/api/cars/([^/]+)", u.path)
            if m:   # removes the car from the garage; its folder is moved aside, not deleted
                g = garage_load(user)
                if len(g["cars"]) <= 1:
                    return self.send_json({"error": "a garage needs at least one car"}, 400)
                g["cars"] = [c for c in g["cars"] if c["id"] != m.group(1)]
                if g.get("active") == m.group(1):
                    g["active"] = g["cars"][0]["id"]
                garage_save(user, g)
                d = car_dir(user, m.group(1))
                if os.path.isdir(d):
                    trash = os.path.join(user_dir(user), "removed-cars", f"{m.group(1)}-{int(time.time())}")
                    os.makedirs(os.path.dirname(trash), exist_ok=True)
                    shutil.move(d, trash)
                return self.send_json(g)
        except Exception as e:
            return self.send_json({"error": str(e)}, 400)
        return self.send_json({"error": "no"}, 404)


def main():
    if not os.path.exists(os.path.join(DATA, "manual.db")):
        print("Index not found - building it first (takes ~30s)...")
        import subprocess, sys
        subprocess.check_call([sys.executable, os.path.join(ROOT, "tools", "build_index.py")])
    migrate()
    ThreadingHTTPServer.allow_reuse_address = False  # on Windows, True lets two servers share a port silently
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print(f"Port {PORT} is already in use - the Garage is probably already running in another window.")
        print(f"Close that window first, or open http://localhost:{PORT}")
        return
    print(f"Garage running at http://localhost:{PORT}  (Ctrl+C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
