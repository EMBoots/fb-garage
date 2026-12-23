"""
Garage server: serves the app and the LEMON manuals, full-text search, accounts and
cars (see store.py), and RockAuto / PartsGeek lookups.

Settings (environment variables, all optional):
    GARAGE_PORT            port (default 8765)
    GARAGE_HOST            bind address (default 127.0.0.1; the Docker image uses 0.0.0.0)
    GARAGE_DATA            data folder: accounts, cars, search index (default ./data)
    GARAGE_MANUALS         folder with the extracted LEMON manuals (default ./manuals)
    GARAGE_ADMIN_USER      with GARAGE_ADMIN_PASSWORD: create this admin on first start
    GARAGE_ADMIN_PASSWORD
    GARAGE_SECURE_COOKIE   1 = always mark the login cookie Secure (automatic behind an https proxy)

    python server.py            -> http://localhost:8765
"""
import base64
import glob
import hashlib
import html
import http.client
import http.cookies
import ipaddress
import json
import os
import re
import secrets
import shutil
import signal
import socket
import sqlite3
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import store
import fun
import backup
import calfeed
import carshare
import libs
import locations
import notify
import overview
import track
import wrapped

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import add_manual  # noqa: E402
APP = os.path.join(ROOT, "app")
DATA = os.path.abspath(os.environ.get("GARAGE_DATA") or os.path.join(ROOT, "data"))
MANUALS = os.path.abspath(os.environ.get("GARAGE_MANUALS") or os.path.join(ROOT, "manuals"))
SEED = os.path.join(ROOT, "seed") if os.path.isdir(os.path.join(ROOT, "seed")) else os.path.join(ROOT, "data")
HOST = os.environ.get("GARAGE_HOST") or "127.0.0.1"
PORT = int(os.environ.get("GARAGE_PORT") or os.environ.get("PORT") or "8765")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
RA_BASE = "https://www.rockauto.com/en/catalog/"
store.init(DATA)
add_manual.configure(DATA, MANUALS)

_reg_cache = {"mtime": 0, "dirs": {}, "reg": {}}


def manual_dir(d):
    """Registry paths are relative to the manuals folder (older entries start with 'manuals/')."""
    if os.path.isabs(d):
        return d
    d = d.replace("\\", "/")
    if d.startswith("manuals/"):
        d = d[len("manuals/"):]
    return os.path.join(MANUALS, d)


def registry():
    """Installed manuals (data/manuals.json), reloaded when the file changes."""
    path = os.path.join(DATA, "manuals.json")
    if not os.path.exists(path):
        return {"mtime": 0, "dirs": {}, "reg": {}}
    mt = os.path.getmtime(path)
    if mt != _reg_cache["mtime"]:
        with open(path, encoding="utf-8") as f:
            reg = json.load(f)
        _reg_cache.update(mtime=mt, reg=reg, dirs={k: manual_dir(v["dir"]) for k, v in reg.items()})
    return _reg_cache


def manual_dirs():
    return registry()["dirs"]


_ra_lock = threading.Lock()
_ra_cache = {}  # url -> (time, data)


# ---------------------------------------------------------------- manual ----
MAIN_RE = re.compile(r'<div class="main">(.*)</div><div class="theme-colors footer">', re.S)
CRUMB_RE = re.compile(r'<a class="breadcrumb-part"[^>]*>(.*?)</a>', re.S)
CRUMB_HREF_RE = re.compile(r'<a class="breadcrumb-part"([^>]*)>', re.S)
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
    # the page each breadcrumb links to (a section's tree page), for when the app's tree can't place it
    crumb_pages = [int(x.group(1)) if x else None for x in
                   (re.search(r"pages/(\d+)\.html", a) for a in CRUMB_HREF_RE.findall(raw))][4:]
    # rewrite asset + page links so they work inside the app
    body = re.sub(r"""(src|href)=(['"])\.\./(images|icons)/""", lambda x: f"{x.group(1)}={x.group(2)}/m/{m}/{x.group(3)}/", body)
    body = re.sub(r"""href=(['"])\.\./pages/(\d+)\.html(#[^'"]*)?\1""", lambda x: f'href="#page:{m}:{x.group(2)}" data-page="{m}:{x.group(2)}"', body)
    body = re.sub(r"""href=(['"])\.\./404\.html\1""", 'href="#" data-dead="1"', body)
    body = re.sub(r"<button id='(expand|collapse)-all'>.*?</button>", "", body)
    tree_page = bool(re.fullmatch(r"\s*<ul>.*</ul>\s*", body, re.S))
    return {"m": m, "p": int(p), "title": title, "crumbs": crumbs, "crumbPages": crumb_pages, "html": body, "tree": bool(tree_page)}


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
FETCH_HOSTS = ("www.rockauto.com", "www.partsgeek.com", "vpic.nhtsa.dot.gov", "api.nhtsa.gov")   # the only sites http_get reads


