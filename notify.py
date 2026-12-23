"""Maintenance reminders on Discord (owner request 41).

A background thread (`start()`, like backup.py) checks every car's maintenance schedule every 15 minutes during the day and sends a
message when an item becomes due soon, again when it's overdue, then once a week while it stays overdue. Each person picks how:
a direct message from the bot, or pings in their own private thread of the alerts channel (one thread per person, made by the
bot the first time). Messages carry Mark done (asks for the odometer, logs the job in the service history) and Snooze a week
buttons; Discord sends those clicks to /api/discord/interactions, signed with the app's key (ed25519.py).

Which items (request 43): each person ticks "Remind me on Discord" per maintenance item (`users[].watch`); the first time someone
without a `watch` list is seen it's made from their old car choice (every item on those cars), so nobody went quiet. Ticking an item
sends a confirmation; Example sends what its reminder looks like (buttons greyed out).

Shared threads (request 44): someone who can edit a car can give it one shared private thread in the alerts channel. Everyone who
can open the car, has linked Discord and hasn't turned reminders off is in it; its reminders go there (instead of each person's DM or
own thread) and tag the people who have that item's bell on. Snooze there snoozes it for everybody (`snooze["@car|item"]`).

Patch notes (request 43): patches.json (in the repo, newest first) holds a short note per Peeg update. After a start the bot posts the
ones it hasn't posted yet in #peeg_patches (found by name in the bot's servers, or the channel an admin set); the very first time only
the newest one.

Fuel log (owner request 42): anyone linked can turn on their own private fuel thread (in the fuel channel, or the alerts channel
when no separate one is set). The bot posts a button per car there; a tap opens a short form (odometer, gallons, cost, full tank?,
notes) that logs the fill-up in the car's fuel log like the app does, and the answer (with MPG) carries the car buttons again, so
the newest message always has them. Undo moves the fill-up to the car's trash. Fuel threads are kept open (Discord archives a
thread after a quiet week) by a daily check.

Mileage check-in (request 55): mileage-based items only come due when someone tells Peeg the odometer. When a car's mileage hasn't
changed for about a month, its owner gets one message with a button that opens a one-field form (and "Hasn't moved" for a parked car);
at most one a month per car. On for everyone with reminders on and a mileage-based item ticked; `users[].checkin` = false turns it off.

People connect their Discord account with "Link Discord" (OAuth2, scope `identify`: only their Discord id and name are kept).
Everything goes through Discord's web API with urllib; the only other connection is one short gateway login per server start
(Discord wants a bot to have connected once before it sends messages).

Secrets come from the environment (never stored in the data folder, so backups don't hold them):
GARAGE_DISCORD_TOKEN (bot token), GARAGE_DISCORD_APP_ID, GARAGE_DISCORD_PUBLIC_KEY, GARAGE_DISCORD_CLIENT_SECRET.
GARAGE_DISCORD_API overrides https://discord.com/api/v10 (tests; also skips the gateway login). GARAGE_REMINDER_HOURS = "9-21"
(local hours reminders may go out; the container's TZ). GARAGE_REMINDERS=off stops the thread.

data/notify.json = { "config": { channel, channelName, guild, fuelChannel, fuelChannelName, base, lastRun, keptOpen,
                                   patchChannel, patchChannelName, patchAuto, patchLast, patchAt, patchError, patchTry },
                     "users": { account: { id, name, linked, mode: off|dm|thread, cars: [carId] | null (= the cars you own),
                                           thread, error, errorAt, pauseUntil,
                                           watch: { carId: [item id] } (request 43; cars is only its seed now),
                                           checkin: false (no mileage check-in; missing = on),
                                           fuel: bool, fuelCars: [carId] | null (= the cars you own), fuelThread, fuelMsg, fuelError } },
                     "cars": { carId: { on, by, at, thread, members: [Discord id], error, errorAt, pauseUntil } } (request 44),
                     "odo": { carId: { mi, since (epoch: when that reading was first seen / last confirmed), asked } } (request 55),
                     "sent": { "account|car|item" or "@car|item": { st, key, at, msg, ch } },
                     "snooze": { "account|car|item" or "@car|item": "YYYY-MM-DD" } }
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
ROUGH_MAX = 1095   # no rough date for a mileage item that's further off than this (days)
CHECKIN = 30 * 86400   # ask for the odometer when it hasn't changed for this long, and not more often than this
ODO_SPARE, ODO_PER_DAY = 3000, 150   # how far a reading may jump: same as ui/odo.js
PER_RUN = 10   # at most this many reminders per person per check (the first check after turning it on can find a backlog)
# bot permissions for the invite link: View Channel, Send Messages, Embed Links, Read Message History, Manage Threads,
# Create Private Threads, Send Messages in Threads
PERMISSIONS = (1 << 10) | (1 << 11) | (1 << 14) | (1 << 16) | (1 << 34) | (1 << 36) | (1 << 38)
ID_RE = re.compile(r"\d{15,22}")
COLORS = {"overdue": 0xE5484D, "soon": 0xFFCD05}
ITEM_RE = re.compile(r"[A-Za-z0-9_-]{1,40}")
PATCHES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "patches.json")
PATCH_NAMES = ("peeg_patches", "peeg-patches")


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
    for k in ("config", "users", "cars", "sent", "snooze"):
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
    return store.miles_of(v)


def _add_months(d, months):
    """Like JavaScript's setMonth: Jan 31 + 1 month runs over into March."""
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    m += 1
    last = calendar.monthrange(y, m)[1]
    return date(y, m, d.day) if d.day <= last else date(y, m, last) + timedelta(days=d.day - last)


# winter / summer tires (owner request 51): a schedule item with `season` = { winter: "MM-DD", summer: "MM-DD", on, at }; logged
# switches are history entries with `tires`. A copy of seasonNow / tiresOn / seasonStatus in ui/maint.js: keep them in step.
SEASON_DEF = {"winter": "11-01", "summer": "04-15"}


def _md(v, k):
    try:
        if re.fullmatch(r"\d\d-\d\d", str(v or "")):
            date.fromisoformat(f"2024-{v}")
            return v
    except ValueError:
        pass
    return SEASON_DEF[k]


def season_now(sea, today):
    """which set should be on `today` (want), since when (prev), and the next switch date"""
    marks = sorted((date.fromisoformat(f"{y}-{_md(sea.get(k), k)}"), k) for y in (today.year - 1, today.year, today.year + 1)
                   for k in ("winter", "summer"))
    prev = [m for m in marks if m[0] <= today][-1]
    nxt = next(m for m in marks if m[0] > today)
    return {"want": prev[1], "prev": prev[0], "next": nxt[0]}


def tires_on(item, done):
    """the set on the car: the newest logged switch, or the hand pick when that's newer"""
    sea = item.get("season") or {}
    e = next((x for x in done if x.get("tires") in ("winter", "summer")), None)
    hand = sea.get("on") if sea.get("on") in ("winter", "summer") else None
    if e and (not (hand and sea.get("at")) or str(e.get("created") or e.get("date") or "") >= str(sea.get("at"))):   # recorded last wins
        return e["tires"]
    return hand


