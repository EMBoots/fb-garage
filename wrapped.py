"""Peeg Wrapped (owner request 45): a year in the garage, like Spotify Wrapped.

It comes out at the end of each year from 2027 (December, and stays up through January), computed on request from the
workspaces of the cars a person can open and the cars' activity logs; nothing new is stored. Money and fill-ups count when they
are yours (`buyer` / `by`, or no name on a car you own); jobs, projects and notes count on every car you can open.
Admins can preview any year (`preview`), so it can be checked before December.
"""
import datetime
import os
import re
import time
from collections import Counter, defaultdict

import store

FIRST = 2027   # the owner asked for it to start at the end of 2027
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def today():
    t = os.environ.get("GARAGE_WRAPPED_TODAY", "")   # tests / a scratch server: pretend it's this date
    try:
        return datetime.date.fromisoformat(t) if t else datetime.date.today()
    except ValueError:
        return datetime.date.today()


def current_year(d=None):
    """the year whose Wrapped is out right now (December of it, or January after it), else None"""
    d = d or today()
    y = d.year if d.month == 12 else d.year - 1 if d.month == 1 else None
    return y if y and y >= FIRST else None


def available(year, d=None):
    return year is not None and year == current_year(d)


def _money(v):
    m = re.search(r"-?\d[\d,]*(?:\.\d+)?", str(v or ""))
    try:
        return float(m.group(0).replace(",", "")) if m else 0.0
    except ValueError:
        return 0.0


def _num(v):
    m = re.search(r"\d[\d,]*(?:\.\d+)?", str(v or ""))
    try:
        return float(m.group(0).replace(",", "")) if m else None
    except ValueError:
        return None


def _in(year, date):
    return isinstance(date, str) and date[:4] == str(year)


def _job_extra(e, shop_by_id):
    """a job's cost without the shopping-list items linked to it (they're counted with the shopping); a copy of jobMoney's `extra`
    (workspace.js): with `shopIn` (the default) the typed cost includes them, else they come on top of it"""
    cost = _money(e.get("cost"))
    ids = list(dict.fromkeys(x for x in e.get("shop") or [] if isinstance(x, str)))
    items = [shop_by_id[i] for i in ids if isinstance(shop_by_id.get(i), dict) and shop_by_id[i].get("status") != "need"]
    if not items:
        return cost
    parts = sum(_money(s.get("price")) * max(1, int(_num(s.get("qty")) or 1)) for s in items)
    total = cost + parts if e.get("shopIn") is False else max(cost, parts)
    return total - parts


def _mine(rec, key, user, owner):
    who = rec.get(key)
    return who == user if who else owner == user


def _fuel_rows(fuel):
    """MPG per full tank, like fuelRows in ui/fuel.js: from one full tank to the next, partial fills' gallons included"""
    rows = sorted((f for f in fuel if _num(f.get("mileage")) is not None), key=lambda f: (_num(f["mileage"]), f.get("date") or ""))
    out, last_full, gal = [], None, 0.0
    for f in rows:
        g = _num(f.get("gallons")) or 0.0
        if last_full is not None:
            gal += g
        if f.get("full", True) is not False:
            if last_full is not None and gal > 0:
                miles = _num(f["mileage"]) - last_full
                if 0 < miles < 3000:
                    out.append((f, miles / gal))
            last_full, gal = _num(f["mileage"]), 0.0
    return out


