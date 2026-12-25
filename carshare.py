"""Hand a car to its next owner (request 54): export a car as a zip, and import such a zip as a new car.

The zip (made by `export_zip`, for people who can edit the car):
  record.html     the printable service record (made by the browser, ui/records.js), pictures pointing at files/
  peeg-car.json   { format: "peeg-car", version: 1, exported, car: {the car's details}, workspace: {the chosen collections},
                    files: { id: { name, type, size } } }
  files/<id>.<ext> the photos / PDFs those collections use (receipts, report scans, photos, pictures in notes)
  README.txt      what it is and how to open it
People's names (who bought / paid / added what) are taken out unless the person exporting keeps them; places in someone's
toolbox (locations, bins, toolbox tools) always go, they mean nothing on another account.

`import_zip` makes a new car for the person from such a zip (any Peeg): the car's details, the collections, the files (checked
like an upload: photos and PDFs only, 40 MB each), note pictures pointed at the new car.
"""
import json
import os
import re
import tempfile
import zipfile
import zlib

import store

FORMAT = "peeg-car"
VERSION = 1
KINDS = ("history", "schedule", "notes", "checklists", "projects", "shopping", "fuel", "photos", "glovebox", "quotes", "orders", "wear")
DEFAULT_KINDS = ("history", "schedule", "notes", "checklists", "projects", "shopping", "fuel", "photos", "wear")
CAR_KEEP = ("name", "nickname", "year", "make", "model", "trim", "engine", "trans", "vin", "mileage", "template", "body", "shape",
            "paint", "specs", "torque", "wearLimits", "recalls", "pjCols", "rockauto", "partsgeek")
PEOPLE = ("buyer", "by", "owners", "updatedBy", "user", "usedBy")
PLACES = ("place", "bin", "loc", "shelf")
JSON_MAX = 60 * 1024 * 1024
ZIP_MAX = 2 * 1024 * 1024 * 1024
FILES_MAX = 4000
NOTE_FILE_RE = re.compile(r"/api/cars/[a-z0-9][a-z0-9_-]{0,40}/files/")
HEX_RE = re.compile(r"\b[0-9a-f]{16}\b")


def _strip(x, people):
    if isinstance(x, list):
        return [_strip(v, people) for v in x]
    if not isinstance(x, dict):
        return x
    out = {}
    for k, v in x.items():
        if k in PLACES or (not people and k in PEOPLE):
            continue
        out[k] = _strip(v, people)
    return out


def _subset(ws, kinds, people):
    out = {}
    for k in kinds:
        recs = [r for r in ws.get(k) or [] if isinstance(r, dict)]
        if k == "photos":   # only photos of things that go along
            recs = [r for r in recs if (r.get("note") and "notes" in kinds) or (r.get("checklist") and "checklists" in kinds)
                    or (r.get("glove") and "glovebox" in kinds) or (r.get("project") and "projects" in kinds)
                    or not (r.get("note") or r.get("checklist") or r.get("glove") or r.get("project"))]
        if k == "projects":
            recs = [{kk: vv for kk, vv in r.items() if kk != "tools"} for r in recs]   # tools in someone's toolbox
        out[k] = _strip(recs, people)
    # links to records that didn't come along are harmless (the app skips them), so they stay
    return out


def export_zip(user, car_id, kinds=None, people=False, record_html=""):
    """(file object at 0, size, file name) of the car's zip; needs edit access"""
    car, _ = store.require(user, car_id, "edit")
    kinds = [k for k in KINDS if k in (kinds or DEFAULT_KINDS)]
    ws = store.get_workspace(car_id)
    doc = _subset(ws, kinds, bool(people))
    text = json.dumps(doc, ensure_ascii=False)
    idx = store._files_index(car_id)
    used = sorted({f for f in HEX_RE.findall(text) if f in idx and idx[f].get("type") in store.FILE_TYPES})[:FILES_MAX]
    info = {"format": FORMAT, "version": VERSION, "exported": store.now(), "car": {k: car[k] for k in CAR_KEEP if k in car},
            "kinds": kinds, "workspace": doc,
            "files": {f: {"name": idx[f].get("name") or f, "type": idx[f]["type"], "size": idx[f].get("size")} for f in used}}
    out = tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024)
    ext = lambda f: store.FILE_TYPES[idx[f]["type"]]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("peeg-car.json", json.dumps(info, ensure_ascii=False, indent=1))
        html = NOTE_FILE_RE.sub("files/", str(record_html or ""))
        for f in used:   # the record's pictures: /api/cars/<car>/files/<id> → files/<id>.<ext>
            html = html.replace(f"files/{f}\"", f"files/{f}{ext(f)}\"")
        if html:
            z.writestr("record.html", html)
        z.writestr("README.txt", README.format(name=car.get("name") or car_id, kinds=", ".join(kinds), n=len(used)))
        d = store.files_dir(car_id)
        for f in used:
            path = os.path.join(d, f + ext(f))
            if os.path.exists(path):
                z.write(path, f"files/{f}{ext(f)}", compress_type=zipfile.ZIP_STORED)   # photos / PDFs are packed already
    size = out.tell()
    out.seek(0)
    slug = re.sub(r"[^A-Za-z0-9]+", "-", str(car.get("name") or car_id)).strip("-")[:60] or "car"
    return out, size, f"{slug}-peeg.zip"


