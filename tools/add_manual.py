"""
Add a LEMON manual (zip or extracted folder) to the garage.

Usually you upload the zip in the app instead (Garage menu > Manuals…). From a terminal:

    python tools/add_manual.py "C:/Users/me/Downloads/LEMON 2006 Honda Civic EX.zip" --key civic06 --label "2006 Civic EX" --short Civic

Many at once (several zips, or a folder of them): names come from each manual's own folder name, manuals that are already
installed are skipped (--replace installs them again):

    python tools/add_manual.py "C:/Users/me/Downloads/LEMON Audi"            # every .zip in that folder
    python tools/add_manual.py a.zip b.zip c.zip

It extracts into <manuals folder>/<key>/ (GARAGE_MANUALS, default ./manuals), finds the manual's sections from its index.html,
registers it in data/manuals.json and indexes it for search. Then pick it in the
car's settings (Car > Manuals) in the app.
"""
import argparse
import html
import json
import os
import re
import shutil
import sys
import threading
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build_index  # noqa: E402

KEY_RE = re.compile(r"[a-z0-9][a-z0-9_-]{1,23}")
MAX_UNZIPPED = 4 * 1024 ** 3      # refuse zips that expand to more than 4 GB
_reg_lock = threading.Lock()


def configure(data_dir, manuals_dir):
    """Point this module and the indexer at the server's folders."""
    build_index.DATA = data_dir
    build_index.MANUALS = manuals_dir
    build_index.REGISTRY = os.path.join(data_dir, "manuals.json")


def registry_path():
    return build_index.REGISTRY