def _season_status(item, done, now):
    sea = item.get("season") or {}
    last = {"date": str(done[0].get("date") or ""), "mileage": _num(done[0].get("mileage")), "entry": done[0].get("id")} if done else None
    on, n = tires_on(item, done), season_now(sea, now.date())
    out = {"last": last, "dueMiles": None, "leftMi": None, "tires": True, "on": on}
    if not on:
        return {**out, "dueDate": None, "leftDays": None, "st": "unknown", "put": n["want"]}
    late = on != n["want"]
    d = n["prev"] if late else n["next"]
    left = math.floor((datetime(d.year, d.month, d.day, 12) - now).total_seconds() / 86400 + 0.5)
    other = "summer" if on == "winter" else "winter"
    st = ("overdue" if left < 0 else "soon") if late else ("soon" if left <= 30 else "ok")
    return {**out, "dueDate": d.isoformat(), "leftDays": left, "put": n["want"] if late else other, "st": st}


def paper_status(item, now=None):
    """Paperwork that runs out (request 57): a glovebox entry with `expires`. Same rule as paperStatus in ui/glovebox.js."""
    now = now or datetime.now()
    out = {"last": None, "dueMiles": None, "leftMi": None, "paper": True}
    try:
        d = date.fromisoformat(str(item.get("expires") or ""))
        left = math.floor((datetime(d.year, d.month, d.day, 12) - now).total_seconds() / 86400 + 0.5)
    except (ValueError, OverflowError):
        return {**out, "dueDate": None, "leftDays": None, "st": "unknown"}
    return {**out, "dueDate": d.isoformat(), "leftDays": left, "st": "overdue" if left < 0 else "soon" if left <= 30 else "ok"}


def pace(ws, car):
    """(miles a day over about the last year, the day the odometer's reading is from) or None: milesPerDay / pace in ui/odo.js"""
    rs = _readings(ws)
    if not rs:
        return None
    end = rs[-1]
    first = next(r for r in rs if (end[0] - r[0]).days <= 400)
    days = (end[0] - first[0]).days
    if days < 30 or end[1] <= first[1]:
        return None
    odo = _num(car.get("mileage"))
    return (end[1] - first[1]) / days, next((r[0] for r in reversed(rs) if r[1] == odo), None)


def rough_date(left_mi, ws, car, today):
    """About when a mileage item comes up, going by how much the car is driven (request 57); None when that can't be told or is far off"""
    p = pace(ws, car) if left_mi is not None and left_mi > 0 else None
    if not p:
        return None
    days = left_mi / p[0]
    if days > ROUGH_MAX:
        return None
    return max(today, (p[1] or today) + timedelta(days=int(days + 0.5))).isoformat()


def status(item, ws, car, now=None):
    """{ last: {date, mileage, entry} | None, dueMiles, dueDate, leftMi, leftDays, rough, st: ok | soon | overdue | unknown }"""
    now = now or datetime.now()
    if "expires" in item:
        return paper_status(item, now)
    sid = item.get("id")
    done = [e for e in ws.get("history") or [] if isinstance(e, dict) and e.get("status") == "done" and sid in (e.get("sched") or [])]
    done.sort(key=lambda e: (str(e.get("date") or ""), str(e.get("time") or ""), str(e.get("created") or "")), reverse=True)
    if isinstance(item.get("season"), dict):
        return _season_status(item, done, now)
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
        except (ValueError, OverflowError):   # not a date, or 999999 months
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
    return {"last": last, "dueMiles": due_mi, "dueDate": due_date, "leftMi": left_mi, "leftDays": left_days,
            "rough": rough_date(left_mi, ws, car, now.date()), "st": s}


def rough_text(s, today=None):
    """" (around Mar 10)" / " (around March)" after "in 2,400 mi": roughText in ui/maint.js"""
    if not s.get("rough"):
        return ""
    today = today or date.today()
    d = date.fromisoformat(s["rough"])
    left = (d - today).days
    return (" (any day now)" if left < 4 else f" (around {d:%b} {d.day})" if left <= 45
            else f" (around {d:%B})" if left < 300 else f" (around {d:%B} {d.year})")


def due_text(s):
    """Same as dueText in ui/maint.js: once either side is past, only the late part is said."""
    if s.get("tires"):
        if s["st"] == "unknown":
            return "Pick which set is on"
        n = s["leftDays"]
        when = (f"{-n} day{'' if n == -1 else 's'} late" if n < 0 else "today" if n == 0
                else f"in {n} day{'' if n == 1 else 's'}" if n < 60 else f"in {round(n / 30.4)} months")
        return f"{'Winter' if s['put'] == 'winter' else 'Summer'} tires {when}"
    if s.get("paper"):
        n = s["leftDays"]
        return ("no date yet" if n is None else f"expired {-n} day{'' if n == -1 else 's'} ago" if n < 0 else "expires today" if n == 0
                else f"expires in {n} day{'' if n == 1 else 's'}" if n < 60 else f"expires in {round(n / 30.4)} months")
    out, late = [], []
    if s["leftMi"] is not None:
        (late if s["leftMi"] < 0 else out).append(f"{-s['leftMi']:,} mi over" if s["leftMi"] < 0 else "right about now" if s["leftMi"] == 0
                                              else f"in {s['leftMi']:,} mi{rough_text(s)}")
    elif s["dueMiles"] is not None:
        out.append(f"at {s['dueMiles']:,} mi")
    if s["leftDays"] is not None:
        n = s["leftDays"]
        (late if n < 0 else out).append(f"{-n} day{'' if n == -1 else 's'} late" if n < 0 else "today" if n == 0 else f"in {n} day{'' if n == 1 else 's'}"
                                        if n < 60 else f"in {round(n / 30.4)} months")
    return " and ".join(late) if late else " or ".join(out)


def _every(item):
    if isinstance(item.get("season"), dict):
        return "Twice a year"
    mi, mo = _num(item.get("miles")), _num(item.get("months"))
    return " / ".join(x for x in (f"{mi:,} mi" if mi else "", f"{mo} mo" if mo else "") if x)


def _key(s):
    if s.get("paper"):   # a new date starts the cycle again
        return s["dueDate"]
    last = s["last"] or {}
    return f"{last.get('entry') or ''}|{last.get('date') or ''}|{last.get('mileage') if last.get('mileage') is not None else ''}"


# ---------------------------------------------------------------- messages
def _tags(mention):
    """None, one Discord id or a list of them → (the "<@id> " prefix, allowed_mentions)."""
    ids = [m for m in ([mention] if isinstance(mention, str) else mention or []) if m]
    return "".join(f"<@{m}> " for m in ids), ({"users": ids[:100]} if ids else {"parse": []})