def _store_url(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or u.hostname not in FETCH_HOSTS or u.port not in (None, 443) or u.username or u.password:
        raise ValueError("only RockAuto, PartsGeek and NHTSA (VIN decoder, recalls) are read here")
    return url


class _StoreRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _store_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_store_opener = urllib.request.build_opener(_StoreRedirect)


def http_get(url, timeout=20):
    """A page of RockAuto, PartsGeek or NHTSA (nothing else: a car's catalog links are typed by its users, so they must not be
    able to point the server at the NAS or the home network)."""
    req = urllib.request.Request(_store_url(url), headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
    with _store_opener.open(req, timeout=timeout) as r:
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


# ---------------------------------------------------------------- VIN lookup (NHTSA vPIC, a free US government service)
VPIC = "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/{}?format=json"
UPPER_MAKES = {"BMW", "GMC", "MINI", "RAM", "AMC", "MG"}


def _title(v):
    v = (v or "").strip()
    if not v or not v.isupper():
        return v
    return " ".join(w if w in UPPER_MAKES or any(c.isdigit() for c in w) else w.capitalize() for w in re.split(r"(\s+|-)", v) if w)


def vin_decode(vin):
    """VIN -> { year, make, model, trim, engine, trans, bodyClass, driveType, shape: { body, drive, engine, config } } for Add car."""
    d = (json.loads(http_get(VPIC.format(vin), timeout=15)).get("Results") or [{}])[0]
    g = lambda k: str(d.get(k) or "").strip()
    if not g("Make") or not g("ModelYear"):
        raise ValueError(g("ErrorText").split(";")[0] or "NHTSA doesn't know this VIN")
    body, doors = g("BodyClass").lower(), int(float(g("Doors") or 0) or 0)
    cab = g("BodyCabType").lower()
    if "pickup" in body:
        style = "pickup4" if doors >= 4 or "crew" in cab or "extra" in cab or "quad" in cab or "double" in cab else "pickup2"
    elif "convertible" in body or "cabriolet" in body or "roadster" in body:
        style = "conv"
    elif "coupe" in body:
        style = "coupe"
    elif "wagon" in body:
        style = "wagon"
    elif "hatchback" in body or "liftback" in body:
        style = "hatch3" if 0 < doors <= 3 else "hatch5"
    elif "van" in body:
        style = "van"
    elif "sport utility" in body or "crossover" in body or "multi-purpose" in body or "(mpv)" in body:
        style = "suv"
    elif "sedan" in body or "saloon" in body:
        style = "sedan"
    else:
        style = ""
    dt = g("DriveType").lower()
    drive = ("4x4" if style in ("pickup2", "pickup4", "suv") else "awd") if ("4wd" in dt or "4x4" in dt or "4-wheel" in dt) else \
        "awd" if "awd" in dt or "all-wheel" in dt else "fwd" if "fwd" in dt or "front" in dt else "rwd" if ("rwd" in dt or "rear" in dt or "4x2" in dt) else ""
    cfg = g("EngineConfiguration").lower()
    config = "v" if cfg.startswith("v") or cfg.startswith("w") else "boxer" if "opposed" in cfg or "boxer" in cfg else "inline" if "line" in cfg else ""
    cyl = g("EngineCylinders")
    disp = g("DisplacementL")
    letter = {"v": "V", "boxer": "H", "inline": "I"}.get(config, "")
    engine = " ".join(x for x in [
        f"{float(disp):.1f}L" if re.fullmatch(r"[\d.]+", disp) else "",
        f"{letter}{cyl}" if letter and cyl.isdigit() else (f"{cyl} cyl" if cyl.isdigit() else ""),
        "turbo" if g("Turbo").lower() == "yes" else "supercharged" if "super" in g("OtherEngineInfo").lower() else "",
        "diesel" if "diesel" in g("FuelTypePrimary").lower() else "",
        "hybrid" if g("ElectrificationLevel") and "hev" in g("ElectrificationLevel").lower() else "",
    ] if x)
    speeds, tstyle = g("TransmissionSpeeds"), g("TransmissionStyle")
    trans = " ".join(x for x in [f"{speeds}-speed" if speeds.isdigit() else "", tstyle.split("(")[0].strip().lower()] if x)
    return {
        "vin": vin, "year": int(g("ModelYear")), "make": _title(g("Make")), "model": g("Model"), "trim": g("Trim") or g("Series"),
        "engine": engine, "trans": trans, "bodyClass": g("BodyClass"), "driveType": g("DriveType"),
        "shape": {k: v for k, v in {"body": style, "drive": drive, "engine": engine, "config": config}.items() if v},
    }


# ---------------------------------------------------------------- Safety recalls (NHTSA, by year / make / model; owner request 37)
RECALLS = "https://api.nhtsa.gov/recalls/recallsByVehicle?make={}&model={}&modelYear={}"


def _recall_date(s):
    """NHTSA dates come as DD/MM/YYYY (sometimes ISO) -> YYYY-MM-DD, or '' when unreadable."""
    s = str(s or "").strip()
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
    return m.group(1) if m else ""


def parse_recalls(doc):
    """NHTSA recallsByVehicle JSON -> [{ id, date, component, summary, consequence, remedy, notes, parkIt, parkOutside }], newest first."""
    out, seen = [], set()
    for r in (doc or {}).get("results") or (doc or {}).get("Results") or []:
        if not isinstance(r, dict):
            continue
        cid = str(r.get("NHTSACampaignNumber") or "").strip()
        if not cid or cid in seen:
            continue
        seen.add(cid)
        g = lambda k: " ".join(str(r.get(k) or "").split())
        out.append({"id": cid, "date": _recall_date(r.get("ReportReceivedDate")), "component": g("Component"), "summary": g("Summary"),
                    "consequence": g("Consequence") or g("Conequence"), "remedy": g("Remedy"), "notes": g("Notes"),
                    "maker": g("Manufacturer"), "parkIt": bool(r.get("parkIt")), "parkOutside": bool(r.get("parkOutSide"))})
    out.sort(key=lambda x: x["date"], reverse=True)
    return out


def recalls(year, make, model):
    """Recalls NHTSA lists for a year / make / model (cached for a day). A model like "F-150 XLT" that finds nothing is tried
    again with its first word."""
    try:
        year = int(year)
    except (TypeError, ValueError):
        raise ValueError("set the car's year, make and model first (Car settings)")
    make, model = str(make or "").strip(), str(model or "").strip()
    if not make or not model or not 1900 < year < 2100:
        raise ValueError("set the car's year, make and model first (Car settings)")
    tries = [model] + ([model.split()[0]] if " " in model else [])
    for m in tries:
        url = RECALLS.format(urllib.parse.quote(make), urllib.parse.quote(m), year)
        found = ra_cached(url, lambda x: parse_recalls(json.loads(http_get(x, timeout=20))), ttl=86400)
        if found:
            return {"recalls": found, "query": {"year": year, "make": make, "model": m}}
    return {"recalls": [], "query": {"year": year, "make": make, "model": model}}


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
    if str(car.get("partsgeek") or "").startswith(PG + "/catalog/"):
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


# --------------------------------------------------------- link lookup ----
# Paste a product link into the shopping list and the server reads the page once for the name, brand, part number,
# price and picture. RockAuto pages are parsed directly; RockAuto / PartsGeek catalog pages come back as a list of
# listings to pick from; other stores are read from their product metadata (JSON-LD / OpenGraph) when they allow it.
# Amazon, Harbor Freight and Summit block automated access, so they are not fetched (the clipper handles them).
NO_FETCH = ("amazon.", "amzn.", "a.co", "harborfreight.com", "summitracing.com")
LINK_MAX = 3 * 1024 * 1024


NAT64 = ipaddress.ip_network("64:ff9b::/96")


def is_public(addr):
    """A public internet address (not the NAS, the home network or the Docker one), also when an IPv6 one wraps an IPv4 one."""
    ip = ipaddress.ip_address(addr.split("%")[0])
    if ip.version == 6:
        inner = ip.ipv4_mapped or ip.sixtofour or (ip.teredo or (None, None))[1]
        if ip in NAT64:
            inner = ipaddress.ip_address(int(ip) & 0xFFFFFFFF)
        if inner is not None and not inner.is_global:
            return False
    return ip.is_global and not ip.is_multicast


def check_link(url):
    """Only public http(s) sites: the server must not be usable to reach the NAS or the home network."""
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("that isn't a web link")
    if u.port not in (None, 80, 443):
        raise ValueError("links on unusual ports aren't read")
    try:
        infos = socket.getaddrinfo(u.hostname, u.port or (443 if u.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise ValueError("couldn't find that site")
    for info in infos:
        if not is_public(info[4][0]):
            raise ValueError("links to private addresses aren't read")
    return u


class _CheckedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_link(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _public_peer(conn):
    """check_link looked the name up once; the connection looks it up again, and a hostile DNS server can answer with a home
    address the second time. So check the address the socket really connected to, before any request is sent."""
    if not is_public(conn.sock.getpeername()[0]):
        conn.close()
        raise urllib.error.URLError("links to private addresses aren't read")


class _PublicHTTP(http.client.HTTPConnection):
    def connect(self):
        super().connect()
        _public_peer(self)


class _PublicHTTPS(http.client.HTTPSConnection):
    def connect(self):
        super().connect()
        _public_peer(self)


class _PublicHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_PublicHTTP, req)


class _PublicHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_PublicHTTPS, req, context=self._context)


_link_opener = urllib.request.build_opener(_CheckedRedirect, _PublicHTTPHandler, _PublicHTTPSHandler)


def fetch_page(url):
    check_link(url)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9",
                                               "Accept": "text/html,application/xhtml+xml"})
    with _link_opener.open(req, timeout=15) as r:
        if "html" not in (r.headers.get("Content-Type") or "html"):
            raise ValueError("that link isn't a web page")
        data = r.read(LINK_MAX)
        return r.geturl(), data.decode(r.headers.get_content_charset() or "utf-8", errors="ignore")


def guess_kind(*text):
    t = " ".join(text).lower()
    if re.search(r"\btools?\b|wrench|socket set|plier|puller|compressor tool|jack stand|multimeter", t):
        return "tool"
    if re.search(r"\b(oil|fluid|coolant|antifreeze|grease|sealant|cleaner|lubricant|adhesive|threadlocker|chemicals?)\b", t):
        return "supply"
    return "part"


def ra_type_by_id(pt, car_url=""):
    """RockAuto part-type ids (e.g. 15174 = Strut & Coil Spring Assembly) are the same for every car; find the name
    in any cached catalog, reading this car's catalog if none has it yet."""
    if not pt:
        return None
    own = os.path.join(DATA, "rockauto", (ra_code(car_url) or "-") + ".json")
    files = sorted(glob.glob(os.path.join(DATA, "rockauto", "*.json")), key=lambda f: f != own)
    for f in files:
        try:
            with open(f, encoding="utf-8") as fh:
                for t in json.load(fh):
                    if t["url"].endswith("," + pt):
                        return {"cat": t["cat"].title(), "name": t["name"].title()}
        except (OSError, ValueError, KeyError):
            continue
    if car_url and not os.path.exists(own):
        for t in ra_types(car_url):
            if t["url"].endswith("," + pt):
                return {"cat": t["cat"].title(), "name": t["name"].title()}
    return None


def ra_moreinfo(page):
    def grab(pat):
        m = re.search(pat, page, re.S)
        return " ".join(html.unescape(TAG_RE.sub(" ", m.group(1))).split()) if m else ""
    mfr = grab(r'class="listing-final-manufacturer[^"]*">(.*?)</span>')
    pn = grab(r'class="listing-final-partnumber[^"]*"[^>]*>(.*?)</span>')
    if not pn:
        title = grab(r"<title>More Information for (.*?)</title>")
        mfr, _, pn = title.partition(" ") if title else ("", "", "")
    img = re.search(r'src="(/info/[^"]+)"', page)
    tbl = re.search(r'<table class="moreinfotable".*?</table>', page, re.S)
    specs = re.findall(r"<tr><td>(.*?)</td><td>(.*?)</td></tr>", tbl.group(0)) if tbl else []
    desc = grab(r'aria-label="Part Description">(.*?)</section>')
    spec_txt = "; ".join(f"{html.unescape(TAG_RE.sub('', k)).strip()}: {html.unescape(TAG_RE.sub('', v)).strip()}" for k, v in specs)
    return {"mfr": mfr, "pn": pn, "price": grab(r'id="dprice\[\d+\]\[v\]">(.*?)</span>'),
            "img": ("https://www.rockauto.com" + img.group(1)) if img else "",
            "desc": desc, "notes": " · ".join(x for x in (desc, spec_txt) if x)[:300]}


def _ld_nodes(d):
    if isinstance(d, list):
        for x in d:
            yield from _ld_nodes(x)
    elif isinstance(d, dict):
        yield d
        for k in ("@graph", "mainEntity", "itemListElement"):
            if k in d:
                yield from _ld_nodes(d[k])


def _first(v):
    while isinstance(v, list):
        v = v[0] if v else ""
    if isinstance(v, dict):
        return v.get("url") or v.get("name") or v.get("contentUrl") or ""
    return str(v or "")


def generic_product(page):
    """Product details from schema.org JSON-LD, falling back to OpenGraph / meta tags."""
    out = {}
    for m in re.finditer(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
        try:
            data = json.loads(m.group(1).strip())
        except ValueError:
            continue
        for n in _ld_nodes(data):
            t = n.get("@type")
            if "Product" not in (t if isinstance(t, list) else [t]):
                continue
            offers = n.get("offers") or {}
            offers = offers[0] if isinstance(offers, list) and offers else offers
            if isinstance(offers, dict) and not offers.get("price") and isinstance(offers.get("offers"), list) and offers["offers"]:
                offers = offers["offers"][0]
            price = ""
            if isinstance(offers, dict):
                price = offers.get("price") or offers.get("lowPrice") or (offers.get("priceSpecification") or {}).get("price", "")
            out = {"name": _first(n.get("name")), "mfr": _first(n.get("brand")), "pn": _first(n.get("mpn") or n.get("sku")),
                   "img": _first(n.get("image")), "price": str(price or ""),
                   "notes": " ".join(html.unescape(TAG_RE.sub(" ", _first(n.get("description")))).split())[:300]}
            break
        if out:
            break
    meta = {}
    for tag in re.findall(r"<meta\s[^>]+>", page, re.I):
        a = {k.lower(): v1 or v2 for k, v1, v2 in re.findall(r'([\w:.-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')', tag)}
        key = a.get("property") or a.get("name") or a.get("itemprop")
        if key and "content" in a:
            meta.setdefault(key.lower(), html.unescape(a["content"]))
    title = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
    out.setdefault("name", "")
    out["name"] = out["name"] or meta.get("og:title") or meta.get("twitter:title") or (" ".join(html.unescape(title.group(1)).split()) if title else "")
    out["img"] = out.get("img") or meta.get("og:image") or meta.get("twitter:image") or ""
    out["price"] = out.get("price") or meta.get("product:price:amount") or meta.get("og:price:amount") or meta.get("price") or ""
    out["notes"] = out.get("notes") or " ".join((meta.get("og:description") or meta.get("description") or "").split())[:300]
    out.setdefault("mfr", meta.get("product:brand", ""))
    out.setdefault("pn", "")
    p = re.sub(r"[^\d.]", "", str(out["price"]))
    out["price"] = f"${float(p):.2f}" if re.fullmatch(r"\d+(\.\d+)?", p or "x") else ""
    return out


def link_info(url, car=None):
    """Everything we can tell about a pasted product link, for the shopping list."""
    url = url.strip()
    u = check_link(url)
    host = u.hostname.lower()
    car_url = (car or {}).get("rockauto", "")
    q = urllib.parse.parse_qs(u.query)
    if any(host == b or host.endswith("." + b) or (b.endswith(".") and b in host) for b in NO_FETCH):
        return {"url": url, "blocked": True,
                "note": "This store blocks automated lookups. Fill in the name and price, or use the Send to Garage clipper on the product page."}
    if host.endswith("rockauto.com"):
        if "/moreinfo.php" in u.path:
            info = ra_cached("link:" + url, lambda x: ra_moreinfo(fetch_page(url)[1]))
            typ = ra_type_by_id(re.sub(r"\D", "", (q.get("pt") or [""])[0]), car_url)
            name = " ".join(x for x in (info["mfr"], info["pn"]) if x)
            return {**info, "url": url, "source": "RockAuto", "type": typ, "kind": guess_kind((typ or {}).get("cat", ""), (typ or {}).get("name", "")),
                    "name": f"{typ['name']} – {name}" if typ else (name or "RockAuto part")}
        if "/catalog/" in u.path or "/partsearch/" in u.path:
            segs = urllib.parse.unquote_plus(u.path.split("/catalog/")[-1]).split(",") if "/catalog/" in u.path else []
            typ = {"cat": segs[-3].title(), "name": segs[-2].title()} if len(segs) >= 3 and segs[-1].isdigit() else None
            items = ra_cached(url, lambda x: ra_parse_listing(fetch_page(x)[1]))
            for it in items:
                it.update(src="RockAuto", url=url)
            return {"url": url, "source": "RockAuto", "type": typ, "kind": guess_kind(*(typ or {}).values()),
                    "name": typ["name"] if typ else "", "choices": items}
    if host.endswith("partsgeek.com") and "/catalog/" in u.path:
        m = re.search(r"/catalog/\d{4}/[^/]+/[^/]+/([a-z0-9_-]+)/([a-z0-9_-]+)\.html", u.path)
        typ = {"cat": m.group(1).replace("_", " ").capitalize(), "name": ((q.get("rp") or [m.group(2)])[0]).replace("_", " ").capitalize()} if m else None
        items = ra_cached(url, lambda x: pg_parse_listing(fetch_page(x)[1], x))
        return {"url": url, "source": "PartsGeek", "type": typ, "kind": guess_kind(*(typ or {}).values()),
                "name": typ["name"] if typ else "", "choices": items}
    final, page = fetch_page(url)
    info = generic_product(page)
    if not (info["name"] or info["price"]):
        return {"url": url, "note": "Couldn't read product details from that page. Fill them in, or use the clipper."}
    return {**info, "url": url, "kind": guess_kind(info["name"])}



# ------------------------------------------------------- link previews (notes) ----
# A link on a line of its own in a note shows as a card (title, description, picture), and a YouTube link as a player.
# Read like a pasted shopping link: public sites only (fetch_page), never the stores that block bots (NO_FETCH: those just
# show their address). Answers are kept in memory for a few hours so a note full of links doesn't ask again on every draw.
UNFURL = {}                  # url -> (time, answer)
UNFURL_SECS = 6 * 3600
UNFURL_MAX = 400
YT_RE = re.compile(r"^(?:https?://)?(?:www\.|m\.|music\.)?(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/|live/)|youtu\.be/)([\w-]{11})")


def youtube_id(url):
    m = YT_RE.match(url.strip())
    return m.group(1) if m else ""


def _meta_tags(page):
    meta = {}
    for tag in re.findall(r"<meta\s[^>]+>", page, re.I):
        a = {k.lower(): v1 or v2 for k, v1, v2 in re.findall(r'([\w:.-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')', tag)}
        key = a.get("property") or a.get("name") or a.get("itemprop")
        if key and "content" in a:
            meta.setdefault(key.lower(), " ".join(html.unescape(a["content"]).split()))
    return meta


def _web_link(v, base):
    """an http(s) address from a page (made absolute against the page), else ''"""
    v = urllib.parse.urljoin(base, (v or "").strip())
    return v if re.match(r"https?://", v) and len(v) < 2000 else ""


def unfurl(url):
    url = url.strip()
    u = check_link(url)
    host = u.hostname.lower()
    site = host[4:] if host.startswith("www.") else host
    hit = UNFURL.get(url)
    if hit and time.time() - hit[0] < UNFURL_SECS:
        return hit[1]
    out = {"url": url, "site": site, "title": "", "desc": "", "img": "", "icon": "", "video": ""}
    yt = youtube_id(url)
    if yt:
        out.update(video=yt, site="YouTube", img=f"https://i.ytimg.com/vi/{yt}/hqdefault.jpg")
        try:
            req = urllib.request.Request("https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(f"https://www.youtube.com/watch?v={yt}", safe=""),
                                         headers={"User-Agent": UA})
            with _link_opener.open(req, timeout=10) as r:
                j = json.loads(r.read(200000).decode("utf-8", "ignore"))
            out.update(title=str(j.get("title") or "")[:300], desc=str(j.get("author_name") or "")[:200])
        except Exception:
            pass                                  # the player still works without a title
    elif any(host == b or host.endswith("." + b) or (b.endswith(".") and b in host) for b in NO_FETCH):
        out["blocked"] = True                     # these stores refuse bots: just their address
    else:
        final, page = fetch_page(url)
        meta = _meta_tags(page)
        title = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        out["title"] = (meta.get("og:title") or meta.get("twitter:title") or (" ".join(html.unescape(title.group(1)).split()) if title else ""))[:300]
        out["desc"] = (meta.get("og:description") or meta.get("twitter:description") or meta.get("description") or "")[:400]
        out["img"] = _web_link(meta.get("og:image") or meta.get("og:image:url") or meta.get("twitter:image") or "", final)
        out["site"] = (meta.get("og:site_name") or site)[:80]
        icon = re.search(r"<link\s[^>]*rel=[\"'][^\"']*\bicon\b[^\"']*[\"'][^>]*>", page, re.I)
        href = re.search(r"href=[\"']([^\"']+)[\"']", icon.group(0), re.I) if icon else None
        out["icon"] = _web_link(html.unescape(href.group(1)) if href else "/favicon.ico", final)
    if len(UNFURL) >= UNFURL_MAX:
        for k in sorted(UNFURL, key=lambda k: UNFURL[k][0])[:UNFURL_MAX // 4]:
            UNFURL.pop(k, None)
    UNFURL[url] = (time.time(), out)
    return out

# ------------------------------------------------------- manual uploads ----
# The browser sends a LEMON zip in chunks (each well under Cloudflare's 100 MB request limit), the server checks
# what's inside, and after the user confirms the name it unpacks and indexes it in a background thread.
UPLOAD_DIR = os.path.join(DATA, "uploads")
UPLOAD_MAX = 3 * 1024 ** 3
CHUNK_MAX = 64 * 1024 * 1024
UPLOADS = {}                         # id -> job (in memory; a restart drops unfinished uploads)
_up_lock = threading.Lock()
_install_lock = threading.Lock()     # one unpack + index at a time


def manuals_writable():
    try:
        os.makedirs(MANUALS, exist_ok=True)
        fd, probe = tempfile.mkstemp(prefix=".write-test-", dir=MANUALS)   # own name: two requests at once used to collide on Windows
        os.close(fd)
        os.remove(probe)
        return True
    except OSError:
        return False


def job_view(j):
    return {k: v for k, v in j.items() if k != "path"}


def new_upload(user, name, size, auto=False):
    if not manuals_writable():
        raise store.Denied(f"the manuals folder ({MANUALS}) isn't writable by the server; "
                           "in docker-compose.yml remove ':ro' from the manuals volume and give the folder to the app's user")
    size = int(size or 0)
    if size <= 0:
        raise ValueError("the file is empty")
    if size > UPLOAD_MAX:
        raise ValueError("the file is too big (3 GB max)")
    return make_job(user, name, size, auto)


def make_job(user, name, size, auto, state="uploading", **extra):
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    jid = uuid.uuid4().hex[:12]
    job = {"id": jid, "user": user, "file": os.path.basename(str(name or "manual.zip"))[:200], "size": size, "received": 0,
           "state": state, "msg": "", "started": time.time(), "path": os.path.join(UPLOAD_DIR, jid + ".zip"),
           "auto": bool(auto), **extra}
    open(job["path"], "wb").close()
    with _up_lock:
        for old in sorted(UPLOADS.values(), key=lambda j: j["started"])[:-200]:   # keep the list short (a batch can be big)
            if old["state"] in ("done", "error", "skipped"):
                UPLOADS.pop(old["id"], None)
        UPLOADS[jid] = job
    return job


def upload_job(user, jid):
    job = UPLOADS.get(jid)
    if not job:
        raise ValueError("that upload is gone (the server may have restarted); upload the file again")
    if job["user"] != user and not store.is_admin(user):
        raise store.Denied("that's someone else's upload")
    return job


IN_FLIGHT = ("ready", "queued", "installing")


def finish_upload(job):
    """All bytes are in: check that it really is a LEMON manual and suggest a name. A batch upload (`auto`) installs
    straight away with the suggested name, unless that manual is already installed or already in this batch."""
    try:
        info = add_manual.inspect_zip(job["path"])
    except ValueError as e:
        job.update(state="error", msg=str(e))
        drop_file(job)
        return
    with _up_lock:   # two uploads finishing at once must not pick the same key
        others = [j for j in UPLOADS.values() if j is not job and j["state"] in IN_FLIGHT and j.get("suggest")]
        sg = add_manual.suggest(info, {j.get("key") or j["suggest"]["key"] for j in others})
        job.update(state="ready", info={"name": info["name"], "sections": [r[1] for r in info["roots"]]}, suggest=sg)
        if not job.get("auto"):
            return
        twin = next((j for j in others if j.get("info", {}).get("name", "").lower() == info["name"].lower()), None)
        if twin or (sg["existing"] and add_manual.is_installed(sg["key"])):
            job.update(state="skipped", key=sg["key"], label=sg["label"],
                       msg=f"Same manual as {twin['file']}" if twin else f"Already installed as “{sg['label']}”")
            drop_file(job)
            return
        job.update(state="queued", msg="Waiting for another install to finish…", key=sg["key"], label=sg["label"])
    threading.Thread(target=run_install, args=(job, sg["key"], sg["label"], sg["short"]), daemon=True).start()


def drop_file(job):
    try:
        os.remove(job["path"])
    except OSError:
        pass


def run_install(job, key, label, short):
    with _install_lock:
        job.update(state="installing", msg="Unpacking…")
        try:
            add_manual.install_zip(job["path"], key, label, short, log=lambda s: job.update(msg=s.strip()))
            job.update(state="done", msg="Installed", key=key)
            print(f"[manuals] '{job['user']}' installed manual '{key}' ({label})", flush=True)
        except Exception as e:  # noqa: BLE001 - shown to the user
            job.update(state="error", msg=f"Install failed: {e}")
            print(f"[manuals] install of '{key}' failed: {e}", flush=True)
        finally:
            drop_file(job)


# ------------------------------------------------ LEMON Manuals, through Peeg ----
# The Manuals dialog shows LEMON Manuals' own pages in a frame, fetched by the server under /lemon/… . A person browses to a
# manual and answers the site's "type human" check themselves; the site's answer (the zip) then goes into an upload job on
# the server instead of to their computer, and installs itself like a bulk upload. The server only ever fetches what that
# person clicks: one page or one download per click, never a crawl, and it never fills in the check. LEMON's scripts are
# dropped and the pages are served sandboxed (no scripts at all), so nothing of theirs runs on Peeg's origin.
LEMON = (os.environ.get("GARAGE_LEMON_URL") or "https://lemon-manuals.la").rstrip("/")
LEMON_HOST = urllib.parse.urlsplit(LEMON).netloc
LEMON_UA = "Mozilla/5.0 (compatible; Peeg/1.0; a person browsing LEMON Manuals from their Peeg garage)"
LEMON_PAGE_MAX = 4 * 1024 * 1024
LEMON_CSP = ("sandbox allow-forms allow-same-origin allow-popups allow-top-navigation-by-user-activation; "
             "script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
LEMON_BUSY = {}   # user -> their LEMON download job still running, or True while asking LEMON (one at a time per account; _up_lock)
_ZIP_TYPES = ("application/zip", "application/x-zip", "application/x-zip-compressed", "application/octet-stream")


class _LemonRedirect(urllib.request.HTTPRedirectHandler):
    """Redirects stay on LEMON, or go to a public https host (a file server for the zip); never to the home network."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).netloc != LEMON_HOST:
            check_link(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_lemon_opener = urllib.request.build_opener(_LemonRedirect)


def lemon_fetch(path_qs, form=None):
    """GET (or POST a form body to) a page of LEMON. Returns the open response (an HTTPError is a response too)."""
    if not path_qs.startswith("/") or re.search(r"[\s\\]", path_qs) or len(path_qs) > 2000:
        raise ValueError("bad LEMON address")
    headers = {"User-Agent": LEMON_UA, "Accept": "*/*", "Accept-Language": "en-US,en;q=0.9"}
    if form is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(LEMON + path_qs, data=form, headers=headers, method="POST" if form is not None else "GET")
    try:
        return _lemon_opener.open(req, timeout=90)
    except urllib.error.HTTPError as e:
        return e


def lemon_rewrite(text):
    """Their links to /x (or https://lemon-manuals.la/x) point to /lemon/x; relative links already work under /lemon/."""
    host = re.escape(LEMON)
    text = re.sub(r"(\b(?:href|src|action)\s*=\s*[\"']?)(?:" + host + r")?/(?!/)", r"\1/lemon/", text, flags=re.I)
    text = re.sub(r"(url\(\s*[\"']?)(?:" + host + r")?/(?!/)", r"\1/lemon/", text, flags=re.I)
    return text


def lemon_page(raw, path):
    """One of LEMON's pages, made safe to show inside Peeg: no scripts, links kept on /lemon/, folders open, a short note on top."""
    text = raw.decode("utf-8", errors="replace")
    text = re.sub(r"<script\b[^>]*>.*?</script\s*>", "", text, flags=re.I | re.S)
    text = re.sub(r"<script\b[^>]*/?>", "", text, flags=re.I)
    text = re.sub(r"""\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)""", "", text, flags=re.I)
    text = re.sub(r"""<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>""", "", text, flags=re.I)
    text = lemon_rewrite(text)
    bundle = path.startswith("/bundle/")
    note = ("<b>Download manual</b> sends it straight to your Peeg server: it's installed there and linked to your cars it fits."
            if bundle else "Find your car, open its manual and click <b>Download .zip</b>. The download goes to your Peeg server, not this computer.")
    bar = (f'<style>.hidden{{display:block!important}} .peeg-bar{{font:13px/1.4 system-ui,sans-serif;background:#ffcd05;color:#111;'
           f'padding:6px 10px;margin:0 0 8px}}</style><div class="peeg-bar">LEMON Manuals, shown inside Peeg. {note}</div>')
    m = re.search(r"<body\b[^>]*>", text, flags=re.I)
    return (text[:m.end()] + bar + text[m.end():]) if m else bar + text


def lemon_note(title, body):
    return (f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/lemon/style.css"></head><body>'
            f'<div style="font:14px/1.5 system-ui,sans-serif;padding:16px;max-width:640px"><h2 style="margin-top:0">{html.escape(title)}</h2>'
            f'{body}<p><a href="/lemon/">LEMON Manuals home</a></p></div></body></html>').encode("utf-8")


def lemon_zip_name(resp, path):
    cd = resp.headers.get("Content-Disposition") or ""
    m = re.search(r"filename\*\s*=\s*UTF-8''([^;]+)", cd, flags=re.I) or re.search(r'filename\s*=\s*"?([^";]+)"?', cd, flags=re.I)
    if m:
        return urllib.parse.unquote(m.group(1)).strip()
    parts = [urllib.parse.unquote(x) for x in path.split("?")[0].split("/") if x and x != "bundle"]
    return "LEMON " + " ".join(parts) + ".zip"


def lemon_download(user, resp, first, name):
    """Streams LEMON's zip into an upload job (in a background thread); it installs itself once it's all in."""
    size = int(resp.headers.get("Content-Length") or 0)
    if size > UPLOAD_MAX:
        resp.close()
        raise ValueError("that manual is too big (3 GB max)")
    job = make_job(user, name, size, True, state="fetching", source="lemon")
    with _up_lock:
        UPLOADS[job["id"]] = job
    LEMON_BUSY[user] = job

    def run():
        try:
            with open(job["path"], "ab") as f:
                buf = first
                while buf:
                    f.write(buf)
                    job["received"] += len(buf)
                    if job["received"] > UPLOAD_MAX:
                        raise ValueError("that manual is too big (3 GB max)")
                    if job["state"] == "cancelled":
                        break
                    buf = resp.read(1 << 20)
            if job["state"] == "cancelled":   # cancelled in the Manuals dialog (the file couldn't be deleted while open)
                drop_file(job)
                return
            if size and job["received"] != size:
                raise ValueError("the download from LEMON was cut off; try again")
            job.update(state="checking", size=job["received"])
            print(f"[manuals] '{user}' got '{name}' from LEMON ({job['received'] // (1 << 20)} MB)", flush=True)
            finish_upload(job)
        except Exception as e:  # noqa: BLE001 - shown to the user
            job.update(state="error", msg=f"Download from LEMON failed: {e}")
            drop_file(job)
        finally:
            resp.close()
            if LEMON_BUSY.get(user) is job:
                LEMON_BUSY.pop(user, None)

    threading.Thread(target=run, daemon=True).start()
    return job


# ------------------------------------------------------------- start-up ----
def seed_data():
    """First start with an empty data folder (e.g. a new Docker volume): copy in the defaults shipped with the app."""
    os.makedirs(DATA, exist_ok=True)
    if os.path.normpath(SEED) == os.path.normpath(DATA):
        return
    for rel in ("manuals.json",):
        src, dst = os.path.join(SEED, rel), os.path.join(DATA, rel)
        if os.path.exists(src) and not os.path.exists(dst):
            shutil.copyfile(src, dst)
    for sub in ("rockauto", "partsgeek"):
        sd = os.path.join(SEED, sub)
        if os.path.isdir(sd):
            os.makedirs(os.path.join(DATA, sub), exist_ok=True)
            for fn in os.listdir(sd):
                if not os.path.exists(os.path.join(DATA, sub, fn)):
                    shutil.copyfile(os.path.join(sd, fn), os.path.join(DATA, sub, fn))


def migrate_files():
    old_ra = os.path.join(DATA, "rockauto_types.json")
    if os.path.exists(old_ra):
        os.makedirs(os.path.join(DATA, "rockauto"), exist_ok=True)
        shutil.move(old_ra, os.path.join(DATA, "rockauto", "1027381.json"))
    store.migrate_old_files()


SETUP = {"code": None}


def setup_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    raw = "".join(secrets.choice(alphabet) for _ in range(8))
    return raw[:4] + "-" + raw[4:]


# ---------------------------------------------------------------- server ----
COOKIE = "garage_session"
PUBLIC = ("/login.html", "/legal.html", "/css/", "/js/", "/lib/", "/favicon.ico", "/manifest.json", "/sw.js", "/icons/", "/api/health", "/api/auth/status", "/api/auth/login", "/api/auth/setup", "/api/auth/logout", "/api/auth/invite")
CAR_RE = re.compile(r"/api/cars/([a-z0-9][a-z0-9_-]{0,40})(?:/(workspace|inbox|rev|shares|leave|recalls|activity))?")
FILE_RE = re.compile(r"/api/cars/([a-z0-9][a-z0-9_-]{0,40})/files(?:/([0-9a-f]{16}))?")   # service report photos / PDFs
NOTE_HIST_RE = re.compile(r"/api/cars/([a-z0-9][a-z0-9_-]{0,40})/notes/([A-Za-z0-9_-]{1,60})/history(?:/([0-9a-f]{12}))?")   # Note history


# Content-Security-Policy of the app's pages: scripts only from Peeg itself (libraries included: /lib/, libs.py) and the inline
# <script> blocks of app/*.html (by hash), so text someone slips into a page can never run as script.
_csp_cache = {"key": None, "csp": ""}


def app_csp():
    pages = sorted(glob.glob(os.path.join(APP, "*.html")))
    key = tuple((p, os.path.getmtime(p)) for p in pages)
    if key != _csp_cache["key"]:
        hashes = set()
        for p in pages:
            with open(p, encoding="utf-8") as f:
                for body in re.findall(r"<script\b(?![^>]*\bsrc=)[^>]*>(.*?)</script>", f.read(), re.S | re.I):
                    hashes.add("'sha256-" + base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode() + "'")
        _csp_cache.update(key=key, csp="; ".join((
            "default-src 'self'",
            f"script-src 'self' 'wasm-unsafe-eval' {' '.join(sorted(hashes))}",
            "worker-src 'self' blob:",
            "connect-src 'self' blob: data:",
            "img-src 'self' data: blob: https: http:",
            "style-src 'self' 'unsafe-inline'",
            "font-src 'self' data:",
            "frame-src 'self' https://www.youtube-nocookie.com", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'")))
    return _csp_cache["csp"]


# Raw files of an extracted manual (/m/...): someone else's HTML / SVG, so it may show but never run anything on Peeg's origin.
MANUAL_CSP = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'"


class Handler(SimpleHTTPRequestHandler):
    server_version = "Garage"
    sys_version = ""
    timeout = 120   # seconds a connection may sit without sending anything (a stalled or half-sent request is dropped)

    def log_message(self, fmt, *args):
        pass

    # ---- helpers
    def origin(self):
        """This site's address as the browser sees it (https behind the tunnel), for links Discord sends people back to."""
        proto = self.headers.get("X-Forwarded-Proto", "").lower()
        host = self.headers.get("Host", "")
        if not re.fullmatch(r"[A-Za-z0-9.-]+(:\d+)?", host):
            raise ValueError("bad Host header")
        return f"{proto if proto in ('http', 'https') else 'http'}://{host}"

    def client_ip(self):
        # Cloudflare sets CF-Connecting-IP itself (a visitor can't choose it through the tunnel). X-Forwarded-For isn't used:
        # its first entry is whatever the visitor sent, which let anyone dodge the per-address sign-in limit.
        return self.headers.get("CF-Connecting-IP") or self.client_address[0]

    def is_https(self):
        return os.environ.get("GARAGE_SECURE_COOKIE") == "1" or self.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def session_token(self):
        c = http.cookies.SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except http.cookies.CookieError:
            return None
        return c[COOKIE].value if COOKIE in c else None

    def user(self):
        if not hasattr(self, "_user"):
            self._user = store.session_user(self.session_token())
            store.note_seen(self._user)
        return self._user

    # writes that don't change anyone's garage: signing in / out, blackjack, test messages, admin checks
    NOT_EDITS = ("/api/auth/", "/api/fun", "/api/notify/test", "/api/notify/example", "/api/admin/notify/check",
                 "/api/admin/notify/run", "/api/admin/notify/patch", "/api/admin/backups", "/api/tracking")

    def note_edit(self):
        """after a write went through: remember when this person last changed something, and on which car (Accounts page)"""
        user = getattr(self, "_user", None)
        if not user or self.command not in ("POST", "PUT", "DELETE"):
            return
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/garage" or path.startswith(self.NOT_EDITS):   # /api/garage = which car is open and the order
            return
        m = re.match(r"/api/cars/([a-z0-9][a-z0-9_-]{0,40})/", path + "/") or re.match(r"/api/(?:locations/parts|storerun)/([a-z0-9][a-z0-9_-]{0,40})/", path)
        try:
            store.note_edit(user, m.group(1) if m else None)
        except OSError:
            pass

    def set_cookie(self, token, max_age):
        parts = [f"{COOKIE}={token}", "Path=/", "HttpOnly", "SameSite=Lax", f"Max-Age={max_age}"]
        if self.is_https():
            parts.append("Secure")
        self._cookie = "; ".join(parts)

    def end_headers(self):
        path = urllib.parse.urlsplit(self.path).path
        stored = FILE_RE.fullmatch(path)
        if not path.startswith("/m/") and not stored:
            self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        if urllib.parse.unquote(path).startswith("/m/"):   # as translate_path reads it: /%6d/… is a manual file too
            self.send_header("Content-Security-Policy", MANUAL_CSP)
        elif not (path == "/lemon" or path.startswith("/lemon/") or stored):   # /lemon/ sends its own (send_bytes)
            self.send_header("Content-Security-Policy", app_csp())
        if self.headers.get("X-Forwarded-Proto", "").lower() == "https":
            self.send_header("Strict-Transport-Security", "max-age=31536000")
        if getattr(self, "_cookie", None):
            self.send_header("Set-Cookie", self._cookie)
            self._cookie = None
        super().end_headers()

    def send_json(self, obj, code=200):
        if code < 400:
            self.note_edit()
        data = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def redirect(self, location):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def body_json(self):
        n = int(self.headers.get("Content-Length", 0))
        if n < 0:
            raise ValueError("bad Content-Length")
        if n > 32 * 1024 * 1024:   # a workspace with many scanned reports (their text is kept in it) can get big
            raise ValueError("request too large")
        try:
            return json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except RecursionError:
            raise ValueError("that's nested too deep")

    def guard(self):
        """Returns the signed-in user, 'public' for public paths, or None after answering 401 / redirecting to login."""
        path = urllib.parse.urlsplit(self.path).path
        if any(path == x or (x.endswith("/") and path.startswith(x)) for x in PUBLIC):
            return "public"
        u = self.user()
        if u:
            return u
        if path.startswith("/api/") or path.startswith("/m/") or path.startswith("/data/"):
            self.send_json({"error": "sign in required", "login": True}, 401)
        else:
            self.redirect("/login.html?next=" + urllib.parse.quote(self.path, safe=""))
        return None

    def csrf_ok(self):
        if self.headers.get("X-Garage") == "1":
            return True
        self.send_json({"error": "missing X-Garage header"}, 403)
        return False

    def list_directory(self, path):
        self.send_error(404)
        return None

    def translate_path(self, path):
        path = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        if path.startswith("/m/"):
            parts = path.split("/", 3)
            base = manual_dirs().get(parts[2]) if len(parts) > 2 else None
            if base and len(parts) > 3:
                full = os.path.normpath(os.path.join(base, parts[3]))
                if full.startswith(os.path.normpath(base) + os.sep):
                    return full
            return os.path.join(APP, "__missing__")
        if path == "/data/tree.json":
            return os.path.join(DATA, "tree.json")
        rel = path.lstrip("/") or "index.html"
        full = os.path.normpath(os.path.join(APP, rel))
        return full if full.startswith(os.path.normpath(APP) + os.sep) else os.path.join(APP, "__missing__")

    def need(self, user, perm):
        if not store.has_perm(user, perm):
            raise store.Denied(f"you don't have the '{store.PERMISSIONS.get(perm, perm)}' permission; ask an admin")

    def need_admin(self, user):
        if not store.is_admin(user):
            raise store.Denied("admins only")

    def plain_http(self):
        """Behind the Cloudflare tunnel a visitor who typed http:// is sent to https:// (passwords and the session cookie must never
        travel unencrypted). Without a proxy (localhost, http://<NAS-IP>:8765) there's no X-Forwarded-Proto and nothing changes."""
        if self.headers.get("X-Forwarded-Proto", "").lower() != "http" or os.environ.get("GARAGE_ALLOW_HTTP") == "1":
            return False
        host = self.headers.get("Host", "")
        if self.command in ("GET", "HEAD") and re.fullmatch(r"[A-Za-z0-9.-]+(:\d+)?", host):
            self.send_response(301)
            self.send_header("Location", f"https://{host}{self.path}")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self.send_json({"error": "use https"}, 403)
        return True

    def receive_chunk(self, job, offset):
        """Appends the request body to the upload file at `offset` (must be where the last chunk ended)."""
        n = int(self.headers.get("Content-Length", 0))
        if job["state"] != "uploading":
            self.rfile.read(n)
            raise ValueError("this upload isn't accepting data")
        if n <= 0 or n > CHUNK_MAX:
            raise ValueError("bad chunk size")
        if offset != job["received"]:
            self.rfile.read(n)
            return self.send_json({"error": "out of order", "received": job["received"]}, 409)
        if job["received"] + n > job["size"]:
            self.rfile.read(n)
            raise ValueError("more data than the file size")
        with open(job["path"], "ab") as f:
            left = n
            while left:
                buf = self.rfile.read(min(left, 1 << 20))
                if not buf:
                    raise ValueError("upload interrupted")
                f.write(buf)
                left -= len(buf)
        job["received"] += n
        if job["received"] == job["size"]:
            job["state"] = "checking"
            finish_upload(job)
        return self.send_json(job_view(job))

    def send_stored_file(self, user, car_id, fid):
        """A car's stored photo / PDF. Files never change once stored, so the browser may keep them."""
        try:
            path, meta = store.file_for(user, car_id, fid)
        except KeyError:
            return self.send_json({"error": "no such file"}, 404)
        size = os.path.getsize(path)
        self.send_response(200)
        self.send_header("Content-Type", meta["type"])
        self.send_header("Content-Length", str(size))
        self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + urllib.parse.quote(meta.get("name") or fid))
        self.send_header("Cache-Control", "private, max-age=31536000, immutable")
        self.end_headers()
        with open(path, "rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def import_car(self, user):
        """POST /api/cars/import: the zip streamed to a temp file (≤ 2 GB), then carshare.import_zip makes the car"""
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0:
            return self.send_json({"error": "no file"}, 400)
        if size > carshare.ZIP_MAX:
            return self.send_json({"error": "that zip is too big"}, 413)
        d = os.path.join(store.DATA, "uploads")
        os.makedirs(d, exist_ok=True)
        fd, tmp = tempfile.mkstemp(suffix=".zip", dir=d)
        try:
            got = 0
            with os.fdopen(fd, "wb") as f:
                while got < size:
                    buf = self.rfile.read(min(size - got, 1 << 20))
                    if not buf:
                        return self.send_json({"error": "upload interrupted"}, 400)
                    f.write(buf)
                    got += len(buf)
            try:
                car = carshare.import_zip(user, tmp)
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(car)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)

    def send_lib(self, u):
        try:
            data, ctype = libs.get(u.path, u.query, bool(self.user()))
        except libs.NotFound as e:
            return self.send_json({"error": str(e)}, 404)
        except Exception as e:
            print(f"[libs] couldn't fetch {u.path}: {e}", flush=True)
            return self.send_json({"error": f"couldn't fetch that library: {e}"}, 502)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=86400" if u.path == "/lib/fonts.css" else "public, max-age=31536000, immutable")
        self.end_headers()
        self.wfile.write(data)

    def car_for(self, user, car_id, need="view"):
        car, _ = store.require(user, car_id, need)
        return car

    def send_bytes(self, data, ctype, code=200, csp=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if csp:
            self.send_header("Content-Security-Policy", csp)
        self.end_headers()
        self.wfile.write(data)

    def lemon(self, user, form=None):
        """GET / POST /lemon/<path>: one of LEMON's pages (made safe), or its zip download sent into an upload job."""
        self.need(user, "manuals.upload")
        path = self.path[len("/lemon"):] or "/"
        if form is None:
            return self.lemon_get(user, path, None)
        if not path.startswith("/bundle/"):
            raise store.Denied("only LEMON's download form can be sent through Peeg")
        if not manuals_writable():
            raise store.Denied(f"the manuals folder ({MANUALS}) isn't writable by the server")
        with _up_lock:   # take the account's one download slot before asking LEMON, so two quick clicks can't both start
            busy = user in LEMON_BUSY
            if not busy:
                LEMON_BUSY[user] = True
        if busy:
            return self.send_bytes(lemon_note("One download at a time", "<p>Your last manual is still downloading to the server. "
                                              "Wait for it to finish (Garage › Manuals… shows how far it is), then try this one.</p>"),
                                   "text/html; charset=utf-8", 429, LEMON_CSP)
        try:
            return self.lemon_get(user, path, form)
        finally:
            if LEMON_BUSY.get(user) is True:   # no download started: free the slot
                LEMON_BUSY.pop(user, None)

    def lemon_get(self, user, path, form):
        resp = lemon_fetch(path, form)
        ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        final = urllib.parse.urlsplit(resp.geturl() or "")
        if ctype in ("text/html", "application/xhtml+xml") or (not ctype and form is None):
            with resp:
                raw = resp.read(LEMON_PAGE_MAX)
            if final.netloc and final.netloc != LEMON_HOST:
                return self.send_bytes(lemon_note("That link leaves LEMON Manuals", f"<p>It goes to {html.escape(final.netloc)}, "
                                                  "which Peeg doesn't show here.</p>"), "text/html; charset=utf-8", 200, LEMON_CSP)
            return self.send_bytes(lemon_page(raw, path).encode("utf-8"), "text/html; charset=utf-8", resp.status, LEMON_CSP)
        if ctype == "text/css":
            with resp:
                css = lemon_rewrite(resp.read(LEMON_PAGE_MAX).decode("utf-8", errors="replace"))
            return self.send_bytes(css.encode("utf-8"), "text/css; charset=utf-8", resp.status, LEMON_CSP)
        if ctype.startswith("image/") and ctype != "image/svg+xml":
            with resp:
                return self.send_bytes(resp.read(LEMON_PAGE_MAX), ctype, resp.status, LEMON_CSP)
        first = resp.read(1 << 16)
        zipish = first[:4] == b"PK\x03\x04" and (ctype in _ZIP_TYPES or "attachment" in (resp.headers.get("Content-Disposition") or "").lower()
                                                or final.path.lower().endswith(".zip") or form is not None)
        with _up_lock:   # a zip behind a plain link (GET) takes the slot here; a form POST already holds it (True)
            busy = form is None and user in LEMON_BUSY
            if resp.status == 200 and zipish and not busy:
                LEMON_BUSY[user] = True
        if resp.status != 200 or not zipish or busy:
            resp.close()
            return self.send_bytes(lemon_note("Nothing to show", "<p>LEMON sent something Peeg doesn't show here"
                                              f"{' (one download at a time)' if busy else ''}.</p>"),
                                   "text/html; charset=utf-8", 200, LEMON_CSP)
        try:
            job = lemon_download(user, resp, first, lemon_zip_name(resp, path))   # puts the job in the slot
        finally:
            if LEMON_BUSY.get(user) is True:
                LEMON_BUSY.pop(user, None)
        mb = f" ({job['size'] / (1 << 20):.0f} MB)" if job["size"] else ""
        return self.send_bytes(lemon_note("Downloading to Peeg", f"<p><b>{html.escape(job['file'])}</b>{mb} is downloading to the server. "
                                          "It's installed and linked to your cars it fits as soon as it's in; Garage › Manuals… shows "
                                          "how far it is. You can keep browsing meanwhile.</p>"), "text/html; charset=utf-8", 200, LEMON_CSP)

    def same_origin(self):
        """A form posted from Peeg's own pages (the LEMON frame can't send the X-Garage header)."""
        site = self.headers.get("Sec-Fetch-Site")
        if site and site != "same-origin":
            return False
        origin = urllib.parse.urlsplit(self.headers.get("Origin") or "")
        if origin.netloc:
            return origin.netloc == self.headers.get("Host")
        return site == "same-origin"

    def handle_errors(self, fn):
        try:
            return fn()
        except store.Denied as e:
            return self.send_json({"error": str(e)}, 403)
        except (ValueError, KeyError) as e:
            return self.send_json({"error": str(e)}, 400)
        except Exception as e:  # network errors etc.
            return self.send_json({"error": str(e)}, 502)

    # ---- GET
    def do_HEAD(self):
        if self.plain_http():
            return
        if self.guard():
            super().do_HEAD()

    def do_GET(self):
        if self.plain_http():
            return
        u = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        if u.path == "/api/health":
            return self.send_json({"ok": True})
        if u.path.startswith("/lib/"):   # the browser libraries and fonts, kept by Peeg (libs.py)
            return self.send_lib(u)
        m = re.fullmatch(r"/cal/([A-Za-z0-9_-]{30,60})\.ics", u.path)
        if m:   # a person's calendar feed (request 54): no sign-in, the token in the link is the key
            who = calfeed.user_of(m.group(1))
            if not who:
                return self.send_json({"error": "this calendar link doesn't work any more"}, 404)
            try:
                data = calfeed.ics(who, self.origin())
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            self.send_response(200)
            self.send_header("Content-Type", "text/calendar; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "private, max-age=900")
            self.send_header("X-Robots-Tag", "noindex")
            self.end_headers()
            self.wfile.write(data)
            return
        if u.path == "/api/legal":   # public: who runs this site (for the privacy / terms page)
            return self.send_json(store.get_site())
        if u.path == "/api/auth/invite":   # is this invite link still good? (login.html?invite=…)
            wait = store.throttle_wait(f"invite:{self.client_ip()}")
            if wait:
                return self.send_json({"error": f"too many attempts; try again in {wait} s"}, 429)
            try:
                return self.send_json(store.invite_info(q.get("t", "")))
            except store.Denied as e:
                store.throttle_fail(f"invite:{self.client_ip()}")
                return self.send_json({"error": str(e)}, 404)
        if u.path == "/api/auth/status":
            me = self.user()
            legacy = store.legacy_garage()
            return self.send_json({"setup": not store.has_users(), "user": me, "admin": store.is_admin(me) if me else False,
                                   "legacyCars": len(legacy["cars"]) if legacy else 0})
        user = self.guard()
        if not user:
            return
        if user == "public":
            return super().do_GET()
        if u.path == "/lemon" or u.path.startswith("/lemon/"):
            return self.handle_errors(lambda: self.lemon(user))
        ms = [x for x in q.get("ms", "").split(",") if x] or None
        return self.handle_errors(lambda: self.get_api(u, q, user, ms))

    def get_api(self, u, q, user, ms):
        if u.path == "/data/tree.json" and not os.path.exists(os.path.join(DATA, "tree.json")):
            return self.send_json({"manuals": {}, "sub": {}})   # no manuals indexed yet: the app runs without them
        if not u.path.startswith("/api/"):
            return SimpleHTTPRequestHandler.do_GET(self)
        if u.path == "/api/me":
            return self.send_json({"user": user, "admin": store.is_admin(user), "perms": sorted(store.permissions(user)), "login": True,
                                   "wrapped": wrapped.current_year()})
        if u.path == "/api/wrapped":   # ?year=&tz=&preview=1 → Peeg Wrapped (owner request 45; out December - January from 2027)
            try:
                year, tz = int(q.get("year") or 0), max(-900, min(900, int(q.get("tz") or 0)))
            except ValueError:
                return self.send_json({"error": "bad year"}, 400)
            if not wrapped.available(year) and not (q.get("preview") == "1" and store.is_admin(user) and 2000 <= year <= 2100):
                return self.send_json({"error": f"Peeg Wrapped starts with {wrapped.FIRST}" if year < wrapped.FIRST else f"Peeg Wrapped {year} comes out in December {year}"}, 403)
            return self.send_json(wrapped.compute(user, year, tz))
        if u.path == "/api/toolbox":   # this person's tools (all their cars) + tools others share with them
            return self.send_json(dict(store.get_toolbox(user), shared=store.shared_tools(user)))
        if u.path == "/api/toolbox/rev":
            return self.send_json({"rev": store.get_toolbox(user)["rev"], "shared": store.shared_tools_sig(user)})
        if u.path == "/api/groups":   # groups you're in
            return self.send_json(store.groups_for(user))
        if u.path == "/api/locations":   # your locations + the spare parts you can see (owner request 40)
            return self.send_json({"locations": locations.list_for(user), "parts": locations.parts_for(user),
                                   "limit": None if store.is_admin(user) else locations.LOC_MAX, "made": locations.made_by(user)})
        if u.path == "/api/notify":   # your Discord reminder settings (owner request 41)
            return self.send_json(notify.me(user))
        if u.path == "/api/calendar":   # your calendar feed: link, what's in it, the next few events (request 54)
            return self.send_json(calfeed.view(user, self.origin()))
        if u.path == "/api/tracking":   # ?car= → live status of the car's packages (UPS / FedEx / Ship24; asks again for stale ones in the background)
            return self.send_json(track.view(user, q.get("car", "")))
        if u.path == "/api/tracking/key":   # your own Ship24 key: linked? (never the key itself)
            return self.send_json(track.key_view(user))
        if u.path == "/api/notify/watch":   # ?car= → which of its maintenance items you get reminders for (request 43)
            return self.send_json(notify.watch_view(user, q.get("car", "")))
        if u.path == "/api/discord/link":   # Link Discord: off to Discord's sign-in, back at /api/discord/callback
            try:
                return self.redirect(notify.link_url(user, self.origin()))
            except Exception as e:
                return self.redirect("/?discord=error&msg=" + urllib.parse.quote(str(e)[:300]))
        if u.path == "/api/discord/callback":
            if q.get("error"):
                return self.redirect("/?discord=cancelled")
            try:
                name = notify.link_finish(user, q.get("state"), q.get("code"), self.origin())
                return self.redirect("/?discord=linked&name=" + urllib.parse.quote(name))
            except Exception as e:
                return self.redirect("/?discord=error&msg=" + urllib.parse.quote(notify._explain(e)[:300]))
        if u.path == "/api/admin/notify":
            self.need_admin(user)
            return self.send_json(notify.admin_view(self.origin()))
        if u.path == "/api/admin/tracking":   # the site's UPS / FedEx keys (never the secrets)
            self.need_admin(user)
            return self.send_json(track.admin_view())
        if u.path == "/api/fun":   # play-money balance, claim timer and the blackjack round (without the hole card)
            self.need(user, "fun.blackjack")
            return self.send_json(fun.public(user))
        if u.path == "/api/users":   # names only, for sharing
            return self.send_json([{"user": x["user"], "display": x["display"]} for x in store.list_users()])
        if u.path == "/api/admin/users":
            if not store.is_admin(user):
                raise store.Denied("admins only")
            return self.send_json(store.list_users(detail=True))
        if u.path == "/api/admin/backups":   # automatic backups of the data folder
            self.need_admin(user)
            return self.send_json(backup.status())
        m = re.fullmatch(r"/api/admin/backups/(peeg-[0-9-]+\.zip)", u.path)
        if m:
            self.need_admin(user)
            try:
                path = backup.path_of(m.group(1))
            except KeyError:
                return self.send_json({"error": "no such backup"}, 404)
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(os.path.getsize(path)))
            self.send_header("Content-Disposition", f'attachment; filename="{m.group(1)}"')
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with open(path, "rb") as f:
                shutil.copyfileobj(f, self.wfile)
            return
        if u.path == "/api/admin/logins":   # sign-in log, newest first (?user=&failed=1&limit=)
            self.need_admin(user)
            q = dict(urllib.parse.parse_qsl(u.query))
            return self.send_json(store.login_log(q.get("user") or None, max(1, min(2000, int(q.get("limit") or 300))), q.get("failed") == "1"))
        if u.path == "/api/admin/groups":
            self.need_admin(user)
            return self.send_json(store.all_groups())
        if u.path == "/api/admin/roles":
            self.need_admin(user)
            return self.send_json({"roles": store.list_roles(), "permissions": store.PERMISSIONS})
        if u.path == "/api/admin/invites":
            self.need_admin(user)
            return self.send_json(store.list_invites())
        if u.path == "/api/manuals/uploads":
            self.need(user, "manuals.upload")
            admin = store.is_admin(user)
            return self.send_json([job_view(j) for j in sorted(UPLOADS.values(), key=lambda j: j["started"]) if admin or j["user"] == user])
        if u.path == "/api/manuals":
            # name = the LEMON site's own folder name ("2022 Subaru WRX Premium …"); the app matches manuals to cars with it
            return self.send_json({k: {"label": v["label"], "short": v.get("short", k),
                                       "name": os.path.basename(str(v.get("dir", "")).replace("\\", "/").rstrip("/"))}
                                   for k, v in registry()["reg"].items()})
        if u.path == "/api/garage":
            return self.send_json(store.cars_for(user))
        if u.path == "/api/overview":   # every car at once: due, to buy, on the way, projects (request 57)
            return self.send_json(overview.view(user))
        m = FILE_RE.fullmatch(u.path)
        if m and m.group(2):
            return self.send_stored_file(user, m.group(1), m.group(2))
        m = NOTE_HIST_RE.fullmatch(u.path)
        if m:   # earlier versions of a note (request 54): the list, or one version's text
            store.require(user, m.group(1), "view")
            if not m.group(3):
                return self.send_json({"versions": store.note_history(m.group(1), m.group(2))})
            try:
                return self.send_json(store.note_version(m.group(1), m.group(2), m.group(3)))
            except KeyError:
                return self.send_json({"error": "no such version"}, 404)
        m = CAR_RE.fullmatch(u.path)
        if m:
            cid, sub = m.group(1), m.group(2)
            car, role = store.require(user, cid, "view")
            if sub == "workspace":
                return self.send_json(dict(store.get_workspace(cid), role=role))
            if sub == "rev":
                return self.send_json({"rev": store.workspace_rev(cid)})
            if sub == "activity":
                return self.send_json(store.get_activity(cid, q.get("limit") or 100))
            if sub == "recalls":
                try:
                    return self.send_json(recalls(car.get("year"), car.get("make"), car.get("model")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:   # NHTSA down / blocked
                    return self.send_json({"error": f"NHTSA recall lookup failed ({e.__class__.__name__})"}, 502)
            if sub == "inbox":
                store.require(user, cid, "edit")
                return self.send_json(store.read_json(store.inbox_path(cid), []))
            if sub is None:
                return self.send_json(dict(car, role=role))
        if u.path == "/api/search":
            return self.send_json(search(q.get("q", ""), int(q.get("limit", 60)), ms))
        if u.path == "/api/page":
            pg = manual_page(q.get("m"), q.get("p", 0))
            return self.send_json(pg or {"error": "not found"}, 200 if pg else 404)
        if u.path == "/api/labor":
            return self.send_json(labor(q.get("m"), q.get("p", 0)) or {"rows": []})
        if u.path == "/api/partsinfo":
            return self.send_json(parts_info(q.get("q", ""), manuals=ms))
        if u.path == "/api/unfurl":
            try:
                return self.send_json(unfurl(q.get("url", "")))
            except ValueError as e:
                return self.send_json({"error": str(e)})
            except urllib.error.HTTPError as e:
                return self.send_json({"error": f"the site refused (HTTP {e.code})"})
            except Exception as e:  # network trouble, timeouts …
                return self.send_json({"error": f"couldn't read that page ({type(e).__name__})"})
        if u.path == "/api/link":
            car = self.car_for(user, q["car"]) if q.get("car") else None
            try:
                return self.send_json(link_info(q.get("url", ""), car))
            except ValueError as e:
                return self.send_json({"error": str(e)})
            except urllib.error.HTTPError as e:
                return self.send_json({"error": f"the site refused the lookup (HTTP {e.code}). Fill in the details, or use the clipper."})
            except Exception as e:  # network trouble, timeouts …
                return self.send_json({"error": f"couldn't read that page ({type(e).__name__})"})
        if u.path.startswith("/api/partsgeek/") or u.path == "/api/compare":
            car = self.car_for(user, q.get("car", ""))
            if u.path == "/api/compare":
                return self.send_json(compare(car, q.get("q", "")))
            if u.path == "/api/partsgeek/types":
                return self.send_json(pg_match_types(car, q.get("q", "")))
            if u.path == "/api/partsgeek/list":
                url = q.get("url", "")
                if not url.startswith(pg_base(car) + "/"):
                    return self.send_json({"error": "only this car's PartsGeek catalog is allowed"}, 400)
                return self.send_json({"url": url, "items": ra_cached(url, lambda x: pg_parse_listing(http_get(x), x))})
        if u.path == "/api/vehicle/vin":   # NHTSA VIN decoder -> car details + body / drivetrain for the 3D model
            vin = q.get("vin", "").strip().upper()
            if not re.fullmatch(r"[A-HJ-NPR-Z0-9]{17}", vin):
                return self.send_json({"error": "a VIN has 17 letters and numbers (no I, O or Q)"}, 400)
            try:
                return self.send_json(ra_cached("vin:" + vin, lambda _: vin_decode(vin), ttl=30 * 86400))
            except ValueError as e:
                return self.send_json({"error": str(e)}, 404)
            except Exception as e:
                return self.send_json({"error": f"NHTSA lookup failed ({e.__class__.__name__})"}, 502)
        if u.path.startswith("/api/rockauto/"):
            if u.path == "/api/rockauto/partnum":
                pn = re.sub(r"[^A-Za-z0-9\-]", "", q.get("q", ""))
                url = "https://www.rockauto.com/en/partsearch/?partnum=" + pn
                items = ra_cached(url, lambda x: ra_parse_listing(http_get(x))) if pn else []
                return self.send_json({"url": url, "items": items})
            if u.path == "/api/rockauto/vehicle":
                return self.send_json(ra_find_vehicle(q.get("year", "0"), q.get("make", ""), q.get("model", "")))
            car_url = self.car_for(user, q.get("car", "")).get("rockauto", "")
            if u.path == "/api/rockauto/types":
                return self.send_json(ra_match_types(car_url, q.get("q", "")))
            if u.path == "/api/rockauto/list":
                url = q.get("url", "")
                if not car_url or not url.startswith(car_url + ","):
                    return self.send_json({"error": "only this car's RockAuto catalog is allowed"}, 400)
                return self.send_json({"url": url, "items": ra_cached(url, lambda x: ra_parse_listing(http_get(x)))})
        return self.send_json({"error": "not found"}, 404)

    # ---- POST / PUT / DELETE
    def do_POST(self):
        if self.plain_http():
            return
        u = urllib.parse.urlsplit(self.path)
        if u.path.startswith("/lemon/bundle/"):   # LEMON's download form, answered by the person in the frame
            n = int(self.headers.get("Content-Length", 0))
            if not self.same_origin() or n > 8192:
                return self.send_json({"error": "refused"}, 403)
            form = self.rfile.read(n)
            user = self.guard()
            if not user or user == "public":
                return
            return self.handle_errors(lambda: self.lemon(user, form))
        if u.path == "/api/discord/interactions":   # Discord: a Mark done / Snooze click; checked by its signature, not a session
            n = int(self.headers.get("Content-Length", 0))
            if n < 0 or n > 256 * 1024:
                return self.send_json({"error": "too large"}, 413)
            code, answer = notify.interaction(self.rfile.read(n), self.headers.get("X-Signature-Ed25519", ""),
                                              self.headers.get("X-Signature-Timestamp", ""))
            return self.send_json(answer, code)
        if not self.csrf_ok():
            return
        if u.path in ("/api/auth/login", "/api/auth/setup", "/api/auth/logout", "/api/auth/invite"):
            return self.handle_errors(lambda: self.auth(u.path))
        user = self.guard()
        if not user or user == "public":
            return
        return self.handle_errors(lambda: self.post_api(u, user))

    def auth(self, path):
        if path == "/api/auth/logout":
            store.end_session(self.session_token())
            self.set_cookie("", 0)
            return self.send_json({"ok": True})
        body = self.body_json()
        name, password = store.norm_user(body.get("user")), body.get("password") or ""
        if path == "/api/auth/invite":   # make the account an invite link is for, and sign it in
            key = f"invite:{self.client_ip()}"
            wait = store.throttle_wait(key)
            if wait:
                return self.send_json({"error": f"too many attempts; try again in {wait} s"}, 429)
            try:
                name = store.accept_invite(body.get("token"), name, password, " ".join(str(body.get("display") or "").split())[:40])
            except store.Denied as e:
                if "invite link" in str(e):
                    store.throttle_fail(key)
                raise
            print(f"[auth] account '{name}' created from an invite link", flush=True)
            store.log_login(name, True, self.client_ip(), self.headers.get("User-Agent", ""), "invite")
            self.set_cookie(store.new_session(name, self.headers.get("User-Agent", "")), store.SESSION_DAYS * 86400)
            return self.send_json({"ok": True, "user": name})
        if path == "/api/auth/setup":
            if store.has_users():
                raise store.Denied("setup is already done; sign in instead")
            if not SETUP["code"] or body.get("code", "").strip().upper() != SETUP["code"]:
                print(f"[auth] wrong setup code from {self.client_ip()}", flush=True)
                raise store.Denied("wrong setup code (it's printed in the server log)")
            store.create_user(name, password, admin=True)
            claimed = store.claim_legacy(name)
            SETUP["code"] = None
            print(f"[auth] admin account '{name}' created" + (f"; {claimed} existing car(s) moved into it" if claimed else ""), flush=True)
            store.log_login(name, True, self.client_ip(), self.headers.get("User-Agent", ""), "setup")
            self.set_cookie(store.new_session(name, self.headers.get("User-Agent", "")), store.SESSION_DAYS * 86400)
            return self.send_json({"ok": True, "user": name, "claimed": claimed})
        # login
        keys = [f"ip:{self.client_ip()}", f"user:{name}"]
        # the per-name limit stops a slow guess from many addresses; it doesn't apply where this account signed in before,
        # so somebody guessing a friend's password can't lock that friend out of their own place
        known = store.known_ip(name, self.client_ip())
        wait = max(store.throttle_wait(k) for k in (keys[:1] if known else keys))
        if wait:
            return self.send_json({"error": f"too many attempts; try again in {wait} s"}, 429)
        if not store.verify(name, password):
            for k in keys:
                store.throttle_fail(k)
            print(f"[auth] failed sign-in for '{name}' from {self.client_ip()}", flush=True)
            store.log_login(name, False, self.client_ip(), self.headers.get("User-Agent", ""))
            return self.send_json({"error": "wrong user name or password"}, 401)
        for k in keys:
            store.throttle_ok(k)
        store.log_login(name, True, self.client_ip(), self.headers.get("User-Agent", ""))
        self.set_cookie(store.new_session(name, self.headers.get("User-Agent", "")), store.SESSION_DAYS * 86400)
        return self.send_json({"ok": True, "user": name})

    def post_api(self, u, user):
        m = FILE_RE.fullmatch(u.path)
        if m and not m.group(2):   # raw bytes of a photo / PDF; ?name= is the original file name
            name = dict(urllib.parse.parse_qsl(u.query)).get("name", "")
            return self.send_json(store.save_file(user, m.group(1), name, self.rfile, int(self.headers.get("Content-Length", 0))))
        if u.path == "/api/cars/import":   # raw zip from Hand over (request 54) → a new car of yours
            return self.import_car(user)
        body = self.body_json()
        m = re.fullmatch(r"/api/cars/([a-z0-9][a-z0-9_-]{0,40})/export", u.path)
        if m:   # { kinds, people, record } → the car as a zip for its next owner (request 54; edit access)
            b = body if isinstance(body, dict) else {}
            kinds = [k for k in b.get("kinds") or [] if k in carshare.KINDS] if isinstance(b.get("kinds"), list) else None
            f, size, name = carshare.export_zip(user, m.group(1), kinds, bool(b.get("people")), str(b.get("record") or "")[:20_000_000])
            with f:
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Length", str(size))
                self.send_header("Content-Disposition", f'attachment; filename="{name}"')
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                while True:
                    chunk = f.read(1 << 20)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
            return
        if u.path == "/api/calendar":   # make your calendar link (a new one: the old link stops working)
            calfeed.make(user)
            return self.send_json(calfeed.view(user, self.origin()))
        if u.path == "/api/tracking/refresh":   # { car } → ask the carriers / Ship24 again about the car's packages now
            return self.send_json(track.view(user, str((body or {}).get("car") or "") if isinstance(body, dict) else "", force=True))
        if u.path == "/api/notify/test":   # send yourself a test reminder
            return self.send_json(notify.test(user))
        if u.path == "/api/notify/example":   # { car, item, draft? } → what that item's reminder looks like (request 43)
            b = body if isinstance(body, dict) else {}
            return self.send_json(notify.example(user, str(b.get("car") or ""), b))
        if u.path == "/api/admin/notify/patch":   # post the patch notes that haven't gone to #peeg_patches yet
            self.need_admin(user)
            n = notify.post_patches(force=True)
            return self.send_json({"posted": n, **notify.admin_view(self.origin())})
        if u.path == "/api/admin/notify/run":   # check everyone's maintenance now (ignores the hours)
            self.need_admin(user)
            return self.send_json(notify.run())
        if u.path == "/api/admin/notify/check":   # is the bot token good, can it see the channel?
            self.need_admin(user)
            return self.send_json(notify.admin_check())
        if u.path == "/api/admin/backups":   # back up now (in the background; poll GET for `running`)
            self.need_admin(user)
            if not backup.STATE["running"]:
                backup.STATE["running"] = True
                threading.Thread(target=lambda: _quiet(backup.make), daemon=True).start()
            return self.send_json(dict(backup.status(), running=True))
        if u.path == "/api/admin/invites":   # { roles, days, note } -> the link (shown once)
            self.need_admin(user)
            token, inv = store.create_invite(user, body.get("roles"), body.get("days", store.INVITE_DAYS), body.get("note", ""))
            return self.send_json({"invite": inv, "link": "/login.html?invite=" + token})
        if u.path == "/api/admin/roles":
            self.need_admin(user)
            rid = store.save_role(None, body.get("name"), body.get("perms"))
            return self.send_json({"ok": True, "id": rid})
        if u.path == "/api/admin/groups":   # { name, members, roles, owner? }
            self.need_admin(user)
            return self.send_json(store.admin_save_group(None, body))
        if u.path == "/api/manuals/uploads":
            self.need(user, "manuals.upload")
            return self.send_json(job_view(new_upload(user, body.get("name"), body.get("size"), body.get("auto"))))
        m = re.fullmatch(r"/api/manuals/uploads/([0-9a-f]{12})/install", u.path)
        if m:
            self.need(user, "manuals.upload")
            job = upload_job(user, m.group(1))
            if job["state"] != "ready":
                raise ValueError("this upload isn't ready to install")
            key = str(body.get("key") or job["suggest"]["key"]).strip().lower()
            if not add_manual.KEY_RE.fullmatch(key):
                raise ValueError("id must be 2-24 characters of a-z 0-9 _ -")
            if add_manual.is_installed(key):   # installing over it throws the old copy away: that's removing
                self.need(user, "manuals.remove")
            label = " ".join(str(body.get("label") or job["suggest"]["label"]).split())[:80]
            short = " ".join(str(body.get("short") or job["suggest"]["short"]).split())[:12]
            job.update(state="queued", msg="Waiting for another install to finish…", key=key, label=label)
            threading.Thread(target=run_install, args=(job, key, label, short), daemon=True).start()
            return self.send_json(job_view(job))
        if u.path == "/api/auth/password":
            key = f"password:{user}"   # a borrowed session mustn't be a way to guess the password
            wait = store.throttle_wait(key)
            if wait:
                return self.send_json({"error": f"too many attempts; try again in {wait} s"}, 429)
            if not store.verify(user, body.get("old", "")):
                store.throttle_fail(key)
                raise store.Denied("current password is wrong")
            store.throttle_ok(key)
            store.set_password(user, body.get("new", ""))
            self.set_cookie(store.new_session(user, self.headers.get("User-Agent", "")), store.SESSION_DAYS * 86400)
            return self.send_json({"ok": True})
        if u.path == "/api/admin/users":
            if not store.is_admin(user):
                raise store.Denied("admins only")
            name = store.create_user(body.get("user"), body.get("password", ""), admin=bool(body.get("admin")), display=body.get("display", ""))
            if body.get("roles"):
                store.set_roles(name, body["roles"])
            print(f"[auth] '{user}' created account '{name}'", flush=True)
            return self.send_json({"ok": True, "user": name})
        if u.path == "/api/cars":
            return self.send_json(store.create_car(user, body))
        if u.path == "/api/fun/claim":   # +100 funnybucks, once an hour
            self.need(user, "fun.blackjack")
            return self.send_json(fun.claim(user))
        if u.path == "/api/fun/blackjack":   # { action: deal | hit | stand | double | split, bet? }
            self.need(user, "fun.blackjack")
            return self.send_json(fun.act(user, str(body.get("action", "")), body.get("bet")))
        if u.path == "/api/groups":   # { name, members } → the new group; admins only since locations (owner request 40)
            self.need_admin(user)
            return self.send_json(store.create_group(user, body.get("name"), body.get("members")))
        m = re.fullmatch(r"/api/storerun/([a-z0-9][a-z0-9_-]{0,40})/([A-Za-z0-9_.:-]{1,80})", u.path)
        if m:   # store run: { have, price?, date?, buyer? } on a car that isn't open in the browser (request 57)
            try:
                return self.send_json(overview.tick(user, m.group(1), m.group(2), body if isinstance(body, dict) else {}))
            except KeyError:
                return self.send_json({"error": "that item isn't on the list any more"}, 404)
        if u.path == "/api/locations":   # { name, kind, members, owned } → the new location
            return self.send_json(locations.create(user, body))
        m = CAR_RE.fullmatch(u.path)
        if m and m.group(2) == "inbox":   # browser clipper: append; the app merges it into the shopping list
            cid = m.group(1)
            store.require(user, cid, "edit")
            item = {k: str(body.get(k, ""))[:2000] for k in ("name", "url", "price", "img", "source", "kind", "part", "notes", "pn")}
            item["url"], item["img"] = store.safe_link(item["url"]), store.safe_link(item["img"])
            item["id"] = uuid.uuid4().hex[:12]
            inbox = store.read_json(store.inbox_path(cid), [])
            inbox.append(item)
            store.write_json(store.inbox_path(cid), inbox)
            return self.send_json({"ok": True})
        if m and m.group(2) == "leave":
            store.leave_car(user, m.group(1))
            return self.send_json(store.cars_for(user))
        return self.send_json({"error": "not found"}, 404)

    def do_PUT(self):
        if self.plain_http() or not self.csrf_ok():
            return
        user = self.guard()
        if not user or user == "public":
            return
        u = urllib.parse.urlsplit(self.path)
        return self.handle_errors(lambda: self.put_api(u, user))

    def put_api(self, u, user):
        m = re.fullmatch(r"/api/manuals/uploads/([0-9a-f]{12})", u.path)
        if m:   # raw chunk of a manual zip, not JSON
            self.need(user, "manuals.upload")
            offset = int(dict(urllib.parse.parse_qsl(u.query)).get("offset", -1))
            return self.receive_chunk(upload_job(user, m.group(1)), offset)
        body = self.body_json()
        if u.path == "/api/calendar":   # { kinds?, cars? } what goes in your calendar feed
            try:
                calfeed.save(user, body if isinstance(body, dict) else {})
            except ValueError as e:
                return self.send_json({"error": str(e)}, 400)
            return self.send_json(calfeed.view(user, self.origin()))
        if u.path == "/api/tracking/key":   # { key } → link your own Ship24 account (checked with Ship24, stored sealed)
            return self.send_json(track.set_key(user, (body or {}).get("key") if isinstance(body, dict) else ""))
        m = re.fullmatch(r"/api/admin/roles/([0-9a-z_-]{1,40})", u.path)
        if m:
            self.need_admin(user)
            store.save_role(m.group(1), body.get("name"), body.get("perms"))
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/admin/groups/([0-9a-f]{10})", u.path)
        if m:
            self.need_admin(user)
            return self.send_json(store.admin_save_group(m.group(1), body if isinstance(body, dict) else {}))
        if u.path == "/api/notify":   # { mode: off | dm | thread, fuel, fuelCars }
            return self.send_json(notify.save_me(user, body))
        if u.path == "/api/notify/watch":   # { car, item, on, draft? } | { car, all } (request 43)
            b = body if isinstance(body, dict) else {}
            return self.send_json(notify.set_watch(user, str(b.get("car") or ""), b))
        if u.path == "/api/notify/shared":   # { car, on } → the car's shared reminder thread (request 44)
            b = body if isinstance(body, dict) else {}
            return self.send_json(notify.set_shared(user, str(b.get("car") or ""), bool(b.get("on"))))
        if u.path == "/api/admin/notify":   # { channel, base }
            self.need_admin(user)
            return self.send_json(notify.admin_save(body, self.origin()))
        if u.path == "/api/admin/tracking":   # { src: ups|fedex, id, secret, test } → checked with the carrier, then kept sealed
            self.need_admin(user)
            b = body if isinstance(body, dict) else {}
            return self.send_json(track.admin_set(str(b.get("src") or ""), b, user))
        if u.path == "/api/admin/site":   # { operator, contact, location, updated }
            self.need_admin(user)
            return self.send_json(store.save_site(body if isinstance(body, dict) else {}))
        if u.path == "/api/toolbox":   # { rev, doc } → { rev, merged }, like a workspace
            rev, merged = store.put_toolbox(user, body.get("doc") or {}, body.get("rev"))
            return self.send_json({"ok": True, "rev": rev, "merged": merged})
        m = re.fullmatch(r"/api/toolbox/co/([a-z0-9][a-z0-9_.-]{1,31})/([A-Za-z0-9_.:-]{1,80})", u.path)
        if m:   # a co-owner edits (or leaves) a tool kept in someone else's toolbox
            return self.send_json(store.co_update_tool(user, m.group(1), m.group(2), body.get("fields") or {}, bool(body.get("leave"))))
        m = re.fullmatch(r"/api/locations/parts/([a-z0-9][a-z0-9_-]{0,40})/([A-Za-z0-9_.:-]{1,80})", u.path)
        if m:   # move a spare part: { place?, bin?, fitted?, fits? }
            return self.send_json(locations.patch_part(user, m.group(1), m.group(2), body))
        m = re.fullmatch(r"/api/locations/tool/([a-z0-9][a-z0-9_.-]{1,31})/([A-Za-z0-9_.:-]{1,80})", u.path)
        if m:   # move someone else's tool: { loc?, bin? }
            return self.send_json(locations.place_tool(user, m.group(1), m.group(2), body))
        m = re.fullmatch(r"/api/locations/([0-9a-f]{10})", u.path)
        if m:   # { name?, kind?, bins?, members?, owner? } or { leave: true } → { location } (null once it's gone)
            return self.send_json({"location": locations.update(user, m.group(1), body)})
        m = re.fullmatch(r"/api/groups/([0-9a-f]{10})", u.path)
        if m:   # { name?, members? } or { leave: true } → the group (null once it's empty); admins only (owner request 40)
            self.need_admin(user)
            return self.send_json({"group": store.update_group(user, m.group(1), body if isinstance(body, dict) else {})})
        if u.path == "/api/garage":   # car order + last open car
            g = store.garage(user)
            if "active" in body:
                g["active"] = body["active"]
            if isinstance(body.get("order"), list):
                g["order"] = [str(x) for x in body["order"]][:500]
            store.save_garage(user, g)
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/admin/users/([a-z0-9][a-z0-9_.-]{1,31})", u.path)
        if m:
            if not store.is_admin(user):
                raise store.Denied("admins only")
            if body.get("password"):
                store.set_password(m.group(1), body["password"])
            if "admin" in body:
                store.set_admin(m.group(1), bool(body["admin"]))
            if isinstance(body.get("roles"), list):
                store.set_roles(m.group(1), body["roles"])
            return self.send_json({"ok": True})
        m = CAR_RE.fullmatch(u.path)
        if m:
            cid, sub = m.group(1), m.group(2)
            if sub is None:
                return self.send_json(store.update_car(user, cid, body))
            if sub == "shares":
                return self.send_json(store.set_shares(user, cid, body.get("shares", [])))
            if sub == "workspace":
                rev, merged = store.put_workspace(user, cid, body.get("doc") or {}, body.get("rev"))
                return self.send_json({"ok": True, "rev": rev, "merged": merged})
        return self.send_json({"error": "not found"}, 404)

    def do_DELETE(self):
        if self.plain_http() or not self.csrf_ok():
            return
        user = self.guard()
        if not user or user == "public":
            return
        u = urllib.parse.urlsplit(self.path)
        return self.handle_errors(lambda: self.delete_api(u, user))

    def delete_api(self, u, user):
        if u.path == "/api/admin/tracking":   # ?src=ups|fedex → forget the site's keys for it
            self.need_admin(user)
            return self.send_json(track.admin_drop(urllib.parse.parse_qs(u.query).get("src", [""])[0]))
        if u.path == "/api/tracking/key":   # unlink your Ship24 key
            return self.send_json(track.drop_key(user))
        if u.path == "/api/calendar":   # turn your calendar feed off (the link stops working)
            calfeed.forget(user)
            return self.send_json(calfeed.view(user, self.origin()))
        if u.path == "/api/notify/link":   # unlink your Discord account
            notify.unlink(user)
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/locations/([0-9a-f]{10})", u.path)
        if m:
            locations.delete(user, m.group(1))
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/groups/([0-9a-f]{10})", u.path)
        if m:
            self.need_admin(user)
            store.delete_group(user, m.group(1))
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/admin/invites/([0-9a-f]{10})", u.path)
        if m:
            self.need_admin(user)
            store.revoke_invite(m.group(1))
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/admin/roles/([0-9a-z_-]{1,40})", u.path)
        if m:
            self.need_admin(user)
            store.delete_role(m.group(1))
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/manuals/uploads/([0-9a-f]{12})", u.path)
        if m:   # cancel an upload / dismiss a finished one
            self.need(user, "manuals.upload")
            job = upload_job(user, m.group(1))
            if job["state"] in ("queued", "installing", "checking"):
                raise ValueError("it's being installed; wait for it to finish")
            job["state"] = "cancelled"
            drop_file(job)
            UPLOADS.pop(job["id"], None)
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/manuals/([a-z0-9][a-z0-9_-]{1,23})", u.path)
        if m:
            self.need(user, "manuals.remove")
            if not _install_lock.acquire(blocking=False):
                raise ValueError("a manual is being installed; try again when it's done")
            try:
                add_manual.remove_manual(m.group(1))
            finally:
                _install_lock.release()
            print(f"[manuals] '{user}' removed manual '{m.group(1)}'", flush=True)
            return self.send_json({"ok": True})
        m = re.fullmatch(r"/api/admin/users/([a-z0-9][a-z0-9_.-]{1,31})", u.path)
        if m:
            if not store.is_admin(user):
                raise store.Denied("admins only")
            store.delete_user(m.group(1), user)
            notify.forget(m.group(1))
            calfeed.forget(m.group(1))
            store.forget_presence(m.group(1))
            print(f"[auth] '{user}' deleted account '{m.group(1)}'", flush=True)
            return self.send_json({"ok": True})
        m = FILE_RE.fullmatch(u.path)
        if m and m.group(2):
            return self.send_json({"ok": store.delete_file(user, m.group(1), m.group(2))})
        m = CAR_RE.fullmatch(u.path)
        if m and m.group(2) == "inbox":
            store.require(user, m.group(1), "edit")
            ids = set(dict(urllib.parse.parse_qsl(u.query)).get("ids", "").split(","))
            path = store.inbox_path(m.group(1))
            store.write_json(path, [i for i in store.read_json(path, []) if i.get("id") not in ids])
            return self.send_json({"ok": True})
        if m and m.group(2) is None:   # the folder is moved to removed-cars/, not deleted
            store.remove_car(user, m.group(1))
            return self.send_json(store.cars_for(user))
        return self.send_json({"error": "not found"}, 404)


def _quiet(fn):
    try:
        fn()
    except Exception as e:
        print(f"[backup] failed: {e}", flush=True)


def main():
    try:
        os.makedirs(DATA, exist_ok=True)
        probe = os.path.join(DATA, ".write-test")
        with open(probe, "w") as f:
            f.write("ok")
        os.remove(probe)
    except OSError as e:
        uid = os.getuid() if hasattr(os, "getuid") else "?"
        print(f"The data folder {DATA} isn't writable ({e}).", flush=True)
        print(f"Give it to user id {uid}, or set `user:` in docker-compose.yml to the folder owner's uid:gid.", flush=True)
        sys.exit(1)
    seed_data()
    migrate_files()
    shutil.rmtree(UPLOAD_DIR, ignore_errors=True)   # half-finished uploads from before a restart
    if not manuals_writable():
        print(f"Note: the manuals folder {MANUALS} is read-only, so manual uploads from the app won't work.", flush=True)
    if not os.path.exists(os.path.join(DATA, "manual.db")):
        if any(os.path.isdir(d) for d in manual_dirs().values()):
            print("Search index not found - building it (about 30 s per manual)...", flush=True)
            import subprocess
            subprocess.check_call([sys.executable, os.path.join(ROOT, "tools", "build_index.py")])
        else:
            print(f"No manuals found in {MANUALS} - the app runs without manual content until you add them.", flush=True)
    if not store.has_users():
        au, ap = os.environ.get("GARAGE_ADMIN_USER"), os.environ.get("GARAGE_ADMIN_PASSWORD")
        if au and ap:
            store.create_user(au, ap, admin=True)
            n = store.claim_legacy(au)
            print(f"Created admin account '{store.norm_user(au)}' from GARAGE_ADMIN_USER" + (f"; moved {n} existing car(s) into it" if n else ""), flush=True)
        else:
            SETUP["code"] = setup_code()
            print("=" * 64, flush=True)
            print(f"  First-time setup: open the site and enter this setup code: {SETUP['code']}", flush=True)
            print("=" * 64, flush=True)
    try:
        if locations.migrate():   # once: people / group sharing → locations (owner request 40)
            print("Moved tool and part sharing into locations (data/locations.json).", flush=True)
    except Exception as e:   # a conversion problem must not keep the site down; it's tried again on the next start
        print(f"[locations] converting the old sharing failed, will retry on the next start: {e!r}", flush=True)
    ThreadingHTTPServer.allow_reuse_address = False  # on Windows, True lets two servers share a port silently
    ThreadingHTTPServer.daemon_threads = True
    try:
        srv = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError:
        print(f"Port {PORT} is already in use - the Garage is probably already running in another window.")
        print(f"Close that window first, or open http://localhost:{PORT}")
        return
    backup.start()
    libs.warm()
    notify.start()
    track.start()
    print(f"Garage running at http://{'localhost' if HOST in ('127.0.0.1', '0.0.0.0') else HOST}:{PORT}  (data: {DATA})", flush=True)
    # Docker stops the container with SIGTERM: stop taking requests, let a save that's being written finish, then exit at once
    # (without this, Docker waited its 10 s timeout and killed python, so every update took the site down that much longer).
    def stop(signum, frame):
        threading.Thread(target=srv.shutdown, daemon=True).start()
    signal.signal(signal.SIGTERM, stop)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    srv.server_close()
    if store._lock.acquire(timeout=5):   # writes happen under this lock: wait for the one in progress
        store._lock.release()
    store.flush_presence()
    print("Peeg stopped.", flush=True)


if __name__ == "__main__":
    main()