def read_registry():
    try:
        with open(registry_path(), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def write_registry(reg):
    tmp = registry_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(reg, f, indent=2)
    os.replace(tmp, registry_path())


def find_manual_dir(base):
    for dirpath, dirnames, filenames in os.walk(base):
        if "index.html" in filenames and "pages" in dirnames:
            return dirpath
    return None


def detect_roots_html(raw):
    links = re.findall(r"""<a href=['"]pages/(\d+)\.html['"]>(.*?)</a>(.*?)(?=<li|</ul>)""", raw, re.S)
    roots, single = [], None
    for pid, text, after in links:
        text = html.unescape(re.sub(r"<[^>]+>", "", text)).strip()
        if "all links on one page" in text.lower():
            single = pid
            continue
        roots.append([pid, text])
    # prefer the single-page tree for "Repair and Diagnosis" when the manual offers one
    if single:
        roots = [[single, r[1]] if r[1].lower().startswith("repair and diagnosis") else r for r in roots]
    return roots


def detect_roots(manual_dir):
    with open(os.path.join(manual_dir, "index.html"), encoding="utf-8", errors="ignore") as f:
        return detect_roots_html(f.read())


def _safe_member(name):
    n = name.replace("\\", "/")
    return not (n.startswith("/") or re.match(r"^[A-Za-z]:", n) or ".." in n.split("/"))


def inspect_zip(path):
    """Finds the LEMON manual inside a zip without extracting it.
    Returns {"dir": folder inside the zip ("" = top level), "name": the manual's name, "roots": [[page, label], ...]}."""
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ValueError("that file isn't a zip")
    with z:
        infos = z.infolist()
        if sum(i.file_size for i in infos) > MAX_UNZIPPED:
            raise ValueError("the zip is too big once unpacked")
        bad = [i.filename for i in infos if not _safe_member(i.filename)]
        if bad:
            raise ValueError("the zip contains unsafe paths, e.g. " + bad[0])
        names = {i.filename.replace("\\", "/"): i.filename for i in infos}
        page_dirs = set()
        for n in names:
            parts = n.split("/")
            if len(parts) >= 2 and parts[-2] == "pages" and parts[-1].endswith(".html"):
                page_dirs.add("/".join(parts[:-2]))
        found = sorted((n[:-len("index.html")].rstrip("/") for n in names
                        if (n == "index.html" or n.endswith("/index.html")) and n[:-len("index.html")].rstrip("/") in page_dirs),
                       key=lambda d: d.count("/"))
        if not found:
            raise ValueError("couldn't find a LEMON manual in the zip (a folder with index.html and pages/)")
        d = found[0]
        raw = z.read(names[(d + "/" if d else "") + "index.html"]).decode("utf-8", "ignore")
    roots = detect_roots_html(raw)
    if not roots:
        raise ValueError("couldn't read the manual's sections from its index.html")
    name = d.rsplit("/", 1)[-1] if d else os.path.splitext(os.path.basename(path))[0]
    name = re.sub(r"^LEMON\s+", "", name, flags=re.I).strip() or "Manual"
    return {"dir": d, "name": name, "roots": roots}


def is_installed(key, reg=None):
    """The manual is registered and its files are there (the Fleetwood entries ship registered but not installed)."""
    e = (reg or read_registry()).get(key)
    return bool(e) and os.path.isdir(build_index.manual_dir(e.get("dir", "")))


def suggest(info, taken=()):
    """Key / label / badge for a manual found by inspect_zip. If the registry already has a manual with the same
    folder name (e.g. the Fleetwood manuals listed but not installed yet), reuse that entry so cars keep their link.
    `taken` = keys other uploads in the same batch are about to use, so two new manuals never get the same key."""
    reg = read_registry()
    for k, v in reg.items():
        if v.get("dir", "").replace("\\", "/").rstrip("/").rsplit("/", 1)[-1].lower() == info["name"].lower() or \
                (info["dir"] and v.get("dir", "").replace("\\", "/").rstrip("/").rsplit("/", 1)[-1] == info["dir"].rsplit("/", 1)[-1]):
            return {"key": k, "label": v.get("label", info["name"]), "short": v.get("short", k), "existing": True}
    words = info["name"].split()
    rest = [w for w in words if not re.fullmatch(r"(19|20)\d\d", w)]
    short = (rest[1] if len(rest) > 1 else rest[0] if rest else "Manual")[:12]
    base = re.sub(r"[^a-z0-9]+", "-", info["name"].lower()).strip("-")[:20].strip("-") or "manual"
    if len(base) < 2:
        base = "manual"
    key, n = base, 2
    while key in reg or key in taken:
        key, n = f"{base}-{n}", n + 1
    return {"key": key, "label": info["name"], "short": short, "existing": False}


def register(key, label, short, rel_dir, roots):
    with _reg_lock:
        reg = read_registry()
        reg[key] = {"dir": rel_dir, "label": label, "short": short or key, "roots": roots}
        write_registry(reg)


def install_zip(zip_path, key, label, short, log=print):
    """Extracts a LEMON zip into <manuals>/<key>/ (replacing an older copy), registers it and indexes it."""
    if not KEY_RE.fullmatch(key or ""):
        raise ValueError("key must be 2-24 characters of a-z 0-9 _ -")
    info = inspect_zip(zip_path)
    manuals = build_index.MANUALS
    os.makedirs(manuals, exist_ok=True)
    dest = os.path.join(manuals, key)
    incoming, old = dest + ".incoming", dest + ".old"
    for d in (incoming, old):
        shutil.rmtree(d, ignore_errors=True)
    log("Unpacking…")
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(incoming)
    if os.path.exists(dest):
        os.replace(dest, old)
    os.replace(incoming, dest)
    shutil.rmtree(old, ignore_errors=True)
    rel = key + ("/" + info["dir"] if info["dir"] else "")
    register(key, label.strip() or info["name"], (short or "").strip() or key, rel, info["roots"])
    log("Indexing pages for search…")
    build_index.main([key], log=log)
    return info


def remove_manual(key):
    """Unregisters a manual, drops it from the index and deletes its files."""
    with _reg_lock:
        reg = read_registry()
        if key not in reg:
            raise ValueError("no such manual")
        entry = reg.pop(key)
        write_registry(reg)
    build_index.remove(key)
    folder = os.path.join(build_index.MANUALS, key)
    if os.path.isdir(folder) and os.path.normpath(build_index.manual_dir(entry["dir"])).startswith(os.path.normpath(folder)):
        shutil.rmtree(folder, ignore_errors=True)


def install_many(paths, replace=False, log=print):
    """Installs several LEMON zips with the names suggest() picks. Returns {"installed": [key], "skipped": [...], "failed": [...]}."""
    out = {"installed": [], "skipped": [], "failed": []}
    seen = {}
    for i, p in enumerate(paths, 1):
        tag = f"[{i}/{len(paths)}] {os.path.basename(p)}"
        try:
            info = inspect_zip(p)
            if info["name"].lower() in seen:
                log(f"{tag}: same manual as {seen[info['name'].lower()]}, skipped")
                out["skipped"].append(p)
                continue
            sg = suggest(info)
            if sg["existing"] and is_installed(sg["key"]) and not replace:
                log(f"{tag}: already installed as '{sg['label']}' ({sg['key']}), skipped")
                out["skipped"].append(p)
                continue
            log(f"{tag}: installing as '{sg['label']}' ({sg['key']})")
            install_zip(p, sg["key"], sg["label"], sg["short"], log=lambda s: log("    " + s.strip()))
            seen[info["name"].lower()] = os.path.basename(p)
            out["installed"].append(sg["key"])
        except ValueError as e:
            log(f"{tag}: {e}")
            out["failed"].append(p)
    return out


def main():
    ap = argparse.ArgumentParser(description="Add LEMON manuals: one zip / folder with --key and --label, or many zips (or a folder of zips) named automatically")
    ap.add_argument("source", nargs="+", help="LEMON .zip, an extracted manual folder, or a folder of .zip files")
    ap.add_argument("--key", help="short id, letters/digits only (e.g. civic06); leave out to name it automatically")
    ap.add_argument("--label")
    ap.add_argument("--short", default=None, help="badge text shown in the app")
    ap.add_argument("--replace", action="store_true", help="install again manuals that are already installed (batch mode)")
    a = ap.parse_args()
    if a.key:   # one manual with the given names, as before
        if len(a.source) > 1 or not a.label:
            sys.exit("--key needs --label and works with a single zip or folder")
    else:       # batch: zips and folders of zips, named automatically
        zips = []
        for src in a.source:
            if src.lower().endswith(".zip"):
                zips.append(src)
            elif os.path.isdir(src):
                zips += sorted(os.path.join(src, f) for f in os.listdir(src) if f.lower().endswith(".zip"))
            else:
                sys.exit(f"{src}: not a .zip or a folder of zips (an extracted manual needs --key and --label)")
        if not zips:
            sys.exit("no .zip files found")
        r = install_many(zips, a.replace)
        print(f"Done: {len(r['installed'])} installed, {len(r['skipped'])} skipped, {len(r['failed'])} failed.")
        sys.exit(1 if r["failed"] else 0)
    a.source = a.source[0]
    if not KEY_RE.fullmatch(a.key):
        sys.exit("key must be 2-24 chars of a-z 0-9 _ -")
    try:
        if a.source.lower().endswith(".zip"):
            install_zip(a.source, a.key, a.label, a.short)
        else:
            mdir = find_manual_dir(a.source)
            if not mdir:
                sys.exit("couldn't find a LEMON manual (index.html + pages/) in " + a.source)
            roots = detect_roots(mdir)
            if not roots:
                sys.exit("couldn't read the manual's sections from index.html")
            inside = os.path.normpath(os.path.abspath(mdir)).startswith(os.path.normpath(build_index.MANUALS) + os.sep)
            rel = os.path.relpath(mdir, build_index.MANUALS).replace("\\", "/") if inside else os.path.abspath(mdir)
            register(a.key, a.label, a.short, rel, roots)
            build_index.main([a.key])
    except ValueError as e:
        sys.exit(str(e))
    print("Done. Restart isn't needed; pick the manual in Car settings in the app.")


if __name__ == "__main__":
    main()