def message(car, item, s, base, mention=None, example=False, shared=False):
    """A reminder. `mention` = who to ping (a thread); `shared` = it goes in the car's shared thread (Snooze is for everybody)."""
    name = car.get("name") or car.get("id")
    over = s["st"] == "overdue"
    paper = s.get("paper")
    lines = [f"**{'Overdue' if over else 'Due soon'}**: {due_text(s) or '(example)'}"] if not paper else \
        [f"**{due_text(s).capitalize()}**" + (f" ({s['dueDate']})" if s["dueDate"] else ""), "Renewed it? Tap the button and put in the new date."]
    if _every(item):
        lines.append(("" if isinstance(item.get("season"), dict) else "Every ") + _every(item))
    last = s["last"]
    if last:
        bits = [last["date"]] if last["date"] else []
        if last["mileage"] is not None:
            bits.append(f"{last['mileage']:,} mi")
        lines.append("Last done " + " at ".join(bits))
    if str(item.get("notes") or "").strip():
        lines.append(str(item["notes"]).strip()[:300])
    title = str(item.get("title") or "Maintenance")
    buttons = [{"type": 2, "style": 3, "label": "Renewed" if paper else "Mark done", "custom_id": f"pg:d:{car['id']}:{item['id']}"},
               {"type": 2, "style": 2, "label": "Snooze a week", "custom_id": f"pg:{'z' if shared else 's'}:{car['id']}:{item['id']}"}]
    if example:   # what a reminder looks like: the buttons are shown greyed out, so nothing gets logged or snoozed
        buttons = [dict(b, custom_id=f"pg:x:{i}", disabled=True) for i, b in enumerate(buttons)]
    if base and base.startswith("https://"):
        buttons.append({"type": 2, "style": 5, "label": "Open in Peeg", "url": f"{base}/?car={urllib.parse.quote(car['id'])}&open={'glovebox' if paper else 'maint'}"})
    text = f"{name}: {title} {due_text(s)}" if paper else f"{title} is {'overdue' if over else 'due soon'} on the {name}"
    if example:
        text = f"Example reminder (nothing is due yet): {text}" if s.get("example") else f"Example reminder: {text}"
    pre, allowed = _tags(mention)
    return {"content": (pre + text)[:1900],
            "embeds": [{"title": title[:250], "description": "\n".join(lines)[:3000], "color": COLORS[s["st"]],
                        "author": {"name": str(name)[:250]},
                        "footer": {"text": ("Peeg glovebox" if paper else "Peeg maintenance") + (" · example, the buttons are off" if example else "")}}],
            "components": [{"type": 1, "components": buttons}],
            "allowed_mentions": allowed}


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
    def put(tid):
        rec[field] = tid
        _set_user(user, **{field: tid})
    return _post_in_thread(lambda: rec.get(field), put, channel, f"{_display(user)} · {label}", [rec["id"]], payload, token)


def _post_in_thread(get, put, channel, name, members, payload, token):
    """Post in the private thread `get()` of `channel`; make it (adding `members`) when there's none or it was deleted, open it
    again when Discord archived it. `put(id)` stores a new thread id (None = it's gone)."""
    for _ in range(3):
        tid = get()
        if not tid:
            th = call("POST", f"/channels/{channel}/threads", {"name": name[:100], "type": 12,
                                                               "invitable": False, "auto_archive_duration": 10080}, token=token)
            tid = th["id"]
            for m in members:
                call("PUT", f"/channels/{tid}/thread-members/{m}", token=token)
            put(tid)
        try:
            return call("POST", f"/channels/{tid}/messages", payload, token=token), tid
        except DiscordError as e:
            if e.code == 50083:   # archived after a quiet week: open it again
                call("PATCH", f"/channels/{tid}", {"archived": False}, token=token)
                continue
            if e.status == 404 or e.code == 10003:   # someone deleted the thread: make a new one
                put(None)
                continue
            raise
    raise ValueError("couldn't post in the thread")


# ---------------------------------------------------------------- shared threads (request 44)
def _car_people(car):
    """Everyone who can open the car: the owner first, then the people it's shared with."""
    out = [car.get("owner")] + [s.get("user") for s in car.get("shares") or [] if isinstance(s, dict)]
    return [u for u in dict.fromkeys(out) if u and store.user_exists(u)]


def _members(d, car):
    """[(account, Discord id)] of the people in a car's shared thread: they can open the car, linked Discord, reminders not off."""
    out = []
    for u in _car_people(car):
        r = d["users"].get(u) or {}
        if r.get("id") and r.get("mode") in ("dm", "thread"):
            out.append((u, r["id"]))
    return out


def _shared_on(d, car_id):
    r = d["cars"].get(car_id)
    return bool(r and r.get("on"))


def _set_car(car_id, **fields):
    with store._lock:
        d = _data()
        if car_id in d["cars"]:
            d["cars"][car_id].update(fields)
            _save(d)


def _sync_members(car_id, srec, want, token):
    """Add the people who should be in the shared thread and take out the ones who shouldn't (unshared, unlinked, turned off)."""
    tid = srec.get("thread")
    if not tid:
        return
    have = list(srec.get("members") or [])
    add, drop = [m for m in want if m not in have], [m for m in have if m not in want]
    if not add and not drop:
        return
    for attempt in range(2):
        try:
            for m in add:
                call("PUT", f"/channels/{tid}/thread-members/{m}", token=token)
            for m in drop:
                try:
                    call("DELETE", f"/channels/{tid}/thread-members/{m}", token=token)
                except DiscordError as e:
                    if e.status != 404:
                        raise
            break
        except DiscordError as e:
            if e.code == 50083 and not attempt:   # archived: open it, then try again
                call("PATCH", f"/channels/{tid}", {"archived": False}, token=token)
                continue
            if e.status == 404 or e.code == 10003:   # deleted: the next post makes it again with everyone in it
                srec["thread"], srec["members"] = None, []
                _set_car(car_id, thread=None, members=[])
                return
            raise
    srec["members"] = list(want)
    _set_car(car_id, members=list(want))


def _shared_post(car, want, payload, token):
    """Post in the car's shared thread (made with `want` in it the first time; members brought up to date first)."""
    cid = car["id"]
    d = _data()
    if not d["config"].get("channel"):
        raise ValueError("no alerts channel is set yet (an admin sets it under Accounts › Discord)")
    _identify_once(token)
    srec = copy.deepcopy(d["cars"].get(cid) or {})
    _sync_members(cid, srec, want, token)

    def put(tid):
        srec["thread"], srec["members"] = tid, list(want) if tid else []
        _set_car(cid, thread=tid, members=srec["members"])
    name = f"{car.get('name') or cid} · maintenance"
    return _post_in_thread(lambda: srec.get("thread"), put, d["config"]["channel"], name, want, payload, token)


