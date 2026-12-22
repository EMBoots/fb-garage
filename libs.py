"""The browser libraries Peeg uses (three.js, marked, DOMPurify, pdf.js, Tesseract.js, heic-to) and its fonts, served by Peeg itself.

Browsers used to load them straight from cdn.jsdelivr.net / fonts.googleapis.com, so a firewall that blocks those sites (or a bad
connection to them) broke the 3D view, notes or scanning. Now every page asks Peeg for /lib/…; the first time a file is asked for,
the server fetches it from jsDelivr / Google Fonts, keeps it in data/libs/ (not in backups; it can always be fetched again) and
serves it from there after that. Versions are pinned, so a kept file never changes.

  /lib/npm/<package>@<version>/<path>      a file of one of the packages in LIBS (same paths as on cdn.jsdelivr.net/npm/)
  /lib/fonts.css?family=…&display=swap     Google Fonts' stylesheet with its font addresses pointed at /lib/gstatic/
  /lib/gstatic/<path>                      a font file from fonts.gstatic.com

Only those hosts and those packages are fetched (a new library or version goes in LIBS). warm() fetches what every page needs at
start, so the first visitor after an update doesn't wait for it.
"""
import hashlib
import os
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

import store

LIBS = {"three@0.160.0", "marked@12.0.2", "dompurify@3.1.6", "pdfjs-dist@4.10.38", "tesseract.js@5.1.1", "tesseract.js-core@5.1.1",
        "@tesseract.js-data/eng@1.0.0", "heic-to@1.6.7"}
NPM = "https://cdn.jsdelivr.net/npm/"
FONTS_CSS = "https://fonts.googleapis.com/css2?"
GSTATIC = "https://fonts.gstatic.com/"
HOSTS = {"cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"}
MAX = 40 << 20
# Google picks the font format by browser: ask as a current Chrome so it answers with woff2
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
PATH_RE = re.compile(r"[A-Za-z0-9._@+/-]{1,300}")
# the one stylesheet the pages ask for: /lib/ is open to everybody (the sign-in page needs it), so it mustn't fetch and keep
# whatever a stranger asks for (pen test, request 56). Changing the fonts = this line and the <link> in app/*.html.
FONTS = "family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap"
TYPES = {".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".wasm": "application/wasm",
         ".json": "application/json", ".css": "text/css; charset=utf-8", ".map": "application/json", ".woff2": "font/woff2",
         ".woff": "font/woff", ".ttf": "font/ttf", ".pfb": "application/octet-stream", ".bcmap": "application/octet-stream",
         ".gz": "application/octet-stream", ".traineddata": "application/octet-stream"}
WARM = ["/lib/npm/three@0.160.0/build/three.module.js", "/lib/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js",
        "/lib/npm/marked@12.0.2/marked.min.js", "/lib/npm/dompurify@3.1.6/dist/purify.min.js",
        "/lib/fonts.css?" + FONTS]
_locks = {}
_locks_lock = threading.Lock()


class NotFound(Exception):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).hostname not in HOSTS:
            raise NotFound("that library moved off its site")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_NoRedirect)


def folder():
    return os.path.join(store.DATA, "libs")


def _fetch(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or u.hostname not in HOSTS:
        raise NotFound("not a library address")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with _opener.open(req, timeout=60) as r:
            data = r.read(MAX + 1)
    except urllib.error.HTTPError as e:
        if e.code in (403, 404, 410):
            raise NotFound(f"{e.code} from {u.hostname}")
        raise
    if len(data) > MAX:
        raise NotFound("that file is too big")
    return data


def resolve(path, query=""):
    """/lib/… → (local file, source URL, rewrite fonts?) or raise NotFound"""
    if path == "/lib/fonts.css":
        if query != FONTS:
            raise NotFound("unknown fonts")
        name = "fonts-" + hashlib.sha256(query.encode()).hexdigest()[:16] + ".css"
        return os.path.join(folder(), "fonts", name), FONTS_CSS + query, True
    for prefix, base, sub in (("/lib/npm/", NPM, "npm"), ("/lib/gstatic/", GSTATIC, "gstatic")):
        if path.startswith(prefix):
            rest = path[len(prefix):]
            if not PATH_RE.fullmatch(rest) or ".." in rest or "//" in rest or rest.endswith("/"):
                raise NotFound("bad library path")
            if sub == "npm" and not any(rest.startswith(lib + "/") for lib in LIBS):
                raise NotFound("not one of Peeg's libraries")
            return os.path.join(folder(), sub, *rest.split("/")), base + rest, False
    raise NotFound("unknown library")


def _our_font(path):
    """a font file the kept stylesheet mentions"""
    try:
        with open(resolve("/lib/fonts.css", FONTS)[0], "rb") as f:
            return path.encode() in re.findall(rb"/lib/gstatic/[A-Za-z0-9._/-]+", f.read())
    except OSError:
        return False


def get(path, query="", signed_in=True):
    """→ (bytes, content type) of a library file, fetched once and kept. Someone who isn't signed in gets what's already here,
    the fonts and the WARM files; only a signed-in browser makes the server fetch another file of the packages."""
    local, url, fonts = resolve(path, query)
    ext = os.path.splitext(local)[1].lower()
    ctype = TYPES.get(ext, "application/octet-stream")
    if os.path.isfile(local):
        with open(local, "rb") as f:
            return f.read(), ctype
    if path.startswith("/lib/gstatic/"):
        if not _our_font(path):
            raise NotFound("not one of Peeg's fonts")
    elif not signed_in and path + (f"?{query}" if fonts else "") not in WARM:
        raise NotFound("that file isn't here yet")
    with _locks_lock:
        lock = _locks.setdefault(local, threading.Lock())
    with lock:
        if not os.path.isfile(local):
            data = _fetch(url)
            if fonts:
                data = data.replace(GSTATIC.encode(), b"/lib/gstatic/")
            os.makedirs(os.path.dirname(local), exist_ok=True)
            tmp = f"{local}.{threading.get_ident()}.part"
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, local)
            return data, ctype
    with open(local, "rb") as f:
        return f.read(), ctype


def warm():
    """fetch what every page needs, in the background, at start (errors are fine: the page asks again)"""
    def run():
        for x in WARM:
            path, _, query = x.partition("?")
            try:
                data, _ = get(path, query)
                if path == "/lib/fonts.css":
                    for font in set(re.findall(rb"/lib/gstatic/[A-Za-z0-9._/-]+", data)):
                        get(font.decode())
            except Exception as e:
                print(f"[libs] couldn't fetch {path} yet: {e}", flush=True)
                return
    threading.Thread(target=run, daemon=True, name="libs-warm").start()
