"""
Builds the Garage index from the extracted LEMON manuals.

Outputs (in ../data):
  tree.json   - navigable tree of both manuals (folders, pages, sub-trees)
  manual.db   - SQLite FTS5 full-text index of every content page

Run:  python tools/build_index.py [manual-key ...]
"""
import html
import json
import os
import re
import sqlite3
import sys
import time
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.abspath(os.environ.get("GARAGE_DATA") or os.path.join(ROOT, "data"))
MANUALS = os.path.abspath(os.environ.get("GARAGE_MANUALS") or os.path.join(ROOT, "manuals"))

REGISTRY = os.path.join(DATA, "manuals.json")


def manual_dir(d):
    """Registry paths are relative to the manuals folder (older entries start with 'manuals/')."""
    if os.path.isabs(d):
        return d
    d = d.replace("\\", "/")
    if d.startswith("manuals/"):
        d = d[len("manuals/"):]
    return os.path.join(MANUALS, d)


def load_registry():
    with open(REGISTRY, encoding="utf-8") as f:
        reg = json.load(f)
    for k, v in reg.items():
        v["dir"] = manual_dir(v["dir"])
    return reg


PAGE_RE = re.compile(r"(?:\.\./)?pages/(\d+)\.html")


class TreeParser(HTMLParser):
    """Parses the nested <ul><li><a> tree inside div.main into nodes."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_main = False
        self.main_depth = 0
        self.root = {"c": []}
        self.stack = []          # stack of ul -> node whose children we fill
        self.cur_li = None
        self.in_a = False
        self.a_text = []
        self.a_href = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "div":
            if self.in_main:
                self.main_depth += 1
            elif a.get("class") == "main":
                self.in_main = True
                self.main_depth = 1
            return
        if not self.in_main:
            return
        if tag == "ul":
            parent = self.cur_li if self.cur_li is not None else self.root
            if not self.stack:
                parent = self.root
            parent.setdefault("c", [])
            self.stack.append(parent)
        elif tag == "li" and self.stack:
            node = {"t": ""}
            self.stack[-1]["c"].append(node)
            self.cur_li = node
        elif tag == "a" and self.cur_li is not None and self.stack:
            self.in_a = True
            self.a_text = []
            self.a_href = a.get("href")

    def handle_endtag(self, tag):
        if tag == "div" and self.in_main:
            self.main_depth -= 1
            if self.main_depth == 0:
                self.in_main = False
            return
        if not self.in_main:
            return
        if tag == "ul" and self.stack:
            self.stack.pop()
            # the li that owns this ul becomes current again for siblings
            self.cur_li = None
        elif tag == "a" and self.in_a:
            self.in_a = False
            if self.cur_li is not None:
                self.cur_li["t"] = " ".join("".join(self.a_text).split())
                if self.a_href:
                    m = PAGE_RE.search(self.a_href)
                    if m:
                        self.cur_li["p"] = int(m.group(1))

    def handle_data(self, data):
        if self.in_a:
            self.a_text.append(data)


def clean_tree(nodes):
    out = []
    for n in nodes:
        item = {"t": n.get("t", "")}
        if "p" in n:
            item["p"] = n["p"]
        if n.get("c"):
            kids = clean_tree(n["c"])
            if kids:
                item["c"] = kids
        if item["t"] or item.get("c"):
            out.append(item)
    return out


def read(path):
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


MAIN_RE = re.compile(r'<div class="main">(.*)</div><div class="theme-colors footer">', re.S)
H1_RE = re.compile(r"<h1>(.*?)</h1>", re.S)
CRUMB_RE = re.compile(r'<a class="breadcrumb-part"[^>]*>(.*?)</a>', re.S)
TAG_RE = re.compile(r"<[^>]+>")
SCRIPT_RE = re.compile(r"<(script|style)[^>]*>.*?</\1>", re.S)


def page_text(raw):
    m = MAIN_RE.search(raw)
    body = m.group(1) if m else raw
    body = SCRIPT_RE.sub(" ", body)
    body = re.sub(r"<h1>.*?</h1>", " ", body, flags=re.S)
    txt = html.unescape(TAG_RE.sub(" ", body))
    return " ".join(txt.split())


def is_tree_page(raw):
    return "id='expand-all'" in raw


def main(only=None, log=print):
    """Index every registered manual, or only the given keys (others are kept)."""
    os.makedirs(DATA, exist_ok=True)
    t0 = time.time()
    reg = load_registry()
    keys = [k for k in reg if not only or k in only]
    tree_path = os.path.join(DATA, "tree.json")
    tree = {"manuals": {}, "sub": {}}
    if only and os.path.exists(tree_path):
        with open(tree_path, encoding="utf-8") as f:
            tree = json.load(f)
    db_path = os.path.join(DATA, "manual.db")
    if not only and os.path.exists(db_path):
        os.remove(db_path)
    db = sqlite3.connect(db_path)
    db.execute("CREATE VIRTUAL TABLE IF NOT EXISTS pages USING fts5(m UNINDEXED, p UNINDEXED, title, crumbs, body, tokenize='porter unicode61')")
    db.execute("CREATE TABLE IF NOT EXISTS meta(m TEXT, p INTEGER, title TEXT, crumbs TEXT, kind TEXT, PRIMARY KEY(m,p))")

    for key in keys:
        cfg = reg[key]
        pages_dir = os.path.join(cfg["dir"], "pages")
        if not os.path.isdir(pages_dir):
            log("missing " + pages_dir)
            continue
        db.execute("DELETE FROM pages WHERE m = ?", (key,))
        db.execute("DELETE FROM meta WHERE m = ?", (key,))
        sub = {}
        roots = []
        for pid, label in cfg["roots"]:
            raw = read(os.path.join(pages_dir, str(pid) + ".html"))
            tp = TreeParser()
            tp.feed(raw)
            kids = clean_tree(tp.root.get("c", []))
            roots.append({"t": label, "c": kids} if kids else {"t": label, "p": int(pid)})

        files = [f for f in os.listdir(pages_dir) if f.endswith(".html")]
        rows, metas = [], []
        for i, fn in enumerate(files):
            pid = int(fn[:-5])
            raw = read(os.path.join(pages_dir, fn))
            h1 = H1_RE.search(raw)
            title = html.unescape(TAG_RE.sub("", h1.group(1))).strip() if h1 else ""
            crumbs = [html.unescape(TAG_RE.sub("", c)).strip() for c in CRUMB_RE.findall(raw)][4:]
            crumb_s = " > ".join(crumbs)
            if is_tree_page(raw):
                tp = TreeParser()
                tp.feed(raw)
                kids = clean_tree(tp.root.get("c", []))
                if kids:
                    sub[pid] = kids
                metas.append((key, pid, title, crumb_s, "tree"))
                continue
            body = page_text(raw)
            kind = "img" if ("big-img" in raw and len(body) < 200) else "doc"
            rows.append((key, pid, title, crumb_s, body))
            metas.append((key, pid, title, crumb_s, kind))
            if i % 2000 == 0:
                log(f"  {key}: {i}/{len(files)}")
        db.executemany("INSERT INTO pages VALUES (?,?,?,?,?)", rows)
        db.executemany("INSERT OR REPLACE INTO meta VALUES (?,?,?,?,?)", metas)
        db.commit()
        tree["manuals"][key] = {"label": cfg["label"], "short": cfg.get("short", key), "roots": roots}
        tree["sub"][key] = sub
        log(f"{key}: {len(files)} pages, {len(sub)} sub-trees, {len(rows)} content pages")

    write_tree(tree)
    db.execute("INSERT INTO pages(pages) VALUES('optimize')")
    db.commit()
    db.close()
    log(f"done in {time.time() - t0:.1f}s")


def write_tree(tree):
    """Writes tree.json atomically so the running server never serves half a file."""
    tree_path = os.path.join(DATA, "tree.json")
    with open(tree_path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(tree, f, separators=(",", ":"))
    os.replace(tree_path + ".tmp", tree_path)


def remove(key):
    """Drops one manual from the search index and the tree (the registry entry is the caller's job)."""
    tree_path = os.path.join(DATA, "tree.json")
    if os.path.exists(tree_path):
        with open(tree_path, encoding="utf-8") as f:
            tree = json.load(f)
        tree.get("manuals", {}).pop(key, None)
        tree.get("sub", {}).pop(key, None)
        write_tree(tree)
    db_path = os.path.join(DATA, "manual.db")
    if os.path.exists(db_path):
        db = sqlite3.connect(db_path)
        try:
            db.execute("DELETE FROM pages WHERE m = ?", (key,))
            db.execute("DELETE FROM meta WHERE m = ?", (key,))
            db.commit()
        except sqlite3.OperationalError:
            pass
        db.close()


if __name__ == "__main__":
    # python tools/build_index.py            -> rebuild everything
    # python tools/build_index.py civic06    -> (re)index just that manual
    sys.exit(main(sys.argv[1:] or None))
