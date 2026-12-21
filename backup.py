"""Automatic backups of the data folder (owner request 37).

A zip of everything people made (accounts, cars, workspaces, files, toolboxes, groups, fun, site details) is written about once a day
to GARAGE_BACKUPS (default <data>/backups) as peeg-YYYY-MM-DD-HHMMSS.zip, and backups older than GARAGE_BACKUP_DAYS (default 30) are
deleted, always keeping the newest 3. Left out: things that are rebuilt or fetched again (search index, store catalog caches,
half-finished uploads, .tmp / .bak copies) and sessions (a restore just signs everyone out).

Restore (docs/HOSTING.md): stop Peeg, unzip a backup over the data folder, start Peeg.
"""
import os
import re
import threading
import time
import zipfile

import store

NAME_RE = re.compile(r"peeg-\d{4}-\d{2}-\d{2}-\d{6}\.zip")
SKIP_TOP = {"backups", "uploads", "rockauto", "partsgeek", "removed-cars", "libs"}
SKIP_FILES = {"manual.db", "manual.db-wal", "manual.db-shm", "manual.db-journal", "tree.json", "sessions.json", "presence.json", "secret.key"}
EVERY = 24 * 3600
KEEP_MIN = 3
_lock = threading.Lock()
STATE = {"last_error": None, "running": False}


def folder():
    return os.environ.get("GARAGE_BACKUPS") or store.p("backups")


def keep_days():
    try:
        return max(1, int(os.environ.get("GARAGE_BACKUP_DAYS", "30")))
    except ValueError:
        return 30


def _files():
    """(path, name in the zip) of everything to back up, JSON first (small, written under the store lock)."""
    root = store.DATA
    skip_dir = os.path.abspath(folder())
    out = []
    for top, dirs, files in os.walk(root):
        rel = os.path.relpath(top, root)
        if rel == "." :
            dirs[:] = [d for d in dirs if d not in SKIP_TOP]
        dirs[:] = [d for d in dirs if os.path.abspath(os.path.join(top, d)) != skip_dir]
        for f in files:
            if rel == "." and f in SKIP_FILES:
                continue
            if f.endswith((".tmp", ".bak", ".part")) or f.startswith(".write-test"):
                continue
            path = os.path.join(top, f)
            out.append((path, os.path.relpath(path, root).replace(os.sep, "/")))
    out.sort(key=lambda x: (not x[1].endswith(".json"), x[1]))
    return out


def make():
    """Writes a backup now; returns its record."""
    with _lock:
        STATE["running"] = True
        try:
            d = folder()
            os.makedirs(d, exist_ok=True)
            name = time.strftime("peeg-%Y-%m-%d-%H%M%S.zip")
            path = os.path.join(d, name)
            tmp = path + ".part"
            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
                files = _files()
                with store._lock:   # the JSON documents as one consistent set (saves wait a moment)
                    for p, arc in files:
                        if arc.endswith(".json"):
                            _add(z, p, arc)
                for p, arc in files:   # stored photos / PDFs never change once written
                    if not arc.endswith(".json"):
                        _add(z, p, arc)
                z.writestr("BACKUP.txt", f"Peeg backup made {store.now()}.\nTo restore: stop Peeg, unzip this over the data folder, "
                                         "start Peeg. Everyone has to sign in again.\n")
            os.replace(tmp, path)
            STATE["last_error"] = None
            prune()
            return info(name)
        except Exception as e:
            STATE["last_error"] = f"{store.now()}: {e}"
            raise
        finally:
            STATE["running"] = False
            try:
                os.remove(tmp)
            except (OSError, UnboundLocalError):
                pass


def _add(z, path, arc):
    try:
        z.write(path, arc)
    except FileNotFoundError:   # deleted while we were zipping
        pass


def info(name):
    p = os.path.join(folder(), name)
    st = os.stat(p)
    return {"name": name, "size": st.st_size, "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(st.st_mtime))}


def listing():
    d = folder()
    try:
        names = sorted((n for n in os.listdir(d) if NAME_RE.fullmatch(n)), reverse=True)
    except FileNotFoundError:
        names = []
    out = []
    for n in names:
        try:
            out.append(info(n))
        except FileNotFoundError:
            pass
    return out


def path_of(name):
    if not NAME_RE.fullmatch(name or ""):
        raise KeyError(name)
    p = os.path.join(folder(), name)
    if not os.path.isfile(p):
        raise KeyError(name)
    return p


def prune():
    """Deletes backups older than keep_days(), always keeping the newest KEEP_MIN."""
    cutoff = time.time() - keep_days() * 86400
    for i, b in enumerate(listing()):
        if i < KEEP_MIN:
            continue
        p = os.path.join(folder(), b["name"])
        if os.path.getmtime(p) < cutoff:
            try:
                os.remove(p)
            except OSError:
                pass


def due():
    b = listing()
    return not b or time.time() - os.path.getmtime(os.path.join(folder(), b[0]["name"])) >= EVERY - 600


def start():
    """Background thread: a backup when the newest is a day old (checked at start and every 30 minutes)."""
    if os.environ.get("GARAGE_BACKUPS") == "off":
        return

    def run():
        time.sleep(20)   # let the server start first
        while True:
            try:
                if store.has_users() and due():
                    b = make()
                    print(f"[backup] wrote {b['name']} ({b['size'] // 1024} KB)", flush=True)
            except Exception as e:
                print(f"[backup] failed: {e}", flush=True)
            time.sleep(1800)

    threading.Thread(target=run, daemon=True, name="backups").start()


def status():
    return {"folder": os.path.abspath(folder()), "keepDays": keep_days(), "backups": listing(), "running": STATE["running"],
            "error": STATE["last_error"], "off": os.environ.get("GARAGE_BACKUPS") == "off"}