README = """{name}: exported from Peeg

record.html     the service record: open it in a browser (print it or save it as a PDF from there)
peeg-car.json   everything else ({kinds}) for another Peeg: Garage > Import a car from a Peeg zip
files/          {n} photos, receipts and scanned reports
"""


def import_zip(user, path):
    """a new car for `user` from a zip made by export_zip → the car (with role); a bad zip leaves nothing behind"""
    made = []
    try:
        return _import_zip(user, path, made)
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError) as e:   # RuntimeError: encrypted, or nested too deep
        _undo(user, made)
        raise ValueError("that zip is damaged") from e
    except Exception:
        _undo(user, made)
        raise


def _undo(user, made):
    for cid in made:
        store.forget_new_car(user, cid)


def _import_zip(user, path, made):
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ValueError("that isn't a zip file")
    with z:
        infos = z.infolist()
        if len(infos) > FILES_MAX + 10 or sum(i.file_size for i in infos) > ZIP_MAX:
            raise ValueError("that zip is too big")
        try:
            meta = z.getinfo("peeg-car.json")
        except KeyError:
            raise ValueError("that zip wasn't made by Peeg's Hand over (no peeg-car.json in it)")
        if meta.file_size > JSON_MAX:
            raise ValueError("that zip is too big")
        try:
            info = json.loads(z.read(meta).decode("utf-8"))
        except (ValueError, UnicodeDecodeError, RecursionError):
            raise ValueError("peeg-car.json in that zip can't be read")
        if store.too_deep(info):
            raise ValueError("peeg-car.json in that zip can't be read")
        if not isinstance(info, dict) or info.get("format") != FORMAT:
            raise ValueError("that zip wasn't made by Peeg's Hand over")
        if not isinstance(info.get("version"), int) or info["version"] > VERSION:
            raise ValueError("that zip was made by a newer Peeg: update this one first")
        src = info.get("car") if isinstance(info.get("car"), dict) else {}
        fields = {k: src[k] for k in CAR_KEEP if k in src}
        if not str(fields.get("name") or "").strip():
            fields["name"] = " ".join(str(fields.get(k) or "") for k in ("year", "make", "model")).strip() or "Imported car"
        car = store.create_car(user, fields)
        cid = car["id"]
        made.append(cid)
        # files first, so the workspace never points at something missing
        d = store.files_dir(cid)
        os.makedirs(d, exist_ok=True)
        files = info.get("files") if isinstance(info.get("files"), dict) else {}
        idx, names = {}, {i.filename: i for i in infos}
        for fid, f in list(files.items())[:FILES_MAX]:
            if not store.FILE_ID_RE.fullmatch(str(fid)) or not isinstance(f, dict) or f.get("type") not in store.FILE_TYPES:
                continue
            zi = names.get(f"files/{fid}{store.FILE_TYPES[f['type']]}")
            if not zi or zi.file_size <= 0 or zi.file_size > store.FILE_MAX:
                continue
            data = z.read(zi)
            typ = store.sniff_type(data[:16])
            if not typ:
                continue
            with open(os.path.join(d, fid + store.FILE_TYPES[typ]), "wb") as out:
                out.write(data)
            idx[fid] = {"id": fid, "name": re.sub(r"[\x00-\x1f/\\]+", " ", str(f.get("name") or fid))[:200], "type": typ,
                        "size": len(data), "created": store.now(), "by": store.norm_user(user)}
        if idx:
            with store._lock:
                store.write_json(os.path.join(d, "index.json"), idx, backup=False)
        wsin = info.get("workspace") if isinstance(info.get("workspace"), dict) else {}
        doc = {}
        for k in KINDS:
            recs = [r for r in (wsin[k] if isinstance(wsin.get(k), list) else []) if isinstance(r, dict) and isinstance(r.get("id"), str)]
            if k == "notes":
                for r in recs:
                    if isinstance(r.get("body"), str):
                        r["body"] = NOTE_FILE_RE.sub(f"/api/cars/{cid}/files/", r["body"])
            if recs:
                doc[k] = _strip(recs, True)
        if doc:
            store.put_workspace(user, cid, doc, 0)
    return dict(store.load_car(cid), role="owner")


def counts(car_id):
    ws = store.get_workspace(car_id)
    return {k: len([r for r in ws.get(k) or [] if isinstance(r, dict)]) for k in KINDS}