def set_shared(user, car_id, on):
    """Turn a car's shared thread on / off (anyone who can edit the car). On: a hello in the thread that tags everyone in it."""
    car = _open_car(user, car_id)
    if store.access(user, car) not in ("owner", "edit"):
        raise store.Denied("you can only view that car, so you can't change where its reminders go")
    token = env()["token"]
    if not token:
        raise ValueError("the bot isn't set up yet (GARAGE_DISCORD_TOKEN)")
    for u in _car_people(car):
        _seed_watch(u)
    with store._lock:
        d = _data()
        if not (d["users"].get(user) or {}).get("id"):
            raise ValueError("link your Discord account first (your name › Notifications…)")
        if on and not d["config"].get("channel"):
            raise ValueError("an admin hasn't picked the alerts channel yet (Accounts › Discord)")
        was = _shared_on(d, car_id)
        r = d["cars"].setdefault(car_id, {})
        r.update(on=bool(on), by=user, at=store.now(), error=None, pauseUntil=0)
        # start afresh in the new place: what was already sent the other way is sent once more, here or to each person
        gone = ("|" + car_id + "|") if on else ("@" + car_id + "|")
        for k in [k for k in d["sent"] if (gone in k if on else k.startswith(gone))]:
            del d["sent"][k]
        _save(d)
        members = _members(d, car)
    out = {"on": bool(on), "sent": False, "error": None}
    if bool(on) == was:
        return out
    name = car.get("name") or car_id
    try:
        if on:
            ids = [m for _, m in members]
            text = (f"This is the shared maintenance thread for the **{name}**, turned on by {_display(user)}. Its reminders land here now "
                    "and tag whoever has that item's bell on in Peeg (the Maintenance page). Mark done and Snooze work for everyone here.")
            if not ids:
                text += " Nobody with the car has Discord reminders on yet, so nobody gets tagged for now."
            pre, allowed = _tags(ids)
            _shared_post(car, ids, {"content": (pre + text)[:1900], "allowed_mentions": allowed}, token)
        else:
            tid = (_data()["cars"].get(car_id) or {}).get("thread")
            if tid:
                text = f"{_display(user)} turned the shared thread off: reminders for the {name} go back to each person's own DM or thread."
                try:
                    call("POST", f"/channels/{tid}/messages", {"content": text, "allowed_mentions": {"parse": []}}, token=token)
                    call("PATCH", f"/channels/{tid}", {"archived": True}, token=token)
                except DiscordError as e:
                    if not (e.status == 404 or e.code in (10003, 50083)):
                        raise
        out["sent"] = True
    except Exception as x:
        out["error"] = _explain(x)
        _set_car(car_id, error=out["error"], errorAt=store.now())
    return out


def _shared_view(user, car, d):
    """What the Maintenance page / Notifications show about a car's shared thread."""
    r = d["cars"].get(car["id"]) or {}
    people = []
    for u in _car_people(car):
        x = d["users"].get(u) or {}
        people.append({"user": u, "name": _display(u), "linked": bool(x.get("id")), "on": bool(x.get("id")) and x.get("mode") in ("dm", "thread"),
                       "me": u == user})
    return {"on": bool(r.get("on")), "can": store.access(user, car) in ("owner", "edit"), "channel": bool(d["config"].get("channel")),
            "by": _display(r["by"]) if r.get("by") else None, "made": bool(r.get("thread")), "people": people,
            "error": r.get("error") if r.get("on") else None}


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


def _sched(ws):
    return [x for x in ws.get("schedule") or [] if isinstance(x, dict) and isinstance(x.get("id"), str) and ITEM_RE.fullmatch(x["id"])]


def papers(ws):
    """Glovebox entries with an expiry date (request 57), as reminder items: never the entry's value or notes (a policy number, a code)."""
    return [{"id": x["id"], "title": str(x.get("title") or "Paperwork")[:120], "expires": x["expires"]} for x in ws.get("glovebox") or []
            if isinstance(x, dict) and isinstance(x.get("id"), str) and ITEM_RE.fullmatch(x["id"])
            and isinstance(x.get("expires"), str) and paper_status(x)["dueDate"]]


def _items(ws):
    """everything of a car somebody can get reminders for: the maintenance schedule and paperwork that runs out"""
    return _sched(ws) + papers(ws)


def _seed_watch(user):
    """The first time: tick every item on the cars the person had picked (before request 43 that's what they got reminders for)."""
    with store._lock:
        d = _data()
        rec = d["users"].get(user)
        if not rec or isinstance(rec.get("watch"), dict) or not store.user_exists(user):
            return
        w = {}
        for cid in _cars_of(user, rec):
            ids = [x["id"] for x in _items(store.get_workspace(cid))]
            if ids:
                w[cid] = ids
        rec["watch"] = w
        _save(d)


def _draft(body, sid):
    """An item that isn't saved on the server yet (the form's values), for the confirmation / example text."""
    x = body.get("draft")
    if not isinstance(x, dict):
        return None
    if isinstance(x.get("expires"), str):   # glovebox paperwork
        return {"id": sid or "example", "title": str(x.get("title") or "Paperwork")[:120], "expires": x["expires"][:10]}
    st = x.get("start") if isinstance(x.get("start"), dict) else None
    return {"id": sid or "example", "title": str(x.get("title") or "Maintenance")[:120], "miles": _num(x.get("miles")) or "",
            "months": _num(x.get("months")) or "", "notes": str(x.get("notes") or "")[:300],
            "start": {"date": str(st.get("date") or "")[:10], "mileage": str(st.get("mileage") or "")[:12]} if st else None}


def _open_car(user, car_id):
    car = store.load_car(car_id) if isinstance(car_id, str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,40}", car_id) else None
    if not car or not store.access(user, car):
        raise store.Denied("you can't open that car")
    return car


def watch_view(user, car_id):
    """The Maintenance page: can you get reminders, and which of this car's items you get them for."""
    car = _open_car(user, car_id)
    _seed_watch(user)
    d = _data()
    rec = d["users"].get(user) or {}
    r = ready()
    return {"setUp": r["send"] and (r["link"] or bool(rec.get("id"))), "linked": bool(rec.get("id")),
            "mode": rec.get("mode", "off") if rec.get("id") else "off", "on": list((rec.get("watch") or {}).get(car_id) or []),
            "shared": _shared_view(user, car, d)}


def set_watch(user, car_id, body):
    """{ item, on, draft? } or { all: bool } → reminders for those of the car's items; newly ticked ones get a confirmation."""
    body = body if isinstance(body, dict) else {}
    car = _open_car(user, car_id)
    _seed_watch(user)
    ws = store.get_workspace(car_id)
    items = {x["id"]: x for x in _items(ws)}
    sid = str(body.get("item") or "")
    if "all" not in body:
        if not ITEM_RE.fullmatch(sid):
            raise ValueError("which item?")
        if sid not in items:   # just added in the app and not saved yet
            d = _draft(body, sid)
            if not d:
                raise ValueError("that maintenance item isn't saved yet")
            items[sid] = d
    with store._lock:
        d = _data()
        rec = d["users"].get(user)
        if not rec or not rec.get("id"):
            raise ValueError("link your Discord account first (your name › Notifications…)")
        w = rec.setdefault("watch", {})
        cur = [i for i in w.get(car_id) or [] if i in items]
        if "all" in body:
            new = list(items) if body["all"] else []
        elif body.get("on"):
            new = cur if sid in cur else cur + [sid]
        else:
            new = [i for i in cur if i != sid]
        if new:
            w[car_id] = new
        else:
            w.pop(car_id, None)
        mode = rec.get("mode", "off")
        _save(d)
    added = [items[i] for i in new if i not in cur]
    out = {"on": new, "mode": mode, "sent": False, "error": None}
    if added and mode in ("dm", "thread"):
        try:
            _confirm(user, car, added, ws)
            out["sent"] = True
        except Exception as x:
            out["error"] = _explain(x)
            _set_user(user, error=out["error"], errorAt=store.now())
    return out