def compute(user, year, tz_minutes=0):
    """Everything the Wrapped story shows, for one person and one year. tz_minutes = the browser's getTimezoneOffset()."""
    user = store.norm_user(user)
    cars = store.cars_for(user)["cars"]
    jobs = diy = shop_jobs = 0
    job_cost = 0.0
    parts = Counter()
    per_car = []
    fuel_gal = fuel_cost = 0.0
    fills = 0
    best_mpg = None
    miles_total = 0
    bought = 0
    spend = 0.0
    stores = Counter()
    biggest = None
    tools = 0
    projects_done = []
    notes = checklists = photos = steps = 0
    found = []
    first_date = None
    for c in cars:
        try:
            ws = store.get_workspace(c["id"])
        except Exception:
            continue
        owner = c.get("owner")
        shop_by_id = {s.get("id"): s for s in ws.get("shopping", []) if isinstance(s, dict)}
        cj = 0
        odo = []
        for e in ws.get("history", []):
            if not isinstance(e, dict) or e.get("status") != "done" or not _in(year, e.get("date")):
                continue
            jobs += 1
            cj += 1
            if e.get("by") == "me":
                diy += 1
            elif e.get("by") in ("shop", "dealer"):
                shop_jobs += 1
            if not (e.get("refs") or {}).get("projectSummary") and _mine(e, "buyer", user, owner):
                job_cost += _job_extra(e, shop_by_id)
            for pid in e.get("parts") or []:
                parts[pid] += 1
            if _num(e.get("mileage")) is not None:
                odo.append(_num(e["mileage"]))
            first_date = min(first_date or e["date"], e["date"])
        for s in ws.get("shopping", []):
            if not isinstance(s, dict) or s.get("status") == "need" or not _in(year, s.get("bought")) or not _mine(s, "buyer", user, owner):
                continue
            cost = _money(s.get("price")) * max(1, int(_num(s.get("qty")) or 1))
            bought += 1
            spend += cost
            if s.get("source"):
                stores[s["source"]] += 1
            if s.get("kind") == "tool":
                tools += 1
            if s.get("part"):
                parts[s["part"]] += 1
            if cost and (not biggest or cost > biggest["cost"]):
                biggest = {"name": str(s.get("name") or "")[:80], "cost": round(cost, 2), "car": c.get("name", "")}
        fuel = [f for f in ws.get("fuel", []) if isinstance(f, dict)]
        for f in fuel:
            if not _in(year, f.get("date")):
                continue
            if _num(f.get("mileage")) is not None:
                odo.append(_num(f["mileage"]))
            if not _mine(f, "by", user, owner):
                continue
            fills += 1
            fuel_gal += _num(f.get("gallons")) or 0.0
            fuel_cost += _money(f.get("cost"))
        for f, mpg in _fuel_rows(fuel):
            if _in(year, f.get("date")) and (best_mpg is None or mpg > best_mpg["mpg"]):
                best_mpg = {"mpg": round(mpg, 1), "car": c.get("name", ""), "date": f.get("date")}
        miles = int(max(odo) - min(odo)) if len(odo) > 1 else 0
        miles_total += miles
        for pj in ws.get("projects", []):
            if isinstance(pj, dict) and pj.get("status") == "done" and _in(year, pj.get("finished")):
                projects_done.append({"title": str(pj.get("title") or "")[:80], "car": c.get("name", "")})
        notes += sum(1 for n in ws.get("notes", []) if isinstance(n, dict) and _in(year, n.get("created")))
        photos += sum(1 for x in ws.get("photos", []) if isinstance(x, dict) and _in(year, x.get("created")) and x.get("by") in (None, user))
        for ck in ws.get("checklists", []):
            if not isinstance(ck, dict) or not _in(year, ck.get("created")):
                continue
            checklists += 1
            steps += sum(1 for i in ck.get("items") or [] if isinstance(i, dict) and i.get("done"))
            if ck.get("kind") == "diag":
                for n in ck.get("nodes") or []:
                    if isinstance(n, dict) and n.get("type") == "cause" and n.get("status") == "found":
                        found.append({"cause": str(n.get("text") or "")[:80], "symptom": str(ck.get("symptom") or ck.get("title") or "")[:80]})
        per_car.append({"id": c["id"], "name": c.get("name", ""), "jobs": cj, "miles": miles, "paint": (c.get("paint") or {}).get("body")})

    # activity: when you worked on Peeg (the browser's time zone)
    months, days, hours = Counter(), Counter(), Counter()
    saves = 0
    late = None
    lo = time.mktime((year, 1, 1, 0, 0, 0, 0, 0, -1)) - 86400 * 2
    hi = time.mktime((year + 1, 1, 1, 0, 0, 0, 0, 0, -1)) + 86400 * 2
    for c in cars:
        for e in _activity(c["id"]):
            t = e.get("t")
            if e.get("user") != user or not isinstance(t, (int, float)) or not lo <= t <= hi:
                continue
            local = datetime.datetime.fromtimestamp(t, datetime.timezone.utc) - datetime.timedelta(minutes=tz_minutes)
            if local.year != year:
                continue
            saves += e.get("n", 1) or 1
            months[local.month] += 1
            days[local.weekday()] += 1
            hours[local.hour] += 1
            mins = (local.hour - 5) % 24 * 60 + local.minute   # "latest" counts past midnight until 5 am
            if late is None or mins > late[0]:
                late = (mins, local.strftime("%H:%M"), local.date().isoformat(), str(e.get("title") or "")[:80])

    per_car.sort(key=lambda x: (x["jobs"], x["miles"]), reverse=True)
    stats = {
        "year": year, "user": user, "cars": len(cars),
        "jobs": jobs, "diy": diy, "shopJobs": shop_jobs, "jobCost": round(job_cost, 2),
        "topParts": [[k, v] for k, v in parts.most_common(3)],
        "topCar": per_car[0] if per_car and (per_car[0]["jobs"] or per_car[0]["miles"]) else None,
        "perCar": per_car[:6],
        "miles": miles_total, "fills": fills, "gallons": round(fuel_gal, 1), "fuelCost": round(fuel_cost, 2), "bestMpg": best_mpg,
        "bought": bought, "spend": round(spend, 2), "topStore": stores.most_common(1)[0][0] if stores else None, "biggest": biggest, "tools": tools,
        "projects": projects_done[:8], "projectsDone": len(projects_done),
        "notes": notes, "checklists": checklists, "steps": steps, "photos": photos, "found": found[:5],
        "saves": saves,
        "busyMonth": MONTHS[months.most_common(1)[0][0] - 1] if months else None,
        "months": [months.get(i, 0) for i in range(1, 13)],
        "busyDay": DAYS[days.most_common(1)[0][0]] if days else None,
        "busyHour": hours.most_common(1)[0][0] if hours else None,
        "latest": {"time": late[1], "date": late[2], "what": late[3]} if late else None,
    }
    stats["total"] = round(job_cost + spend + fuel_cost, 2)
    stats["persona"] = persona(stats)
    return stats


