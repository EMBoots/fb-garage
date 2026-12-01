"""
Add a LEMON manual (zip or extracted folder) to the garage.

    python tools/add_manual.py "C:/Users/me/Downloads/LEMON 2006 Honda Civic EX.zip" --key civic06 --label "2006 Civic EX" --short Civic

It extracts into <manuals folder>/<key>/ (GARAGE_MANUALS, default ./manuals), finds the manual's sections from its index.html,
registers it in data/manuals.json and indexes it for search. Then pick it in the
car's settings (Car > Manuals) in the app.
"""
import argparse
import html
import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build_index  # noqa: E402

REGISTRY = os.path.join(build_index.DATA, "manuals.json")


def find_manual_dir(base):
    for dirpath, dirnames, filenames in os.walk(base):
        if "index.html" in filenames and "pages" in dirnames:
            return dirpath
    return None


def detect_roots(manual_dir):
    with open(os.path.join(manual_dir, "index.html"), encoding="utf-8", errors="ignore") as f:
        raw = f.read()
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", help="LEMON .zip or extracted folder")
    ap.add_argument("--key", required=True, help="short id, letters/digits only (e.g. civic06)")
    ap.add_argument("--label", required=True)
    ap.add_argument("--short", default=None, help="badge text shown in the app")
    a = ap.parse_args()
    if not re.fullmatch(r"[a-z0-9_-]{2,24}", a.key):
        sys.exit("key must be 2-24 chars of a-z 0-9 _ -")

    dest = os.path.join(build_index.MANUALS, a.key)
    if a.source.lower().endswith(".zip"):
        os.makedirs(dest, exist_ok=True)
        with zipfile.ZipFile(a.source) as z:
            for m in z.infolist():  # refuse paths that escape the folder
                target = os.path.normpath(os.path.join(dest, m.filename))
                if not target.startswith(os.path.normpath(dest)):
                    sys.exit("zip contains unsafe paths: " + m.filename)
            z.extractall(dest)
        search_in = dest
    else:
        search_in = a.source
    mdir = find_manual_dir(search_in)
    if not mdir:
        sys.exit("couldn't find a LEMON manual (index.html + pages/) in " + search_in)
    roots = detect_roots(mdir)
    if not roots:
        sys.exit("couldn't read the manual's sections from index.html")

    reg = {}
    if os.path.exists(REGISTRY):
        with open(REGISTRY, encoding="utf-8") as f:
            reg = json.load(f)
    inside = os.path.normpath(os.path.abspath(mdir)).startswith(os.path.normpath(build_index.MANUALS) + os.sep)
    rel = os.path.relpath(mdir, build_index.MANUALS).replace("\\", "/") if inside else os.path.abspath(mdir)
    reg[a.key] = {"dir": rel, "label": a.label,
                  "short": a.short or a.key, "roots": roots}
    with open(REGISTRY, "w", encoding="utf-8") as f:
        json.dump(reg, f, indent=2)
    print("registered", a.key, roots)
    build_index.main([a.key])
    print("Done. Restart isn't needed; pick the manual in Car settings in the app.")


if __name__ == "__main__":
    main()