def _send_to(user, payload_of, car=None):
    """Send `payload_of(mention)` the way the person gets reminders (for `car`: its shared thread when it has one). Returns where it went."""
    token = env()["token"]
    if not token:
        raise ValueError("the bot isn't set up yet (GARAGE_DISCORD_TOKEN)")
    d = _data()
    rec = copy.deepcopy(d["users"].get(user) or {})
    if not rec.get("id"):
        raise ValueError("link your Discord account first (your name › Notifications…)")
    if rec.get("mode") not in ("dm", "thread"):
        raise ValueError("reminders are off: pick a direct message or your thread under your name › Notifications…")
    if car and _shared_on(d, car["id"]):
        _shared_post(car, [m for _, m in _members(d, car)], payload_of(rec["id"]), token)
        return "the car's shared thread"
    _deliver(user, rec, payload_of(rec["id"] if rec["mode"] == "thread" else None), token, d["config"])
    return "your thread" if rec["mode"] == "thread" else "a direct message"


def _confirm(user, car, items, ws):
    name = car.get("name") or car["id"]
    if len(items) == 1:
        x = items[0]
        s = status(x, ws, car)
        every = f" ({'' if isinstance(x.get('season'), dict) else 'every '}{_every(x)})" if _every(x) else ""
        now = {"overdue": f"It's overdue right now ({due_text(s)}), so the first reminder comes with the next check.",
               "soon": f"It's due soon ({due_text(s)}), so the first reminder comes with the next check.",
               "ok": f"It {due_text(s)}." if s.get("paper") else f"Next due {due_text(s)}." if due_text(s) else "",
               "unknown": "It hasn't been logged yet: put in when it was last done (or Log done) so Peeg knows when it's due."}[s["st"]]
        text = f"Reminders on: you'll get a ping here when **{x.get('title') or 'Maintenance'}**{every} on the {name} is {'about to run out' if s.get('paper') else 'due soon or overdue'}. {now}"
        if s.get("paper") and s["st"] in ("overdue", "soon"):
            text = f"Reminders on for **{x.get('title') or 'Paperwork'}** on the {name}. It {due_text(s)}, so the first reminder comes with the next check."
    else:
        names = ", ".join(str(x.get("title") or "Maintenance") for x in items[:12]) + (f" and {len(items) - 12} more" if len(items) > 12 else "")
        text = f"Reminders on for {len(items)} items on the {name}: {names}. You'll get a ping here when one is due soon or overdue."
    _send_to(user, lambda m: {"content": ((f"<@{m}> " if m else "") + text.strip())[:1900],
                              "allowed_mentions": {"users": [m]} if m else {"parse": []}}, car)