def _activity(car_id):
    log = store.read_json(store.activity_path(car_id), [])
    return log if isinstance(log, list) else []


PERSONAS = {
    "night": ("The Night Shift", "Most of your garage time happened after dark. The neighbours have heard the impact gun."),
    "wrench": ("The Weekend Wrench", "You did the work yourself. Shops hate this one trick."),
    "road": ("The Road Warrior", "The odometer did most of the talking this year."),
    "hoarder": ("The Parts Hoarder", "If a part might be needed someday, it's already on the shelf."),
    "planner": ("The Project Boss", "Ideas went on the board and came off it finished."),
    "detective": ("The Detective", "Something was wrong, you charted it, you found it."),
    "keeper": ("The Record Keeper", "Every fill-up and every job written down. Future you (and the next owner) says thanks."),
    "patron": ("The Shop's Favourite Customer", "Most of the work went to the pros this year."),
    "rookie": ("The Fresh Start", "A quiet year in Peeg. Next year's Wrapped is going to be a big one."),
}


def persona(s):
    late_hours = s.get("busyHour")
    if s["jobs"] + s["bought"] + s["fills"] + s["notes"] + s["checklists"] < 3:
        key = "rookie"
    elif s["found"] and len(s["found"]) >= 2:
        key = "detective"
    elif s["projectsDone"] >= 3:
        key = "planner"
    elif late_hours is not None and (late_hours >= 21 or late_hours < 4):
        key = "night"
    elif s["jobs"] >= 3 and s["diy"] >= max(1, s["shopJobs"]) * 2:
        key = "wrench"
    elif s["shopJobs"] > s["diy"] and s["shopJobs"] >= 3:
        key = "patron"
    elif s["bought"] >= 25:
        key = "hoarder"
    elif s["miles"] >= 12000:
        key = "road"
    else:
        key = "keeper"
    name, line = PERSONAS[key]
    return {"key": key, "name": name, "line": line}
