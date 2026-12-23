"""Calendar feed (request 54): a private link per person that a phone / Google / Outlook calendar subscribes to.

data/calendars.json = { user: { token, made, cars: [carId] | null (every car they can open), kinds: [KINDS] } }. The link is
/cal/<token>.ics; it needs no sign-in (calendar apps can't sign in), so the token is the key: 32 random bytes, a new one when
the person asks (the old link stops working), gone when they turn it off or their account is deleted.

What it holds (all-day events; calendar apps check it again every few hours):
  maint       maintenance items with a due date (notify.status: the same rules as the Maintenance page), tire swaps
              (a mileage item goes on about the day it comes up, from how much the car is driven: notify.rough_date)
  papers      paperwork in the glovebox that runs out (registration, inspection, insurance…; only its name)
  projects    open projects with a target date
  jobs        planned service history jobs with a date
  deliveries  packages on the way with a date the carrier gave (track.py)
"""
import os
import re
import secrets
import time
from datetime import date, datetime, timedelta

import notify
import store
import track

KINDS = ("maint", "papers", "projects", "jobs", "deliveries")
FIRST_KINDS = ("maint", "projects", "jobs", "deliveries")   # what a link from before `known` could choose from
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{30,60}")


def _path():
    return store.p("calendars.json")


def _data():
    d = store.read_json(_path(), {})
    return d if isinstance(d, dict) else {}


def _rec(user):
    r = _data().get(user)
    return r if isinstance(r, dict) and TOKEN_RE.fullmatch(str(r.get("token") or "")) else None


def _cars(user, rec):
    mine = store.cars_for(user)["cars"]
    want = rec.get("cars")
    return [c for c in mine if want is None or c["id"] in want]


def _kinds(rec):
    """What this person's feed holds: what they ticked, plus kinds that didn't exist yet when they did"""
    on = rec.get("kinds") if isinstance(rec.get("kinds"), list) else KINDS
    known = rec.get("known") or FIRST_KINDS
    return [k for k in KINDS if k in on or k not in known]


def view(user, base=""):
    rec = _rec(user)
    cars = [{"id": c["id"], "name": c.get("name") or c["id"], "role": c.get("role")} for c in store.cars_for(user)["cars"]]
    if not rec:
        return {"on": False, "cars": cars, "kinds": list(KINDS)}
    return {"on": True, "link": f"{base}/cal/{rec['token']}.ics", "made": rec.get("made"), "pick": rec.get("cars"),
            "kinds": _kinds(rec), "cars": cars, "upcoming": upcoming(user)[:8]}


def make(user):
    """a new link (the old one stops working)"""
    with store._lock:
        d = _data()
        old = d.get(user) if isinstance(d.get(user), dict) else {}
        d[user] = {"token": secrets.token_urlsafe(32), "made": store.now(), "cars": old.get("cars"), "kinds": _kinds(old) if old else list(KINDS), "known": list(KINDS)}
        store.write_json(_path(), d, backup=False)


def save(user, body):
    with store._lock:
        d = _data()
        rec = d.get(user)
        if not isinstance(rec, dict):
            raise ValueError("make the link first")
        if "kinds" in body:
            rec["kinds"] = [k for k in KINDS if k in (body.get("kinds") or [])]
            rec["known"] = list(KINDS)
        if "cars" in body:
            ok = {c["id"] for c in store.cars_for(user)["cars"]}
            rec["cars"] = None if body.get("cars") is None else [c for c in body["cars"] if c in ok]
        store.write_json(_path(), d, backup=False)


def forget(user):
    with store._lock:
        d = _data()
        if d.pop(user, None) is not None:
            store.write_json(_path(), d, backup=False)


def user_of(token):
    if not TOKEN_RE.fullmatch(token or ""):
        return None
    for u, r in _data().items():
        if isinstance(r, dict) and secrets.compare_digest(str(r.get("token") or ""), token) and store.user_exists(u):
            return u
    return None


def _day(s):
    try:
        d = date.fromisoformat(str(s or "")[:10])
    except ValueError:
        return None
    return d if 1950 <= d.year <= 2150 else None   # year 9999 has no next day, which broke the whole feed