def example(user, car_id, body):
    """Send what this item's reminder looks like (Mark done / Snooze greyed out)."""
    body = body if isinstance(body, dict) else {}
    car = _open_car(user, car_id)
    ws = store.get_workspace(car_id)
    sid = str(body.get("item") or "")
    item = next((x for x in _items(ws) if x["id"] == sid), None) if sid else None
    item = _draft(body, sid if ITEM_RE.fullmatch(sid) else None) or item
    if not item:
        raise ValueError("which item?")
    s = status(item, ws, car)
    if s["st"] not in ("soon", "overdue"):
        s = dict(s, st="soon", example=True)
    where = _send_to(user, lambda m: message(car, item, s, _data()["config"].get("base"), m, example=True), car)
    return {"ok": True, "where": where}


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
    _seed_watch(user)
    d = _data()
    rec = d["users"].get(user) or {}
    cars = store.cars_for(user)["cars"]
    w = rec.get("watch") or {}
    watch = []
    for c in cars:
        items = _items(store.get_workspace(c["id"]))
        on = set(w.get(c["id"]) or [])
        if items:
            watch.append({"id": c["id"], "name": c.get("name") or c["id"], "role": c["role"], "total": len(items),
                          "items": [str(x.get("title") or "Maintenance")[:80] for x in items if x["id"] in on],
                          "shared": _shared_view(user, c, d)})
    chosen = set(_cars_of(user, rec)) if rec else {c["id"] for c in cars if c["role"] == "owner"}
    fuel = {c["id"] for c in _fuel_cars(user, rec)}
    return {"ready": ready(), "linked": {"id": rec["id"], "name": rec.get("name")} if rec.get("id") else None,
            "mode": rec.get("mode", "off"), "thread": bool(rec.get("thread")), "error": rec.get("error"), "errorAt": rec.get("errorAt"),
            "channel": d["config"].get("channelName") if d["config"].get("channel") else None,
            "cars": [{"id": c["id"], "name": c.get("name") or c["id"], "role": c["role"], "on": c["id"] in chosen} for c in cars],
            "watch": watch, "checkin": rec.get("checkin") is not False,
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
        if "checkin" in body:
            rec["checkin"] = bool(body["checkin"])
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
    return store.money_of(v)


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


def _readings(ws):
    """[(date, miles)] of every logged reading, oldest first (`readings` in ui/odo.js)."""
    out = []
    for kind in ("fuel", "history", "wear"):
        for x in ws.get(kind) or []:
            if isinstance(x, dict) and x.get("status") != "planned" and _num(x.get("mileage")) is not None:
                try:
                    out.append((date.fromisoformat(str(x.get("date"))[:10]), _num(x["mileage"])))
                except ValueError:
                    pass
    return sorted(out)


def odo_jump(ws, car, odo, today=None):
    """Too far above the last reading to be right (an extra or swapped digit)? A sentence, or "". Same rule as odoWarn in ui/odo.js."""
    today = today or date.today()
    last = next((r for r in reversed(_readings(ws)) if r[0] <= today), None)
    base = max(last[1] if last else 0, _num(car.get("mileage")) or 0)
    if not base or odo <= base + ODO_SPARE + ODO_PER_DAY * ((today - last[0]).days if last else 100):
        return ""
    return (f"{odo:,} mi is {odo - base:,} more than the last reading on the {car.get('name') or car.get('id')} ({base:,} mi). An extra or swapped digit? "
            "Tap the button again to fix it. (If it's right, put it in on the Peeg site.)")


def set_odo(user, car_id, odo):
    """The odometer from a check-in. Returns the reading before it."""
    with store._lock:
        car = store.load_car(car_id)
        if store.access(user, car) not in ("owner", "edit"):
            raise store.Denied("you can only view that car, so you can't change its odometer")
        cur = _num(car.get("mileage"))
        car["mileage"] = str(odo)
        store.save_car(car)
        _write_ws(user, car_id, lambda ws: None)   # a new revision, so open tabs look at the odometer again (syncMileage)
        d = _data()
        d.setdefault("odo", {})[car_id] = dict(d.get("odo", {}).get(car_id) or {}, mi=odo, since=time.time())
        _save(d)
    return cur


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
        cur = _num(car.get("mileage"))
        if cur is not None and odo > cur:
            x["odoWas"] = str(cur)   # what it goes back to when the fill-up is deleted in the app
        _write_ws(user, car_id, lambda ws: ws.setdefault("fuel", []).append(x))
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
    jump = odo_jump(store.get_workspace(car_id), car, odo)
    if jump:
        return _reply(jump)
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
    _seed_watch(user)   # every item on the cars they own; they untick what they don't want
    return name


# ---------------------------------------------------------------- admins
def admin_view(origin):
    d = _data()
    e = env()
    return {"ready": ready(), "appId": e["app_id"],
            "config": {k: d["config"].get(k) for k in ("channel", "channelName", "guild", "fuelChannel", "fuelChannelName", "base", "lastRun",
                                                      "patchChannel", "patchChannelName", "patchAuto", "patchLast", "patchAt", "patchError")},
            "patches": [{"id": n["id"], "date": n.get("date"), "text": n["text"]} for n in _patches()[:3]],
            "urls": {"interactions": origin + "/api/discord/interactions", "redirect": origin + "/api/discord/callback",
                     "invite": f"https://discord.com/oauth2/authorize?client_id={e['app_id']}&scope=bot&permissions={PERMISSIONS}" if e["app_id"] else None},
            "hours": list(_hours()),
            "people": [{"user": u, "name": r.get("name"), "mode": r.get("mode", "off"), "thread": bool(r.get("thread")),
                        "error": r.get("error") or r.get("fuelError"), "fuel": bool(r.get("fuel")), "fuelThread": bool(r.get("fuelThread")),
                        "linked": r.get("linked")} for u, r in sorted(d["users"].items()) if store.user_exists(u)],
            "shared": [{"car": cid, "name": (store.load_car(cid) or {}).get("name") or cid, "by": r.get("by"), "made": bool(r.get("thread")),
                        "members": len(r.get("members") or []), "error": r.get("error")}
                       for cid, r in sorted(d["cars"].items()) if r.get("on") and store.load_car(cid)]}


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
    if "patchChannel" in body:   # empty = find #peeg_patches by its name
        ch = str(body["patchChannel"] or "").strip()
        upd.update(patchChannel=ch or None, patchChannelName=_channel_info(ch)[0] if ch else None, patchAuto=not ch, patchError=None, patchTry=0)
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
            for r in d["cars"].values():
                r["thread"], r["members"] = None, []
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
    out = {"bot": None, "channel": None, "fuelChannel": None, "patchChannel": None, "error": None}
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
        pc = d["config"].get("patchChannel") or _find_patch_channel(e["token"])[0]
        if pc:
            out["patchChannel"] = call("GET", f"/channels/{pc}", token=e["token"]).get("name")
    except Exception as x:
        out["error"] = _explain(x)
    return out


# ---------------------------------------------------------------- patch notes (request 43)
def _patches():
    """patches.json: [{ id, date, text }], newest first."""
    try:
        with open(PATCHES, encoding="utf-8") as f:
            notes = json.load(f)
    except (OSError, ValueError):
        return []
    return [n for n in notes if isinstance(n, dict) and isinstance(n.get("id"), str) and str(n.get("text") or "").strip()]


def _find_patch_channel(token):
    """#peeg_patches in one of the bot's servers → (id, name), or (None, None)."""
    for g in call("GET", "/users/@me/guilds", token=token) or []:
        for c in call("GET", f"/guilds/{g['id']}/channels", token=token) or []:
            if str(c.get("name") or "").lower() in PATCH_NAMES and c.get("type") in (0, 5):
                return str(c["id"]), c["name"]
    return None, None


def post_patches(force=False):
    """Post the patch notes the bot hasn't posted yet, oldest first (only the newest one the very first time). Returns how many."""
    token = env()["token"]
    notes = _patches()
    if not token or not notes:
        return 0
    cfg = _data()["config"]
    ids = [n["id"] for n in notes]
    todo = notes[:ids.index(cfg["patchLast"])] if cfg.get("patchLast") in ids else notes[:1]
    if not todo or (not force and (cfg.get("patchTry") or 0) > time.time() - 3600):   # after a failure: try again in an hour
        return 0
    posted = 0
    try:
        _identify_once(token)
        ch = cfg.get("patchChannel")
        if not ch:
            ch, name = _find_patch_channel(token)
            if not ch:
                raise ValueError("there's no #peeg_patches channel the bot can see (make it, or set the channel under Accounts › Discord)")
            with store._lock:
                d = _data()
                d["config"].update(patchChannel=ch, patchChannelName=name, patchAuto=True)
                _save(d)
        for n in reversed(todo):
            try:
                call("POST", f"/channels/{ch}/messages", {"content": str(n["text"]).strip()[:1900], "allowed_mentions": {"parse": []}}, token=token)
            except DiscordError as e:
                if (e.status == 404 or e.code == 10003) and cfg.get("patchAuto", True):   # the channel was deleted: look for it again next time
                    with store._lock:
                        d = _data()
                        d["config"].update(patchChannel=None, patchChannelName=None)
                        _save(d)
                raise
            posted += 1
            with store._lock:
                d = _data()
                d["config"].update(patchLast=n["id"], patchAt=store.now(), patchError=None, patchTry=0)
                _save(d)
    except Exception as x:
        with store._lock:
            d = _data()
            d["config"].update(patchError=_explain(x), patchTry=time.time())
            _save(d)
        print(f"[patch notes] {_explain(x)}", flush=True)
    return posted


# ---------------------------------------------------------------- the check
def run(now=None):
    """One pass over everyone who turned reminders on. Returns { sent, errors, skipped? }."""
    now = now or datetime.now()
    token = env()["token"]
    if not token:
        return {"sent": 0, "errors": 0, "skipped": "no bot token"}
    today = now.date().isoformat()
    for u, r in list(_data()["users"].items()):
        if not isinstance(r.get("watch"), dict):
            _seed_watch(u)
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
        for cid, ticked in (rec.get("watch") or {}).items():
            if _shared_on(d, cid):   # its reminders go in the car's shared thread (below)
                continue
            car = store.load_car(cid) if isinstance(ticked, list) else None
            if not car or not store.access(user, car):
                continue
            ws = store.get_workspace(cid)
            for item in _items(ws):
                k = f"{user}|{cid}|{item['id']}"
                if item["id"] not in ticked:
                    if k in sent:
                        clear.add(k)
                    continue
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
    _run_shared(d, now, today, token, total, clear)
    _run_checkins(token, total, now.timestamp())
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


def _run_shared(d, now, today, token, total, clear):
    """The shared threads (request 44): one message per due item, tagging the people in the thread who have its bell on."""
    for cid, srec in sorted(d["cars"].items()):
        if not srec.get("on") or (srec.get("pauseUntil") or 0) > time.time():
            continue
        car = store.load_car(cid)
        if not car:
            continue
        members = _members(d, car)
        want = [m for _, m in members]
        jobs = []
        ws = store.get_workspace(cid)
        for item in _items(ws):
            k = f"@{cid}|{item['id']}"
            tags = [m for u, m in members if item["id"] in ((d["users"][u].get("watch") or {}).get(cid) or [])]
            s = status(item, ws, car, now) if tags else {"st": "off"}
            if s["st"] not in ("soon", "overdue"):
                if k in d["sent"]:
                    clear.add(k)
                continue
            if (d["snooze"].get(k) or "") > today:
                continue
            prev, key = d["sent"].get(k), _key(s)
            if prev and prev.get("key") == key and prev.get("st") in (s["st"], "overdue"):
                if not (s["st"] == "overdue" and time.time() - (prev.get("at") or 0) >= WEEK):
                    continue
            jobs.append((k, item, s, key, tags))
        jobs.sort(key=lambda j: j[2]["st"] != "overdue")
        try:
            if not jobs and srec.get("thread"):   # nothing to say, but someone may have been unshared or turned reminders off
                _sync_members(cid, copy.deepcopy(srec), want, token)
            for k, item, s, key, tags in jobs[:PER_RUN]:
                msg, ch = _shared_post(car, want, message(car, item, s, d["config"].get("base"), tags, shared=True), token)
                total["sent"] += 1
                with store._lock:
                    dd = _data()
                    dd["sent"][k] = {"st": s["st"], "key": key, "at": time.time(), "msg": (msg or {}).get("id"), "ch": ch}
                    dd["snooze"].pop(k, None)
                    if cid in dd["cars"]:
                        dd["cars"][cid]["error"] = None
                    _save(dd)
                time.sleep(0.3 if os.environ.get("GARAGE_DISCORD_API") else 1.2)
        except Exception as x:
            total["errors"] += 1
            _set_car(cid, error=_explain(x), errorAt=store.now(), pauseUntil=time.time() + 3600)
            print(f"[reminders] shared thread of {cid}: {_explain(x)}", flush=True)


def checkin_message(car, since, base, mention=None):
    name, cid, mi = str(car.get("name") or car["id"]), car["id"], _num(car.get("mileage"))
    day = date.fromtimestamp(since).strftime("%b %d").replace(" 0", " ")
    had = f"Peeg still has {mi:,} mi from {day}" if mi is not None else "Peeg doesn't have a reading for it"
    buttons = [{"type": 2, "style": 1, "label": "Update the odometer", "custom_id": f"pg:o:{cid}"},
               {"type": 2, "style": 2, "label": "Hasn't moved", "custom_id": f"pg:on:{cid}"}]
    if base and base.startswith("https://"):
        buttons.append({"type": 2, "style": 5, "label": "Open in Peeg", "url": f"{base}/?car={urllib.parse.quote(cid)}&open=maint"})
    pre, allowed = _tags(mention)
    return {"content": f"{pre}What's the {name} at these days? {had}, and its maintenance reminders go by the odometer."[:1900],
            "components": [{"type": 1, "components": buttons}], "allowed_mentions": allowed}


def _run_checkins(token, total, now):
    """Ask a car's owner for the odometer when it hasn't changed for a month (at most once a month per car)."""
    with store._lock:
        d = _data()
        seen, ask = d.setdefault("odo", {}), []
        for user, rec in sorted(d["users"].items()):
            if rec.get("mode") not in ("dm", "thread") or not rec.get("id") or rec.get("checkin") is False or not store.user_exists(user) \
                    or (rec.get("pauseUntil") or 0) > time.time():
                continue
            for cid, ticked in (rec.get("watch") or {}).items():
                car = store.load_car(cid) if isinstance(ticked, list) and ticked else None
                if not car or store.access(user, car) != "owner":
                    continue
                ws = store.get_workspace(cid)
                if not any(x["id"] in ticked and _num(x.get("miles")) and not isinstance(x.get("season"), dict) for x in _items(ws)):
                    continue
                mi, o = _num(car.get("mileage")), seen.get(cid)
                rs = [r[0] for r in _readings(ws) if r[0] <= date.fromtimestamp(now)]
                logged = datetime(*rs[-1].timetuple()[:3], 12).timestamp() if rs else 0
                if not o:
                    o = seen[cid] = {"mi": mi, "since": logged or now}
                elif o.get("mi") != mi:
                    o.update(mi=mi, since=now)
                o["since"] = max(o.get("since") or 0, logged)
                if now - o["since"] >= CHECKIN and now - (o.get("asked") or 0) >= CHECKIN:
                    ask.append((user, copy.deepcopy(rec), car, o["since"]))
        _save(d)
    for user, rec, car, since in ask:
        try:
            _deliver(user, rec, checkin_message(car, since, d["config"].get("base"), rec["id"] if rec["mode"] == "thread" else None), token, d["config"])
        except Exception as x:
            total["errors"] += 1
            _set_user(user, error=_explain(x), errorAt=store.now(), pauseUntil=time.time() + 3600)
            print(f"[reminders] {user}: {_explain(x)}", flush=True)
            continue
        total["sent"] += 1
        with store._lock:
            dd = _data()
            dd.setdefault("odo", {}).setdefault(car["id"], {"mi": _num(car.get("mileage")), "since": since})["asked"] = now
            _save(dd)


def _loop():
    time.sleep(90)
    while True:
        try:
            if post_patches():
                print("[patch notes] posted", flush=True)
        except Exception as e:
            print(f"[patch notes] failed: {e!r}", flush=True)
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
def snooze(user, car_id, sid, days=7, shared=False):
    until = (date.today() + timedelta(days=days)).isoformat()
    k = f"@{car_id}|{sid}" if shared else f"{user}|{car_id}|{sid}"   # shared: for everybody in the car's thread
    with store._lock:
        d = _data()
        d["snooze"][k] = until
        d["sent"].pop(k, None)   # once the snooze is over it's sent again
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
        put = status(item, ws, car).get("put") if isinstance(item.get("season"), dict) else None   # winter / summer tires: the set going on
        e = {"id": secrets.token_hex(6), "date": date.today().isoformat(), "time": "", "end": "", "mileage": str(odo) if odo is not None else "",
             "title": f"Switched to {put} tires" if put else str(item.get("title") or "Maintenance"), "by": "me", "who": "", "status": "done", "kind": "maintenance", "cost": "",
             "parts": [item["part"]] if item.get("part") else [], "notes": str(notes or "")[:2000],
             "log": [{"at": stamp, "text": "Marked done from Discord"}], "refs": {}, "created": stamp, "updated": stamp, "buyer": user, "sched": [sid]}
        if put:
            e["tires"] = put
        cur = _num(car.get("mileage"))
        if odo is not None and cur is not None and odo > cur:
            e["odoWas"] = str(cur)
        ws.setdefault("history", []).insert(0, e)
        ws["rev"] = int(old.get("rev") or 0) + 1
        store.write_json(os.path.join(store.car_dir(car_id), "workspace.json"), ws)
        try:
            store.log_activity(car_id, user, store.workspace_changes(old, ws))
        except Exception as x:
            print(f"[activity] {car_id}: {x}", flush=True)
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


def _odo_act(it, user, act, car_id):
    """The mileage check-in's buttons and form."""
    car = store.load_car(car_id)
    role = store.access(user, car)
    if not role:
        return _reply("You can't open that car in Peeg any more.")
    if role not in ("owner", "edit"):
        return _reply("You can only view that car, so you can't change its odometer.")
    name, cur = str(car.get("name") or car_id), _num(car.get("mileage"))
    if act == "on":   # parked: the reading is still right
        with store._lock:
            d = _data()
            d.setdefault("odo", {})[car_id] = dict(d.get("odo", {}).get(car_id) or {}, mi=cur, since=time.time())
            _save(d)
        return _update(it, "Got it, still " + (f"{cur:,} mi." if cur is not None else "parked.") + " I'll ask again in a month.")
    if act == "o":
        return {"type": 9, "data": {"custom_id": f"pg:om:{car_id}", "title": f"Odometer: {name}"[:45], "components": [{"type": 1, "components": [
            {"type": 4, "custom_id": "odo", "label": "Odometer (miles)", "style": 1, "required": True, "max_length": 9,
             "placeholder": f"was {cur:,}" if cur is not None else "e.g. 142530"}]}]}}
    raw = str(_values((it.get("data") or {}).get("components") or []).get("odo") or "").strip()
    odo = _num(raw)
    if odo is None or not re.fullmatch(r"[\d,. ]+(mi|miles)?", raw.lower()):
        return _reply("The odometer should be a number of miles, like 142530. Tap the button again to fix it.")
    if cur is not None and odo < cur:
        return _reply(f"{odo:,} mi is lower than what Peeg has for the {name} ({cur:,} mi). Tap the button again to fix it. "
                      "(If Peeg is the one that's wrong, change it in Car settings on the site.)")
    jump = odo_jump(store.get_workspace(car_id), car, odo)
    if jump:
        return _reply(jump)
    set_odo(user, car_id, odo)
    ws, car = store.get_workspace(car_id), store.load_car(car_id)
    due = [str(x.get("title") or "Maintenance") for x in _sched(ws) if status(x, ws, car)["st"] in ("soon", "overdue")]
    note = f"Odometer updated to {odo:,} mi by {_display(user)}" + (f", {odo - cur:,} more than before" if cur is not None and odo > cur else "") + "."
    return _update(it, note + (f" Due now or soon: {', '.join(due[:6])}." if due else " Nothing's due."))


def _new_date(raw):
    """A date somebody typed: 2027-12-31 or 12/31/2027 (also with dashes, and a two-digit year)"""
    raw = str(raw or "").strip()
    try:
        m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})", raw)
        return date(int(m[3]) + (2000 if len(m[3]) == 2 else 0), int(m[1]), int(m[2])) if m else date.fromisoformat(raw)
    except ValueError:
        return None


