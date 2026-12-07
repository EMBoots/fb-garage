"""Maintenance reminders on Discord (owner request 41).

A background thread (`start()`, like backup.py) checks every car's maintenance schedule every 15 minutes during the day and sends a
message when an item becomes due soon, again when it's overdue, then once a week while it stays overdue. Each person picks how:
a direct message from the bot, or pings in their own private thread of the alerts channel (one thread per person, made by the
bot the first time). Messages carry Mark done (asks for the odometer, logs the job in the service history) and Snooze a week
buttons; Discord sends those clicks to /api/discord/interactions, signed with the app's key (ed25519.py).

Fuel log (owner request 42): anyone linked can turn on their own private fuel thread (in the fuel channel, or the alerts channel
when no separate one is set). The bot posts a button per car there; a tap opens a short form (odometer, gallons, cost, full tank?,
notes) that logs the fill-up in the car's fuel log like the app does, and the answer (with MPG) carries the car buttons again, so
the newest message always has them. Undo moves the fill-up to the car's trash. Fuel threads are kept open (Discord archives a
thread after a quiet week) by a daily check.

People connect their Discord account with "Link Discord" (OAuth2, scope `identify`: only their Discord id and name are kept).
Everything goes through Discord's web API with urllib; the only other connection is one short gateway login per server start
(Discord wants a bot to have connected once before it sends messages).

Secrets come from the environment (never stored in the data folder, so backups don't hold them):
GARAGE_DISCORD_TOKEN (bot token), GARAGE_DISCORD_APP_ID, GARAGE_DISCORD_PUBLIC_KEY, GARAGE_DISCORD_CLIENT_SECRET.
GARAGE_DISCORD_API overrides https://discord.com/api/v10 (tests; also skips the gateway login). GARAGE_REMINDER_HOURS = "9-21"
(local hours reminders may go out; the container's TZ). GARAGE_REMINDERS=off stops the thread.

data/notify.json = { "config": { channel, channelName, guild, fuelChannel, fuelChannelName, base, lastRun, keptOpen },
                     "users": { account: { id, name, linked, mode: off|dm|thread, cars: [carId] | null (= the cars you own),
                                           thread, error, errorAt, pauseUntil,
                                           fuel: bool, fuelCars: [carId] | null (= the cars you own), fuelThread, fuelMsg, fuelError } },
                     "sent": { "account|car|item": { st, key, at, msg, ch } }, "snooze": { "account|car|item": "YYYY-MM-DD" } }
"""
import base64
import calendar
import copy
import json
import math
import os
import re
import secrets
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta

import ed25519
import store

UA = "DiscordBot (https://discord.com/developers/docs, 10) Peeg"
AUTHORIZE = "https://discord.com/oauth2/authorize"
MODES = ("off", "dm", "thread")
WEEK = 7 * 86400
PER_RUN = 10   # at most this many reminders per person per check (the first check after turning it on can find a backlog)
# bot permissions for the invite link: View Channel, Send Messages, Embed Links, Read Message History, Manage Threads,
# Create Private Threads, Send Messages in Threads
PERMISSIONS = (1 << 10) | (1 << 11) | (1 << 14) | (1 << 16) | (1 << 34) | (1 << 36) | (1 << 38)
ID_RE = re.compile(r"\d{15,22}")
COLORS = {"overdue": 0xE5484D, "soon": 0xFFCD05}


# ---------------------------------------------------------------- settings
def env():
    g = lambda k: os.environ.get("GARAGE_DISCORD_" + k, "").strip()
    return {"token": g("TOKEN"), "app_id": g("APP_ID"), "public_key": g("PUBLIC_KEY"), "client_secret": g("CLIENT_SECRET")}


def _api():
    return (os.environ.get("GARAGE_DISCORD_API") or "https://discord.com/api/v10").rstrip("/")


def _hours():
    m = re.fullmatch(r"\s*(\d{1,2})\s*-\s*(\d{1,2})\s*", os.environ.get("GARAGE_REMINDER_HOURS", "9-21"))
    return (int(m.group(1)), int(m.group(2))) if m else (9, 21)


def _path():
    return store.p("notify.json")


def _data():
    d = store.read_json(_path(), {})
    d = d if isinstance(d, dict) else {}
    for k in ("config", "users", "sent", "snooze"):
        if not isinstance(d.get(k), dict):
            d[k] = {}
    return d


def _save(d):
    store.write_json(_path(), d)


def _display(user):
    return store._accounts()["users"].get(user, {}).get("display") or user


# ---------------------------------------------------------------- Discord web API
class DiscordError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code = status, code