def _car_events(c, kinds, today, trk):
    out = []
    car = store.load_car(c["id"])
    if not car:
        return out
    ws = store.get_workspace(c["id"])
    name = car.get("nickname") or car.get("name") or c["id"]
    add = lambda uid, day, title, text="", open_="", late=False: out.append({"uid": f"{c['id']}-{uid}", "day": day, "title": f"{title} · {name}",
                                                                              "text": text, "car": c["id"], "open": open_, "late": late})
    if "maint" in kinds:
        for x in ws.get("schedule") or []:
            if not isinstance(x, dict) or not x.get("id"):
                continue
            try:
                s = notify.status(x, ws, car)
            except Exception:
                continue
            due, rough = _day(s.get("dueDate")), _day(s.get("rough"))
            d = min(x for x in (due, rough) if x) if due or rough else today if s.get("st") == "overdue" else None
            if not d:
                continue
            what = f"{'Winter' if s.get('put') == 'winter' else 'Summer'} tires on" if s.get("tires") else x.get("title") or "Maintenance"
            text = notify.due_text(s) + (f". {x.get('notes')}" if x.get("notes") else "")
            if s.get("st") == "overdue":   # late: on today, so it shows where people look (moves with each refresh)
                add(f"m-{x['id']}", today, f"Overdue: {what}", (f"Was due {due:%b} {due.day}. " if due and due < today else "") + text, "maint", late=True)
            elif rough and d == rough and d != due:
                add(f"m-{x['id']}", d, f"{what} due (about)", f"{text}. A rough date, going by how much the car is driven.", "maint")
            else:
                add(f"m-{x['id']}", d, what if s.get("tires") else f"{what} due", text, "maint")
    if "papers" in kinds:
        for x in notify.papers(ws):
            s, d = notify.paper_status(x), _day(x["expires"])
            if d and d < today:
                add(f"g-{x['id']}", today, f"Expired: {x['title']}", f"Ran out {d:%b} {d.day}, {d.year}.", "glovebox", late=True)
            elif d:
                add(f"g-{x['id']}", d, f"{x['title']} expires", notify.due_text(s).capitalize(), "glovebox")
    if "projects" in kinds:
        for pj in ws.get("projects") or []:
            d = isinstance(pj, dict) and pj.get("status") != "done" and _day(pj.get("target"))
            if d:
                add(f"p-{pj.get('id')}", d, f"Target: {pj.get('title') or 'Project'}", str(pj.get("goal") or "")[:300])
    if "jobs" in kinds:
        for e in ws.get("history") or []:
            d = isinstance(e, dict) and e.get("status") == "planned" and _day(e.get("date"))
            if d:
                bits = [f"at {e.get('time')}" if e.get("time") else "", f"by {e.get('who')}" if e.get("who") else "", str(e.get("notes") or "")[:300]]
                add(f"j-{e.get('id')}", d, f"Planned: {e.get('title') or 'Job'}", " · ".join(b for b in bits if b))
    if "deliveries" in kinds:
        seen = set()
        for o in ws.get("orders") or []:
            if not isinstance(o, dict) or o.get("status") not in ("ordered", "shipped"):
                continue
            for t in o.get("tracking") or []:
                num = str((t or {}).get("number") or "").upper()
                r = trk.get(num) or {}
                d = _day(r.get("eta"))
                if not d or num in seen or t.get("st") == "delivered" or r.get("done"):
                    continue
                seen.add(num)
                add(f"d-{num}", d, f"Delivery: {o.get('title') or 'Order'}", f"{t.get('carrier') or ''} {num}".strip() + (f" · {r.get('text')}" if r.get("text") else ""), "shopping")
    return out


def events(user, today=None):
    """[{ uid, day, title, text, car, open }] for the person's cars, by date"""
    rec = _rec(user) or {"cars": None}
    kinds = set(_kinds(rec))
    today = today or date.today()
    out = []
    try:
        trk = track._data().get("n") or {}
    except Exception:
        trk = {}
    for c in _cars(user, rec):
        try:
            out += _car_events(c, kinds, today, trk)
        except Exception as e:   # one car's odd data mustn't take the others off the calendar
            print(f"[calendar] {c['id']}: {e!r}", flush=True)
    out.sort(key=lambda e: (e["day"], e["title"]))
    return out


def upcoming(user, today=None):
    today = today or date.today()
    return [{"day": e["day"].isoformat(), "title": e["title"], "late": e["late"]} for e in events(user, today) if e["day"] >= today]


def _esc(s):
    s = re.sub(r"\r\n?", "\n", str(s)).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")
    return re.sub(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]", " ", s)


def _uid(s):
    """record ids come from anyone who can edit the car: keep them from ending the line and adding their own to the feed"""
    return re.sub(r"[^A-Za-z0-9_.-]", "", str(s))[:120]


def _fold(line):
    """RFC 5545: lines of at most 75 bytes, continued with a space"""
    b = line.encode("utf-8")
    if len(b) <= 75:
        return line
    parts, cur = [], b""
    for ch in line:
        e = ch.encode("utf-8")
        if len(cur) + len(e) > (75 if not parts else 74):
            parts.append(cur.decode("utf-8"))
            cur = b""
        cur += e
    parts.append(cur.decode("utf-8"))
    return "\r\n ".join(parts)


def ics(user, base=""):
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Peeg//Garage//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             "X-WR-CALNAME:Peeg garage", "X-WR-CALDESC:Maintenance due dates\\, project targets and deliveries from Peeg",
             "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"]
    for e in events(user):
        url = f"{base}/?car={e['car']}" + (f"&open={e['open']}" if e["open"] else "") if base else ""
        lines += ["BEGIN:VEVENT", f"UID:{_uid(e['uid'])}@peeg", f"DTSTAMP:{stamp}", f"DTSTART;VALUE=DATE:{e['day']:%Y%m%d}",
                  f"DTEND;VALUE=DATE:{e['day'] + timedelta(days=1):%Y%m%d}", f"SUMMARY:{_esc(e['title'])}", "TRANSP:TRANSPARENT"]
        if e["text"]:
            lines.append(f"DESCRIPTION:{_esc(e['text'])}")
        if url:
            lines.append(f"URL:{url}")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return ("\r\n".join(_fold(x) for x in lines) + "\r\n").encode("utf-8")