def renew(user, car_id, gid, expires):
    """Paperwork renewed from Discord: the glovebox entry gets its new date"""
    def change(ws):
        x = next((x for x in ws.get("glovebox") or [] if isinstance(x, dict) and x.get("id") == gid), None)
        if not x:
            raise ValueError("that glovebox entry was deleted in Peeg")
        x["expires"], x["updated"] = expires, store._iso_ms()
    with store._lock:
        if store.access(user, store.load_car(car_id)) not in ("owner", "edit"):
            raise store.Denied("you can only view that car, so you can't change its paperwork")
        _write_ws(user, car_id, change)


def _renew_act(it, user, act, car, item, title):
    """Renewed on a paperwork reminder: a form with the new expiry date (a year on), then it's saved"""
    if act == "d":
        old = date.fromisoformat(item["expires"])
        nxt = _add_months(max(old, date.today()) if (date.today() - old).days > 300 else old, 12)
        return {"type": 9, "data": {"custom_id": f"pg:dm:{car['id']}:{item['id']}", "title": f"Renewed: {title}"[:45], "components": [
            {"type": 1, "components": [{"type": 4, "custom_id": "exp", "label": "New expiry date (YYYY-MM-DD)", "style": 1, "required": True,
                                        "max_length": 10, "value": nxt.isoformat()}]}]}}
    d = _new_date(_values((it.get("data") or {}).get("components") or []).get("exp"))
    if not d or d.year > 2150:
        return _reply("That isn't a date I can read. Put it in like 2027-12-31. Tap Renewed again to fix it.")
    if d <= date.today():
        return _reply(f"{d.isoformat()} is already past. Tap Renewed again and put in when the new one runs out.")
    renew(user, car["id"], item["id"], d.isoformat())
    return _update(it, f"Renewed by {_display(user)}: good until {d:%b} {d.day}, {d.year}.")