def call(method, path, body=None, *, token=None, bearer=None, form=None, timeout=20):
    """One Discord API request → the parsed answer (None when empty). Waits out a rate limit up to twice."""
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bot " + token
    elif bearer:
        headers["Authorization"] = "Bearer " + bearer
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    for attempt in range(3):
        req = urllib.request.Request(_api() + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            try:
                j = json.loads(e.read() or b"{}")
            except ValueError:
                j = {}
            j = j if isinstance(j, dict) else {}
            if e.code == 429 and attempt < 2:
                time.sleep(min(float(j.get("retry_after") or 1), 10))
                continue
            raise DiscordError(e.code, j.get("code"), j.get("message") or j.get("error_description") or j.get("error") or f"HTTP {e.code}")
    raise DiscordError(429, None, "rate limited")


def _explain(e):
    """A Discord error in words a person can act on."""
    if isinstance(e, DiscordError):
        if e.code == 50007:
            return "Discord won't let the bot DM you: share a server with it and allow DMs from server members (Privacy Settings)"
        if e.status == 401:
            return "Discord refused the bot token (GARAGE_DISCORD_TOKEN)"
        if e.code in (50001, 50013) or e.status == 403:
            return f"the bot is missing access or permissions in Discord ({e})"
        return f"Discord: {e}"
    if isinstance(e, (urllib.error.URLError, OSError)):
        return f"couldn't reach Discord ({getattr(e, 'reason', e)})"
    return str(e)


_GATEWAY = {"token": None, "tried": 0}


def _identify_once(token):
    """Discord wants a bot to have logged in on its gateway once before it can send messages: do it once per server start."""
    if os.environ.get("GARAGE_DISCORD_API") or _GATEWAY["token"] == token or time.time() - _GATEWAY["tried"] < 3600:
        return
    _GATEWAY["tried"] = time.time()
    try:
        _gateway_login(token)
        _GATEWAY["token"] = token
    except Exception as e:   # sending may still work; try again in an hour
        print(f"[reminders] Discord gateway login failed: {e!r}", flush=True)


def _gateway_login(token, host="gateway.discord.gg"):
    """A minimal websocket client: connect, wait for Hello, Identify, wait for Ready, close."""
    raw = socket.create_connection((host, 443), timeout=15)
    s = ssl.create_default_context().wrap_socket(raw, server_hostname=host)
    try:
        key = base64.b64encode(os.urandom(16)).decode()
        s.sendall((f"GET /?v=10&encoding=json HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: {UA}\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = s.recv(4096)
            if not chunk:
                raise OSError("the gateway closed the connection")
            buf += chunk
        head, buf = buf.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n")[0] + b" ":
            raise OSError("the gateway didn't switch to a websocket")
        box = {"buf": buf}

        def need(n):
            while len(box["buf"]) < n:
                chunk = s.recv(65536)
                if not chunk:
                    raise OSError("the gateway closed the connection")
                box["buf"] += chunk
            out, box["buf"] = box["buf"][:n], box["buf"][n:]
            return out

        def frame():
            msg = b""
            while True:
                b0, b1 = need(2)
                op, n = b0 & 0x0F, b1 & 0x7F
                if n == 126:
                    n = int.from_bytes(need(2), "big")
                elif n == 127:
                    n = int.from_bytes(need(8), "big")
                mask = need(4) if b1 & 0x80 else None
                data = need(n)
                if mask:
                    data = bytes(c ^ mask[i % 4] for i, c in enumerate(data))
                if op == 8:
                    code = int.from_bytes(data[:2], "big") if len(data) >= 2 else 0
                    raise OSError(f"the gateway closed ({code} {data[2:].decode(errors='replace')})")
                if op in (9, 10):   # ping / pong
                    continue
                msg += data
                if b0 & 0x80:
                    return json.loads(msg)

        def send(data, op=1):
            mask, n = os.urandom(4), len(data)
            if n < 126:
                head = bytes([0x80 | op, 0x80 | n])
            elif n < 65536:
                head = bytes([0x80 | op, 0x80 | 126]) + n.to_bytes(2, "big")
            else:
                head = bytes([0x80 | op, 0x80 | 127]) + n.to_bytes(8, "big")
            s.sendall(head + mask + bytes(c ^ mask[i % 4] for i, c in enumerate(data)))

        if frame().get("op") != 10:
            raise OSError("no Hello from the gateway")
        send(json.dumps({"op": 2, "d": {"token": token, "intents": 0,
                                        "properties": {"os": "linux", "browser": "peeg", "device": "peeg"}}}).encode())
        end = time.time() + 15
        while time.time() < end:
            m = frame()
            if m.get("op") == 0 and m.get("t") == "READY":
                break
            if m.get("op") == 9:
                raise OSError("the gateway refused the bot token")
        send(b"\x03\xe8", op=8)
    finally:
        s.close()


# ---------------------------------------------------------------- when maintenance is due (a copy of schedStatus in ui/maint.js)
def _num(v):
    s = re.sub(r"\D", "", str(v if v is not None else ""))
    return int(s) if s else None


def _add_months(d, months):
    """Like JavaScript's setMonth: Jan 31 + 1 month runs over into March."""
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    m += 1
    last = calendar.monthrange(y, m)[1]
    return date(y, m, d.day) if d.day <= last else date(y, m, last) + timedelta(days=d.day - last)


def status(item, ws, car, now=None):
    """{ last: {date, mileage, entry} | None, dueMiles, dueDate, leftMi, leftDays, st: ok | soon | overdue | unknown }"""
    now = now or datetime.now()
    sid = item.get("id")
    done = [e for e in ws.get("history") or [] if isinstance(e, dict) and e.get("status") == "done" and sid in (e.get("sched") or [])]
    done.sort(key=lambda e: (str(e.get("date") or ""), str(e.get("time") or ""), str(e.get("created") or "")), reverse=True)
    st = item.get("start") if isinstance(item.get("start"), dict) else None
    if done:
        last = {"date": str(done[0].get("date") or ""), "mileage": _num(done[0].get("mileage")), "entry": done[0].get("id")}
    elif st and (st.get("date") or st.get("mileage")):
        last = {"date": str(st.get("date") or ""), "mileage": _num(st.get("mileage")), "entry": None}
    else:
        last = None
    odo, miles, months = _num(car.get("mileage")), _num(item.get("miles")), _num(item.get("months"))
    due_mi = due_date = left_mi = left_days = None
    if last and miles and last["mileage"] is not None:
        due_mi = last["mileage"] + miles
        if odo is not None:
            left_mi = due_mi - odo
    if last and months and last["date"]:
        try:
            due = _add_months(date.fromisoformat(last["date"][:10]), months)
            due_date = due.isoformat()
            left_days = math.floor((datetime(due.year, due.month, due.day, 12) - now).total_seconds() / 86400 + 0.5)
        except ValueError:
            pass
    soon_mi = max(300, int(miles * 0.1 + 0.5)) if miles else 0
    if not last or (due_mi is None and due_date is None):
        s = "unknown"
    elif (left_mi is not None and left_mi < 0) or (left_days is not None and left_days < 0):
        s = "overdue"
    elif (left_mi is not None and left_mi <= soon_mi) or (left_days is not None and left_days <= 30):
        s = "soon"
    else:
        s = "ok"
    return {"last": last, "dueMiles": due_mi, "dueDate": due_date, "leftMi": left_mi, "leftDays": left_days, "st": s}


def due_text(s):
    out = []
    if s["leftMi"] is not None:
        out.append(f"{-s['leftMi']:,} mi over" if s["leftMi"] < 0 else f"in {s['leftMi']:,} mi")
    elif s["dueMiles"] is not None:
        out.append(f"at {s['dueMiles']:,} mi")
    if s["leftDays"] is not None:
        n = s["leftDays"]
        out.append(f"{-n} day{'' if n == -1 else 's'} late" if n < 0 else f"in {n} day{'' if n == 1 else 's'}" if n < 60
                   else f"in {round(n / 30.4)} months")
    return " or ".join(out)


def _every(item):
    mi, mo = _num(item.get("miles")), _num(item.get("months"))
    return " / ".join(x for x in (f"{mi:,} mi" if mi else "", f"{mo} mo" if mo else "") if x)


def _key(s):
    last = s["last"] or {}
    return f"{last.get('entry') or ''}|{last.get('date') or ''}|{last.get('mileage') if last.get('mileage') is not None else ''}"


# ---------------------------------------------------------------- messages
def message(car, item, s, base, mention=None):
    name = car.get("name") or car.get("id")
    over = s["st"] == "overdue"
    lines = [f"**{'Overdue' if over else 'Due soon'}**: {due_text(s)}"]
    if _every(item):
        lines.append("Every " + _every(item))
    last = s["last"]
    if last:
        bits = [last["date"]] if last["date"] else []
        if last["mileage"] is not None:
            bits.append(f"{last['mileage']:,} mi")
        lines.append("Last done " + " at ".join(bits))
    if str(item.get("notes") or "").strip():
        lines.append(str(item["notes"]).strip()[:300])
    title = str(item.get("title") or "Maintenance")
    buttons = [{"type": 2, "style": 3, "label": "Mark done", "custom_id": f"pg:d:{car['id']}:{item['id']}"},
               {"type": 2, "style": 2, "label": "Snooze a week", "custom_id": f"pg:s:{car['id']}:{item['id']}"}]
    if base and base.startswith("https://"):
        buttons.append({"type": 2, "style": 5, "label": "Open in Peeg", "url": f"{base}/?car={urllib.parse.quote(car['id'])}&open=maint"})
    return {"content": (f"<@{mention}> " if mention else "") + f"{title} is {'overdue' if over else 'due soon'} on the {name}"[:1900],
            "embeds": [{"title": title[:250], "description": "\n".join(lines)[:3000], "color": COLORS[s["st"]],
                        "author": {"name": str(name)[:250]}, "footer": {"text": "Peeg maintenance"}}],
            "components": [{"type": 1, "components": buttons}],
            "allowed_mentions": {"users": [mention]} if mention else {"parse": []}}


def _deliver(user, rec, payload, token, cfg):
    """Send to the person's DM channel or their thread (made, re-made or unarchived as needed). Returns (message, channel id)."""
    _identify_once(token)
    if rec["mode"] == "dm":
        ch = call("POST", "/users/@me/channels", {"recipient_id": rec["id"]}, token=token)["id"]
        return call("POST", f"/channels/{ch}/messages", payload, token=token), ch
    if not cfg.get("channel"):
        raise ValueError("no alerts channel is set yet (an admin sets it under Accounts › Discord)")
    return _thread_post(user, rec, "thread", cfg["channel"], "maintenance", payload, token)


def _thread_post(user, rec, field, channel, label, payload, token):
    """Post in the person's private thread `rec[field]` of `channel`, making it (or making it again) when needed."""
    for _ in range(3):
        tid = rec.get(field)
        if not tid:
            th = call("POST", f"/channels/{channel}/threads", {"name": f"{_display(user)} · {label}"[:100], "type": 12,
                                                               "invitable": False, "auto_archive_duration": 10080}, token=token)
            tid = th["id"]
            call("PUT", f"/channels/{tid}/thread-members/{rec['id']}", token=token)
            rec[field] = tid
            _set_user(user, **{field: tid})
        try:
            return call("POST", f"/channels/{tid}/messages", payload, token=token), tid
        except DiscordError as e:
            if e.code == 50083:   # archived after a quiet week: open it again
                call("PATCH", f"/channels/{tid}", {"archived": False}, token=token)
                continue
            if e.status == 404 or e.code == 10003:   # someone deleted the thread: make a new one
                rec[field] = None
                _set_user(user, **{field: None})
                continue
            raise
    raise ValueError("couldn't post in the thread")


# ---------------------------------------------------------------- people
def _set_user(user, **fields):
    with store._lock:
        d = _data()
        if user in d["users"]:
            d["users"][user].update(fields)
            _save(d)


def _user_by_discord(did):
    if not did:
        return None
    return next((u for u, r in _data()["users"].items() if r.get("id") == did and store.user_exists(u)), None)


def _cars_of(user, rec):
    cars = store.cars_for(user)["cars"]
    if rec.get("cars") is None:
        return [c["id"] for c in cars if c["role"] == "owner"]
    ok = {c["id"] for c in cars}
    return [c for c in rec["cars"] if c in ok]


def _fuel_channel(cfg):
    return cfg.get("fuelChannel") or cfg.get("channel")


def _fuel_channel_name(cfg):
    return cfg.get("fuelChannelName") if cfg.get("fuelChannel") else cfg.get("channelName") if cfg.get("channel") else None


def _fuel_cars(user, rec):
    """The cars someone's fuel thread has buttons for: the ones they picked (or own) and can still edit."""
    cars = [c for c in store.cars_for(user)["cars"] if c["role"] in ("owner", "edit")]
    if rec.get("fuelCars") is None:
        return [c for c in cars if c["role"] == "owner"]
    want = rec["fuelCars"]
    return sorted((c for c in cars if c["id"] in want), key=lambda c: want.index(c["id"]))


def ready():
    e = env()
    return {"token": bool(e["token"]), "appId": bool(e["app_id"]), "publicKey": bool(e["public_key"]),
            "clientSecret": bool(e["client_secret"]), "link": bool(e["app_id"] and e["client_secret"]), "send": bool(e["token"])}


def me(user):
    """What the Notifications dialog shows."""
    d = _data()
    rec = d["users"].get(user) or {}
    cars = store.cars_for(user)["cars"]
    chosen = set(_cars_of(user, rec)) if rec else {c["id"] for c in cars if c["role"] == "owner"}
    fuel = {c["id"] for c in _fuel_cars(user, rec)}
    return {"ready": ready(), "linked": {"id": rec["id"], "name": rec.get("name")} if rec.get("id") else None,
            "mode": rec.get("mode", "off"), "thread": bool(rec.get("thread")), "error": rec.get("error"), "errorAt": rec.get("errorAt"),
            "channel": d["config"].get("channelName") if d["config"].get("channel") else None,
            "cars": [{"id": c["id"], "name": c.get("name") or c["id"], "role": c["role"], "on": c["id"] in chosen} for c in cars],
            "hours": list(_hours()),
            "fuel": {"on": bool(rec.get("fuel")), "thread": bool(rec.get("fuelThread")), "error": rec.get("fuelError"),
                     "channel": _fuel_channel_name(d["config"]),
                     "cars": [{"id": c["id"], "name": c.get("name") or c["id"], "role": c["role"], "on": c["id"] in fuel}
                              for c in cars if c["role"] in ("owner", "edit")]}}


def save_me(user, body):
    body = body if isinstance(body, dict) else {}
    with store._lock:
        d = _data()
        rec = d["users"].get(user)
        if not rec or not rec.get("id"):
            raise ValueError("link your Discord account first")
        if "mode" in body:
            if body["mode"] not in MODES:
                raise ValueError("mode must be off, dm or thread")
            if body["mode"] == "thread" and not d["config"].get("channel"):
                raise ValueError("an admin hasn't picked the alerts channel yet; use a direct message for now")
            rec["mode"] = body["mode"]
        if "cars" in body:
            ok = {c["id"] for c in store.cars_for(user)["cars"]}
            rec["cars"] = None if body["cars"] is None else [c for c in dict.fromkeys(body["cars"]) if isinstance(c, str) and c in ok]
        if "fuel" in body:
            if body["fuel"] and not _fuel_channel(d["config"]):
                raise ValueError("an admin hasn't picked a channel for fuel threads yet")
            rec["fuel"] = bool(body["fuel"])
        if "fuelCars" in body:
            ok = {c["id"] for c in store.cars_for(user)["cars"] if c["role"] in ("owner", "edit")}
            rec["fuelCars"] = None if body["fuelCars"] is None else [c for c in dict.fromkeys(body["fuelCars"]) if isinstance(c, str) and c in ok]
        post = rec.get("fuel") and ("fuel" in body or "fuelCars" in body)
        if "mode" in body or "cars" in body:
            rec["error"], rec["pauseUntil"] = None, 0
        _save(d)
    if post:
        try:
            fuel_panel(user)
        except Exception as x:
            _set_user(user, fuelError=_explain(x))
    return me(user)


def unlink(user):
    with store._lock:
        d = _data()
        d["users"].pop(user, None)
        for k in [k for k in d["sent"] if k.startswith(user + "|")]:
            del d["sent"][k]
        for k in [k for k in d["snooze"] if k.startswith(user + "|")]:
            del d["snooze"][k]
        _save(d)


forget = unlink   # an account was deleted


# ---------------------------------------------------------------- the fuel thread (owner request 42)
def _car_rows(cars, extra=None):
    """Action rows: the extra buttons first, then one button per car (5 to a row, at most 5 rows in all)."""
    btns = [{"type": 2, "style": 1, "label": str(c.get("name") or c["id"])[:80], "custom_id": f"pg:f:{c['id']}"} for c in cars]
    rows = [{"type": 1, "components": extra}] if extra else []
    for i in range(0, len(btns), 5):
        rows.append({"type": 1, "components": btns[i:i + 5]})
    return rows[:5]


def fuel_panel(user):
    """Post (or update) the message with the car buttons in the person's fuel thread; makes the thread the first time."""
    token = env()["token"]
    if not token:
        raise ValueError("the bot isn't set up yet (GARAGE_DISCORD_TOKEN)")
    d = _data()
    rec, cfg = copy.deepcopy(d["users"].get(user) or {}), d["config"]
    if not rec.get("id"):
        raise ValueError("link your Discord account first")
    ch = _fuel_channel(cfg)
    if not ch:
        raise ValueError("an admin hasn't picked a channel for fuel threads yet")
    cars = _fuel_cars(user, rec)
    text = ("**Fuel log**: after filling up, tap the car. A short form asks for the odometer, gallons and cost; Peeg works out the MPG."
            if cars else "**Fuel log**: no cars picked yet (Peeg › your name › Notifications…).")
    body = {"content": text, "components": _car_rows(cars), "allowed_mentions": {"parse": []}}
    _identify_once(token)
    if rec.get("fuelThread") and rec.get("fuelMsg"):
        try:
            call("PATCH", f"/channels/{rec['fuelThread']}/messages/{rec['fuelMsg']}", body, token=token)
            _set_user(user, fuelError=None)
            return
        except DiscordError:
            pass   # deleted, archived thread…: post a new one
    first = not rec.get("fuelThread")
    payload = dict(body, content=(f"<@{rec['id']}> " if first else "") + text,
                   allowed_mentions={"users": [rec["id"]]} if first else {"parse": []})
    msg, tid = _thread_post(user, rec, "fuelThread", ch, "fuel", payload, token)
    _set_user(user, fuelThread=tid, fuelMsg=(msg or {}).get("id"), fuelError=None)


def keep_open(token=None):
    """Discord archives a thread after a quiet week, which hides it: open everyone's fuel thread again (once a day)."""
    token = token or env()["token"]
    if not token:
        return 0
    n = 0
    for user, rec in sorted(_data()["users"].items()):
        if not (rec.get("fuel") and rec.get("fuelThread") and store.user_exists(user)):
            continue
        try:
            th = call("GET", f"/channels/{rec['fuelThread']}", token=token)
            if (th.get("thread_metadata") or {}).get("archived"):
                call("PATCH", f"/channels/{rec['fuelThread']}", {"archived": False}, token=token)
                n += 1
        except DiscordError as e:
            if e.status == 404 or e.code == 10003:   # deleted: make it again with its buttons
                _set_user(user, fuelThread=None, fuelMsg=None)
                try:
                    fuel_panel(user)
                except Exception as x:
                    _set_user(user, fuelError=_explain(x))
        except Exception as x:
            print(f"[fuel] {user}: {_explain(x)}", flush=True)
    with store._lock:
        d = _data()
        d["config"]["keptOpen"] = date.today().isoformat()
        _save(d)
    return n


def _money(v):
    m = re.search(r"\d+(?:\.\d+)?|\.\d+", str(v or "").replace(",", ""))
    return float(m.group()) if m else 0.0


def _float(v):
    m = re.search(r"\d+(?:\.\d+)?|\.\d+", str(v or "").replace(",", ""))
    return float(m.group()) if m else None


def fuel_rows(ws):
    """A copy of fuelRows (ui/fuel.js): fill-ups oldest first with miles since the one before and MPG on full tanks."""
    lst = [x for x in ws.get("fuel") or [] if isinstance(x, dict)]
    lst.sort(key=lambda x: (_float(x.get("mileage")) or 0, str(x.get("date") or "")))
    out, last_full, gal_since, prev = [], None, 0.0, None
    for x in lst:
        mi, gal, cost = _float(x.get("mileage")), _float(x.get("gallons")), _money(x.get("cost"))
        r = {"x": x, "mi": mi, "gal": gal, "cost": cost, "mpg": None, "ppg": cost / gal if gal else None,
             "miles": mi - prev["mi"] if prev and prev["mi"] is not None and mi is not None else None}
        gal_since += gal or 0
        if x.get("full"):
            if last_full and last_full["mi"] is not None and mi is not None and gal_since > 0 and mi > last_full["mi"]:
                r["mpg"] = (mi - last_full["mi"]) / gal_since
            last_full, gal_since = r, 0.0
        prev = r
        out.append(r)
    return out


def _write_ws(user, car_id, change):
    """Change a car's workspace like a save from the app would (rev + 1, activity logged); `change(ws)` edits the copy."""
    old = store.get_workspace(car_id)
    ws = copy.deepcopy(old)
    out = change(ws)
    ws["rev"] = int(old.get("rev") or 0) + 1
    store.write_json(os.path.join(store.car_dir(car_id), "workspace.json"), ws)
    try:
        store.log_activity(car_id, user, store.workspace_changes(old, ws))
    except Exception as x:
        print(f"[activity] {car_id}: {x}", flush=True)
    return out


def log_fill(user, car_id, odo, gallons, cost, full=True, notes=""):
    """A fill-up from Discord, like + Log a fill-up in the app (also raises the car's odometer). Returns its fuel row."""
    with store._lock:
        car = store.load_car(car_id)
        if store.access(user, car) not in ("owner", "edit"):
            raise store.Denied("you can only view that car, so you can't log fuel for it")
        stamp = store._iso_ms()
        x = {"id": secrets.token_hex(6), "date": date.today().isoformat(), "mileage": str(odo), "gallons": f"{gallons:g}",
             "cost": f"${cost:.2f}" if cost else "", "full": bool(full), "station": "", "notes": str(notes or "")[:500],
             "by": user, "created": stamp, "updated": stamp}
        _write_ws(user, car_id, lambda ws: ws.setdefault("fuel", []).append(x))
        cur = _num(car.get("mileage"))
        if cur is None or odo > cur:
            car["mileage"] = str(odo)
            store.save_car(car)
    return next(r for r in fuel_rows(store.get_workspace(car_id)) if r["x"]["id"] == x["id"])


def undo_fill(user, car_id, fid, prev=None):
    """Undo from Discord: the fill-up goes to the car's trash (Garage › Trash… puts it back). `prev` = the odometer before it,
    put back when the fill-up was what raised it (so a mistyped 140,200 doesn't stay on the car)."""
    with store._lock:
        car = store.load_car(car_id)
        if store.access(user, car) not in ("owner", "edit"):
            raise store.Denied("you can only view that car")

        def change(ws):
            x = next((f for f in ws.get("fuel") or [] if isinstance(f, dict) and f.get("id") == fid), None)
            if not x:
                return False
            stamp = store._iso_ms()
            ws["fuel"] = [f for f in ws["fuel"] if f is not x]
            ws.setdefault("deleted", {})[fid] = stamp
            ws["trash"] = [{"id": "t-" + fid, "kind": "fuel", "rec": x, "at": stamp, "by": user, "updated": stamp}] + \
                          [t for t in ws.get("trash") or [] if isinstance(t, dict) and t.get("id") != "t-" + fid]
            ws["deleted"].pop("t-" + fid, None)
            return x
        x = _write_ws(user, car_id, change)
        if x and prev is not None and _num(car.get("mileage")) == _num(x.get("mileage")) and prev < _num(car.get("mileage")):
            car["mileage"] = str(prev)
            store.save_car(car)
        return bool(x)


def _fuel_act(it, user, act, car_id, fid, prev=None):
    car = store.load_car(car_id)
    role = store.access(user, car)
    if not role:
        return _reply("You can't open that car in Peeg any more.")
    if role not in ("owner", "edit"):
        return _reply("You can only view that car, so you can't log fuel for it.")
    name = str(car.get("name") or car_id)
    rows = fuel_rows(store.get_workspace(car_id))
    last = max((r["mi"] for r in rows if r["mi"] is not None), default=None)
    if act == "f":   # the form
        odo = {"type": 4, "custom_id": "odo", "label": "Odometer (miles)", "style": 1, "required": True, "max_length": 9,
               "placeholder": f"last fill-up {int(last):,}" if last is not None else "e.g. 142530"}
        field = lambda cid, label, req, n, ph="", value=None: {"type": 1, "components": [dict(
            {"type": 4, "custom_id": cid, "label": label, "style": 1, "required": req, "max_length": n, "placeholder": ph},
            **({"value": value} if value else {}))]}
        return {"type": 9, "data": {"custom_id": f"pg:fm:{car_id}", "title": f"Fill-up: {name}"[:45], "components": [
            {"type": 1, "components": [odo]},
            field("gal", "Gallons", True, 8, "e.g. 14.2"),
            field("cost", "Total cost, or per gallon like 3.459/gal", False, 20, "e.g. 49.12"),
            field("full", "Filled the tank? (yes / no)", False, 5, "", "yes"),
            field("notes", "Station or notes (optional)", False, 200, "e.g. Costco, 93 octane")]}}
    cars = _fuel_cars(user, _data()["users"].get(user) or {})
    if act == "fu":   # Undo
        if not fid or not undo_fill(user, car_id, fid, int(prev) if prev else None):
            return _reply("That fill-up isn't in Peeg any more.")
        msg = it.get("message") or {}
        return {"type": 7, "data": {"content": str(msg.get("content") or "") + "\n**Undone**: moved to the car's trash in Peeg.",
                                    "components": _car_rows(cars), "allowed_mentions": {"parse": []}}}
    vals = _values((it.get("data") or {}).get("components") or [])
    again = "Tap the car again to fix it."
    raw = str(vals.get("odo") or "").strip()
    odo = _num(raw)
    if odo is None or not re.fullmatch(r"[\d,. ]+(mi|miles)?", raw.lower()):
        return _reply(f"The odometer should be a number of miles, like 142530. {again}")
    if last is not None and odo < last:
        return _reply(f"{odo:,} mi is lower than the last fill-up on the {name} ({int(last):,} mi). {again} "
                      "(If it's right, log it in Peeg › Fuel & mileage.)")
    gal = _float(vals.get("gal"))
    if not gal or gal > 500 or not re.fullmatch(r"[\d,. ]+(g|gal|gallons?)?", str(vals.get("gal") or "").strip().lower()):
        return _reply(f"Gallons should be a number like 14.2. {again}")
    craw = str(vals.get("cost") or "").strip().lower()
    cost = _float(craw) or 0.0
    if craw and (not cost or not re.fullmatch(r"\$? ?[\d,.]+ ?(\$)?( ?(/|per|a) ?(g|gal|gallon))?", craw)):
        return _reply(f"The cost should be a total like 49.12 or a price per gallon like 3.459/gal. {again}")
    ppg = bool(re.search(r"(/|per|a) ?g", craw))
    total = round(cost * gal, 2) if ppg else cost
    full = not str(vals.get("full") or "yes").strip().lower().startswith("n")
    before = _num(car.get("mileage"))
    r = log_fill(user, car_id, odo, gal, total, full, str(vals.get("notes") or "").strip())
    bits = [f"{gal:g} gal"]
    if total:
        bits.append(f"${total:.2f} (${total / gal:.3f}/gal)")
    bits.append(f"{odo:,} mi" + (f" ({int(r['miles']):,} since the last one)" if r["miles"] is not None else ""))
    if r["mpg"] is not None:
        tail = f"**{r['mpg']:.1f} MPG**"
    elif not full:
        tail = "partial fill: it counts toward the next full tank's MPG"
    else:
        tail = "MPG shows from the next full tank"
    text = f"**Fill-up logged** on the {name}: " + " · ".join(bits) + f" · {tail}"
    return {"type": 4, "data": {"content": text[:1900], "allowed_mentions": {"parse": []},
                                "components": _car_rows(cars, [{"type": 2, "style": 2, "label": "Undo", "custom_id": f"pg:fu:{car_id}:{r['x']['id']}" + (f":{before}" if before is not None else "")}])}}


def test(user):
    e = env()
    if not e["token"]:
        raise ValueError("the bot isn't set up yet (GARAGE_DISCORD_TOKEN)")
    d = _data()
    rec = copy.deepcopy(d["users"].get(user) or {})
    if not rec.get("id"):
        raise ValueError("link your Discord account first")
    if rec.get("mode") not in ("dm", "thread"):
        raise ValueError("pick a direct message or your thread first")
    mention = rec["id"] if rec["mode"] == "thread" else None
    payload = {"content": (f"<@{mention}> " if mention else "") + "Peeg reminders work. You'll get a message here when maintenance on "
               "your cars is due soon or overdue, with Mark done and Snooze buttons.",
               "allowed_mentions": {"users": [mention]} if mention else {"parse": []}}
    try:
        _deliver(user, rec, payload, e["token"], d["config"])
    except Exception as x:
        _set_user(user, error=_explain(x), errorAt=store.now())
        raise ValueError(_explain(x))
    _set_user(user, error=None, pauseUntil=0)
    return {"ok": True, "where": "your thread" if rec["mode"] == "thread" else "a direct message"}


# ---------------------------------------------------------------- linking (OAuth2)
_STATES = {}   # state → (user, expires, redirect_uri)


def link_url(user, origin):
    e = env()
    if not (e["app_id"] and e["client_secret"]):
        raise ValueError("Discord sign-in isn't set up yet (an admin adds GARAGE_DISCORD_APP_ID and GARAGE_DISCORD_CLIENT_SECRET)")
    for k in [k for k, v in _STATES.items() if v[1] < time.time()]:
        _STATES.pop(k, None)
    state = secrets.token_urlsafe(24)
    redirect = origin + "/api/discord/callback"
    _STATES[state] = (user, time.time() + 600, redirect)
    return (os.environ.get("GARAGE_DISCORD_AUTHORIZE") or AUTHORIZE) + "?" + urllib.parse.urlencode(
        {"client_id": e["app_id"], "response_type": "code", "redirect_uri": redirect, "scope": "identify", "state": state, "prompt": "none"})


def link_finish(user, state, code, origin=None):
    st = _STATES.pop(state or "", None)
    if not st or st[0] != user or st[1] < time.time():
        raise store.Denied("that Discord sign-in expired or was for someone else; click Link Discord again")
    e = env()
    tok = call("POST", "/oauth2/token", form={"client_id": e["app_id"], "client_secret": e["client_secret"], "grant_type": "authorization_code",
                                              "code": code or "", "redirect_uri": st[2]})
    who = call("GET", "/users/@me", bearer=tok["access_token"])
    try:   # we only needed the name: hand the token back
        call("POST", "/oauth2/token/revoke", form={"token": tok["access_token"], "client_id": e["app_id"], "client_secret": e["client_secret"]})
    except Exception:
        pass
    did = str(who.get("id") or "")
    if not ID_RE.fullmatch(did):
        raise ValueError("Discord didn't say who you are")
    name = str(who.get("global_name") or who.get("username") or did)[:64]
    with store._lock:
        d = _data()
        other = next((u for u, r in d["users"].items() if r.get("id") == did and u != user), None)
        if other:
            raise store.Denied("that Discord account is already linked to another Peeg account")
        rec = d["users"].get(user) or {}
        if rec.get("id") and rec["id"] != did:
            rec["thread"] = None   # a different Discord account: its thread was for the old one
        rec.update({"id": did, "name": name, "username": str(who.get("username") or "")[:64], "linked": store.now(), "error": None})
        rec.setdefault("mode", "thread" if d["config"].get("channel") else "dm")
        rec.setdefault("cars", None)
        d["users"][user] = rec
        if origin and not d["config"].get("base"):
            d["config"]["base"] = origin
        _save(d)
    return name


# ---------------------------------------------------------------- admins
def admin_view(origin):
    d = _data()
    e = env()
    return {"ready": ready(), "appId": e["app_id"],
            "config": {k: d["config"].get(k) for k in ("channel", "channelName", "guild", "fuelChannel", "fuelChannelName", "base", "lastRun")},
            "urls": {"interactions": origin + "/api/discord/interactions", "redirect": origin + "/api/discord/callback",
                     "invite": f"https://discord.com/oauth2/authorize?client_id={e['app_id']}&scope=bot&permissions={PERMISSIONS}" if e["app_id"] else None},
            "hours": list(_hours()),
            "people": [{"user": u, "name": r.get("name"), "mode": r.get("mode", "off"), "thread": bool(r.get("thread")),
                        "error": r.get("error") or r.get("fuelError"), "fuel": bool(r.get("fuel")), "fuelThread": bool(r.get("fuelThread")),
                        "linked": r.get("linked")} for u, r in sorted(d["users"].items()) if store.user_exists(u)]}


def _channel_info(ch):
    """A text channel ID → (name, guild id), checked with the bot token."""
    if not ID_RE.fullmatch(ch):
        raise ValueError("a channel ID is a long number (Developer Mode › right-click the channel › Copy Channel ID)")
    token = env()["token"]
    if not token:
        raise ValueError("set GARAGE_DISCORD_TOKEN first, so Peeg can check the channel")
    try:
        info = call("GET", f"/channels/{ch}", token=token)
    except Exception as x:
        raise ValueError(f"can't open that channel: {_explain(x)}")
    if info.get("type") != 0 or not info.get("guild_id"):
        raise ValueError("that isn't a text channel of a server (private threads need a normal text channel)")
    return str(info.get("name") or ch)[:100], str(info["guild_id"])


def admin_save(body, origin):
    body = body if isinstance(body, dict) else {}
    upd = {}
    if "channel" in body:
        ch = str(body["channel"] or "").strip()
        if ch:
            name, guild = _channel_info(ch)
            upd.update(channel=ch, channelName=name, guild=guild)
        else:
            upd.update(channel=None, channelName=None, guild=None)
    if "fuelChannel" in body:   # empty = fuel threads go in the alerts channel
        ch = str(body["fuelChannel"] or "").strip()
        upd.update(fuelChannel=ch or None, fuelChannelName=_channel_info(ch)[0] if ch else None)
    if "base" in body:
        b = str(body["base"] or "").strip().rstrip("/")
        if b and not re.fullmatch(r"https?://[A-Za-z0-9.-]+(:\d+)?", b):
            raise ValueError("the site address looks like https://garage.example.com")
        upd["base"] = b or origin
    with store._lock:
        d = _data()
        if upd.get("channel") != d["config"].get("channel") and "channel" in upd:
            for r in d["users"].values():   # threads belong to the old channel
                r["thread"] = None
        was = _fuel_channel(d["config"])
        d["config"].update(upd)
        if _fuel_channel(d["config"]) != was:
            for r in d["users"].values():
                r["fuelThread"] = r["fuelMsg"] = None
            repost = [u for u, r in d["users"].items() if r.get("fuel") and store.user_exists(u)]
        else:
            repost = []
        _save(d)
    for u in repost:   # their fuel threads move to the new channel
        try:
            fuel_panel(u)
        except Exception as x:
            _set_user(u, fuelError=_explain(x))
    return admin_view(origin)


def admin_check():
    """Is the bot token good, and can it see the alerts channel?"""
    e, d = env(), _data()
    out = {"bot": None, "channel": None, "fuelChannel": None, "error": None}
    if not e["token"]:
        out["error"] = "GARAGE_DISCORD_TOKEN isn't set"
        return out
    try:
        b = call("GET", "/users/@me", token=e["token"])
        out["bot"] = b.get("global_name") or b.get("username")
        if d["config"].get("channel"):
            c = call("GET", f"/channels/{d['config']['channel']}", token=e["token"])
            out["channel"] = c.get("name")
        if d["config"].get("fuelChannel"):
            out["fuelChannel"] = call("GET", f"/channels/{d['config']['fuelChannel']}", token=e["token"]).get("name")
    except Exception as x:
        out["error"] = _explain(x)
    return out


# ---------------------------------------------------------------- the check
def run(now=None):
    """One pass over everyone who turned reminders on. Returns { sent, errors, skipped? }."""
    now = now or datetime.now()
    token = env()["token"]
    if not token:
        return {"sent": 0, "errors": 0, "skipped": "no bot token"}
    today = now.date().isoformat()
    d = _data()
    cfg, users, sent, snooze = d["config"], d["users"], d["sent"], d["snooze"]
    total = {"sent": 0, "errors": 0}
    clear = set()
    for user, rec in sorted(users.items()):
        if rec.get("mode") not in ("dm", "thread") or not rec.get("id") or not store.user_exists(user):
            continue
        if (rec.get("pauseUntil") or 0) > time.time():
            continue
        jobs = []
        for cid in _cars_of(user, rec):
            car = store.load_car(cid)
            if not car or not store.access(user, car):
                continue
            ws = store.get_workspace(cid)
            for item in ws.get("schedule") or []:
                if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", item["id"]):
                    continue
                k = f"{user}|{cid}|{item['id']}"
                s = status(item, ws, car, now)
                if s["st"] not in ("soon", "overdue"):
                    if k in sent:
                        clear.add(k)
                    continue
                if (snooze.get(k) or "") > today:
                    continue
                prev, key = sent.get(k), _key(s)
                if prev and prev.get("key") == key and prev.get("st") in (s["st"], "overdue"):
                    if not (s["st"] == "overdue" and time.time() - (prev.get("at") or 0) >= WEEK):
                        continue
                jobs.append((k, car, item, s, key))
        jobs.sort(key=lambda j: (j[3]["st"] != "overdue", j[1]["id"]))
        for k, car, item, s, key in jobs[:PER_RUN]:
            r = copy.deepcopy(rec)
            try:
                msg, ch = _deliver(user, r, message(car, item, s, cfg.get("base"), r["id"] if r["mode"] == "thread" else None), token, cfg)
            except Exception as x:
                total["errors"] += 1
                _set_user(user, error=_explain(x), errorAt=store.now(), pauseUntil=time.time() + 3600)
                print(f"[reminders] {user}: {_explain(x)}", flush=True)
                break
            rec["thread"] = r.get("thread")
            total["sent"] += 1
            with store._lock:
                dd = _data()
                dd["sent"][k] = {"st": s["st"], "key": key, "at": time.time(), "msg": (msg or {}).get("id"), "ch": ch}
                dd["snooze"].pop(k, None)
                if user in dd["users"]:
                    dd["users"][user]["error"] = None
                _save(dd)
            time.sleep(0.3 if os.environ.get("GARAGE_DISCORD_API") else 1.2)   # stay well under Discord's per-channel limit
    with store._lock:
        dd = _data()
        for k in clear:
            dd["sent"].pop(k, None)
        old = time.time() - 120 * 86400
        for k in [k for k, v in dd["sent"].items() if (v.get("at") or 0) < old]:
            del dd["sent"][k]
        for k in [k for k, v in dd["snooze"].items() if v < today]:
            del dd["snooze"][k]
        dd["config"]["lastRun"] = {"at": store.now(), **total}
        _save(dd)
    return total


def _loop():
    time.sleep(90)
    while True:
        try:
            h0, h1 = _hours()
            if h0 <= datetime.now().hour < h1 and env()["token"]:
                r = run()
                if r["sent"] or r["errors"]:
                    print(f"[reminders] sent {r['sent']}, {r['errors']} failed", flush=True)
                if _data()["config"].get("keptOpen") != date.today().isoformat():
                    keep_open()
        except Exception as e:
            print(f"[reminders] check failed: {e!r}", flush=True)
        time.sleep(15 * 60)


def start():
    if os.environ.get("GARAGE_REMINDERS", "").lower() == "off":
        return
    threading.Thread(target=_loop, name="reminders", daemon=True).start()


# ---------------------------------------------------------------- buttons (Discord → /api/discord/interactions)
def snooze(user, car_id, sid, days=7):
    until = (date.today() + timedelta(days=days)).isoformat()
    with store._lock:
        d = _data()
        d["snooze"][f"{user}|{car_id}|{sid}"] = until
        d["sent"].pop(f"{user}|{car_id}|{sid}", None)   # once the snooze is over it's sent again
        _save(d)
    return until


def log_done(user, car_id, sid, odo=None, notes=""):
    """Mark done from Discord: a service-history entry that counts for the schedule item (like Log done in the app)."""
    with store._lock:
        car = store.load_car(car_id)
        if store.access(user, car) not in ("owner", "edit"):
            raise store.Denied("you can only view that car, so you can't log work on it")
        old = store.get_workspace(car_id)
        ws = copy.deepcopy(old)
        item = next((x for x in ws.get("schedule") or [] if isinstance(x, dict) and x.get("id") == sid), None)
        if not item:
            raise ValueError("that maintenance item was deleted in Peeg")
        stamp = store._iso_ms()
        e = {"id": secrets.token_hex(6), "date": date.today().isoformat(), "time": "", "end": "", "mileage": str(odo) if odo is not None else "",
             "title": str(item.get("title") or "Maintenance"), "by": "me", "who": "", "status": "done", "kind": "maintenance", "cost": "",
             "parts": [item["part"]] if item.get("part") else [], "notes": str(notes or "")[:2000],
             "log": [{"at": stamp, "text": "Marked done from Discord"}], "refs": {}, "created": stamp, "updated": stamp, "buyer": user, "sched": [sid]}
        ws.setdefault("history", []).insert(0, e)
        ws["rev"] = int(old.get("rev") or 0) + 1
        store.write_json(os.path.join(store.car_dir(car_id), "workspace.json"), ws)
        try:
            store.log_activity(car_id, user, store.workspace_changes(old, ws))
        except Exception as x:
            print(f"[activity] {car_id}: {x}", flush=True)
        cur = _num(car.get("mileage"))
        if odo is not None and (cur is None or odo > cur):
            car["mileage"] = str(odo)
            store.save_car(car)
    return e


def _values(node, out=None):
    """custom_id → value of every text input in a modal submit (action rows or label components)."""
    out = {} if out is None else out
    if isinstance(node, dict):
        if "custom_id" in node and "value" in node:
            out[node["custom_id"]] = node["value"]
        for v in node.values():
            _values(v, out)
    elif isinstance(node, list):
        for v in node:
            _values(v, out)
    return out


def _reply(text):
    return {"type": 4, "data": {"content": text, "flags": 64}}   # only the person who clicked sees it


def _update(it, note):
    """Edit the reminder: keep its text, add what happened, and take the Mark done / Snooze buttons off."""
    msg = it.get("message") or {}
    content = re.sub(r"^<@!?\d+>\s*", "", str(msg.get("content") or ""))
    links = [{"type": 1, "components": [b for b in row.get("components") or [] if b.get("style") == 5]}
             for row in msg.get("components") or [] if isinstance(row, dict)]
    return {"type": 7, "data": {"content": (content + "\n" if content else "") + f"**{note}**", "embeds": msg.get("embeds") or [],
                                "components": [r for r in links if r["components"]], "allowed_mentions": {"parse": []}}}


def interaction(raw, signature, timestamp):
    """→ (HTTP status, answer). Everything is refused unless Discord signed it with the app's key."""
    pk = env()["public_key"]
    try:
        ok = bool(pk) and ed25519.verify(bytes.fromhex(pk), timestamp.encode() + raw, bytes.fromhex(signature))
    except ValueError:
        ok = False
    if not ok:
        return 401, {"error": "invalid request signature"}
    try:
        it = json.loads(raw)
    except ValueError:
        return 400, {"error": "bad json"}
    if it.get("type") == 1:   # Discord checking the endpoint
        return 200, {"type": 1}
    try:
        return 200, _act(it)
    except (store.Denied, ValueError) as e:
        return 200, _reply(f"Peeg: {e}")
    except Exception as e:
        print(f"[reminders] button failed: {e!r}", flush=True)
        return 200, _reply("Peeg ran into a problem with that. Try it in Peeg instead.")


def _act(it):
    data = it.get("data") or {}
    cid = str(data.get("custom_id") or "")
    m = re.fullmatch(r"pg:(d|s|dm):([a-z0-9][a-z0-9_-]{0,40}):([A-Za-z0-9_-]{1,40})", cid)
    f = re.fullmatch(r"pg:(f|fm|fu):([a-z0-9][a-z0-9_-]{0,40})(?::([A-Za-z0-9_-]{1,40}))?(?::(\d{1,9}))?", cid)
    if not (m or f):
        return _reply("That button isn't one of Peeg's any more.")
    who = (it.get("member") or {}).get("user") or it.get("user") or {}
    user = _user_by_discord(str(who.get("id") or ""))
    if not user:
        return _reply("This Discord account isn't linked to Peeg. In Peeg: your name › Notifications › Link Discord.")
    if f:
        return _fuel_act(it, user, *f.groups())
    act, car_id, sid = m.groups()
    car = store.load_car(car_id)
    role = store.access(user, car)
    if not role:
        return _reply("You can't open that car in Peeg any more.")
    ws = store.get_workspace(car_id)
    item = next((x for x in ws.get("schedule") or [] if isinstance(x, dict) and x.get("id") == sid), None)
    if not item:
        return _update(it, "This maintenance item was deleted in Peeg.")
    if act == "s":
        until = snooze(user, car_id, sid)
        return _update(it, f"Snoozed until {date.fromisoformat(until).strftime('%a %b %d').replace(' 0', ' ')} by {_display(user)}.")
    if role not in ("owner", "edit"):
        return _reply("You can only view that car, so you can't log work on it.")
    title = str(item.get("title") or "Maintenance")
    if act == "d":   # ask for the odometer
        odo = {"type": 4, "custom_id": "odo", "label": "Odometer (miles)", "style": 1, "required": False, "max_length": 9, "placeholder": "e.g. 142310"}
        if _num(car.get("mileage")) is not None:
            odo["value"] = str(_num(car.get("mileage")))
        return {"type": 9, "data": {"custom_id": f"pg:dm:{car_id}:{sid}", "title": f"Done: {title}"[:45], "components": [
            {"type": 1, "components": [odo]},
            {"type": 1, "components": [{"type": 4, "custom_id": "notes", "label": "Notes (optional)", "style": 2, "required": False, "max_length": 1000}]}]}}
    vals = _values(data.get("components") or [])
    raw = str(vals.get("odo") or "").strip()
    odo = _num(raw)
    if raw and (odo is None or not re.fullmatch(r"[\d,. ]+(mi|miles)?", raw.lower())):
        return _reply("The odometer should be a number of miles, like 142310. Click Mark done again.")
    e = log_done(user, car_id, sid, odo, str(vals.get("notes") or "").strip())
    when = date.fromisoformat(e["date"]).strftime("%b %d").replace(" 0", " ")
    return _update(it, f"Done: logged in the service history by {_display(user)} on {when}" + (f" at {odo:,} mi." if odo is not None else "."))