def _act(it):
    data = it.get("data") or {}
    cid = str(data.get("custom_id") or "")
    m = re.fullmatch(r"pg:(d|s|z|dm):([a-z0-9][a-z0-9_-]{0,40}):([A-Za-z0-9_-]{1,40})", cid)
    f = re.fullmatch(r"pg:(f|fm|fu):([a-z0-9][a-z0-9_-]{0,40})(?::([A-Za-z0-9_-]{1,40}))?(?::(\d{1,9}))?", cid)
    o = re.fullmatch(r"pg:(o|on|om):([a-z0-9][a-z0-9_-]{0,40})", cid)
    if not (m or f or o):
        return _reply("That button isn't one of Peeg's any more.")
    who = (it.get("member") or {}).get("user") or it.get("user") or {}
    user = _user_by_discord(str(who.get("id") or ""))
    if not user:
        return _reply("This Discord account isn't linked to Peeg. In Peeg: your name › Notifications › Link Discord.")
    if f:
        return _fuel_act(it, user, *f.groups())
    if o:
        return _odo_act(it, user, *o.groups())
    act, car_id, sid = m.groups()
    car = store.load_car(car_id)
    role = store.access(user, car)
    if not role:
        return _reply("You can't open that car in Peeg any more.")
    ws = store.get_workspace(car_id)
    item = next((x for x in _items(ws) if x["id"] == sid), None)
    if not item:
        return _update(it, "This was deleted in Peeg, or its date was taken off.")
    if act == "z" and role not in ("owner", "edit"):
        return _reply("You can only view that car, so you can't snooze its reminders for everyone.")
    if act in ("s", "z"):
        until = snooze(user, car_id, sid, shared=act == "z")
        return _update(it, f"Snoozed until {date.fromisoformat(until).strftime('%a %b %d').replace(' 0', ' ')} by {_display(user)}.")
    if role not in ("owner", "edit"):
        return _reply("You can only view that car, so you can't " + ("change its paperwork." if "expires" in item else "log work on it."))
    title = str(item.get("title") or "Maintenance")
    if "expires" in item:
        return _renew_act(it, user, act, car, item, title)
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
    jump = odo_jump(ws, car, odo) if odo is not None else ""
    if jump:
        return _reply(jump)
    e = log_done(user, car_id, sid, odo, str(vals.get("notes") or "").strip())
    when = date.fromisoformat(e["date"]).strftime("%b %d").replace(" 0", " ")
    return _update(it, f"Done: logged in the service history by {_display(user)} on {when}" + (f" at {odo:,} mi." if odo is not None else "."))
