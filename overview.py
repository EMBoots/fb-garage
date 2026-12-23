"""Everything at once (owner request 57): what's due, what to buy, what's on the way and what's being worked on, for every car somebody
can open. The All cars page (ui/allcars.js) and the store run (ui/storerun.js) read it; the store run also ticks things off here for the
cars that aren't open in the browser (the open one is saved the usual way, workspace.js)."""
import re
from datetime import date

import notify
import store
import track

STATUS = {"idea": "Ideas", "planned": "Planned", "active": "In progress", "blocked": "Blocked / waiting", "done": "Done"}   # PSTATUS in ui/projects.js
ON_WAY = ("ordered", "shipped")
RANK = {"overdue": 0, "soon": 1}


def _qty(s):
    n = notify._float(s.get("qty"))
    return n if n and n > 0 else 1


def _text(x, k, n=300):
    v = x.get(k)
    return str(v)[:n] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def columns(car):
    """{ status: (name, works like) } of the car's projects board (pjCols in ui/projects.js)"""
    out = {k: (v, k) for k, v in STATUS.items()}
    for c in car.get("pjCols") if isinstance(car.get("pjCols"), list) else []:
        if isinstance(c, dict) and isinstance(c.get("id"), str):
            i, like = c["id"], c.get("like")
            out[i] = (_text(c, "name", 40).strip() or STATUS.get(i, "Column"), i if i in STATUS else like if isinstance(like, str) and like in STATUS else "planned")
    return out


def to_buy(ws):
    """the shopping list's "to buy" items, as the store run needs them"""
    return [{"id": s["id"], **{k: _text(s, k) for k in ("name", "kind", "pn", "price", "store", "source", "notes", "url", "buyer")}, "qty": _qty(s)}
            for s in ws.get("shopping") or [] if isinstance(s, dict) and isinstance(s.get("id"), str) and s.get("status") == "need"]


def _way(ws, live):
    """orders on the way, then list items marked ordered that aren't on one of them"""
    out, on = [], set()
    for o in ws.get("orders") or []:
        if not isinstance(o, dict):
            continue
        lines = [x for x in o.get("items") or [] if isinstance(x, dict)]
        on.update(x["shop"] for x in lines if isinstance(x.get("shop"), str))
        if o.get("status") not in ON_WAY:
            continue
        eta, text = "", ""
        for t in o.get("tracking") or []:
            if not isinstance(t, dict) or t.get("st") == "delivered":
                continue
            r = live.get(str(t.get("number") or "").upper()) or {}
            if r.get("done"):
                continue
            if r.get("eta") and (not eta or str(r["eta"])[:10] < eta):
                eta = str(r["eta"])[:10]
            text = text or str(r.get("text") or "")[:120]
        names = [_text(x, "name", 60) or _text(x, "pn", 40) for x in lines]
        out.append({"id": _text(o, "id", 80), "title": f"RockAuto #{_text(o, 'number', 40)}" if o.get("number") else "RockAuto order",
                    "n": len(lines), "what": ", ".join(n for n in names if n)[:160], "eta": eta, "text": text, "date": _text(o, "date", 10), "shipped": o["status"] == "shipped"})
    for s in ws.get("shopping") or []:
        if isinstance(s, dict) and s.get("status") == "ordered" and s.get("id") not in on:
            out.append({"id": "", "item": _text(s, "id", 80), "title": _text(s, "name", 120) or "Item", "n": 1, "what": _text(s, "store", 60) or _text(s, "source", 60), "eta": "", "text": "",
                        "date": _text(s, "bought", 10), "shipped": False})
    return out


def one(car, live, today=None):
    ws = store.get_workspace(car["id"])
    due = []
    for x in notify._items(ws):
        try:
            s = notify.status(x, ws, car)
        except Exception:   # one odd record mustn't take the page down
            continue
        if s["st"] in RANK:
            due.append({"id": x["id"], "title": str(x.get("title") or "Maintenance")[:120], "text": notify.due_text(s), "st": s["st"], "paper": bool(s.get("paper")),
                        "left": s["leftDays"] if s["leftDays"] is not None else 9999})
    due.sort(key=lambda d: (RANK[d["st"]], d["left"]))
    cols = columns(car)
    projects = []
    for p in ws.get("projects") or []:
        if isinstance(p, dict) and isinstance(p.get("id"), str):
            name, like = cols.get(p.get("status") if isinstance(p.get("status"), str) else "", ("Planned", "planned"))
            if like in ("active", "blocked", "planned"):
                projects.append({"id": p["id"], "title": _text(p, "title", 160) or "Project", "status": name, "like": like, "target": _text(p, "target", 10)})
    projects.sort(key=lambda p: (("active", "blocked", "planned").index(p["like"]), p["target"] or "9999"))
    jobs = [{"id": e["id"], "title": _text(e, "title", 160) or "Job", "status": e["status"], "date": _text(e, "date", 10)} for e in ws.get("history") or []
            if isinstance(e, dict) and isinstance(e.get("id"), str) and e.get("status") in ("planned", "in-progress")]
    jobs.sort(key=lambda j: (j["status"] != "in-progress", j["date"] or "9999"))
    buy = to_buy(ws)
    return {"id": car["id"], "name": car.get("name") or car["id"], "nickname": car.get("nickname") or "", "role": car["role"], "mileage": notify._num(car.get("mileage")),
            "due": due, "buy": buy, "est": round(sum(store.money_of(s["price"]) * s["qty"] for s in buy), 2), "way": _way(ws, live), "projects": projects, "jobs": jobs}


def view(user):
    """GET /api/overview"""
    try:
        live = track._data().get("n") or {}
    except Exception:
        live = {}
    return {"cars": [one(c, live) for c in store.cars_for(user)["cars"]]}


def tick(user, car_id, item_id, body):
    """POST /api/storerun/<car>/<item>: { have: true, price?, date? } = bought it; { have: false, price?, buyer? } = back to "to buy"
    (price / buyer as they were). Sending the same thing twice changes nothing, so a phone may repeat what it isn't sure got through."""
    user = store.norm_user(user)
    have = bool(body.get("have"))
    price = body.get("price")
    day = body.get("date") if isinstance(body.get("date"), str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", body["date"]) else date.today().isoformat()

    def change(ws):
        s = next((x for x in ws.get("shopping") or [] if isinstance(x, dict) and x.get("id") == item_id), None)
        if not s:
            raise KeyError(item_id)
        s["status"] = "have" if have else "need"
        s["bought"] = (s.get("bought") or day) if have else ""
        if isinstance(price, str):
            s["price"] = price.strip()[:40]
        if have:
            s["buyer"] = s.get("buyer") or user
        elif body.get("buyer") == "" and s.get("buyer") == user:
            s["buyer"] = ""
        s["updated"] = store._iso_ms()
        return s
    with store._lock:
        car, _ = store.require(user, car_id, "edit")
        s = notify._write_ws(user, car_id, change)
        ws = store.get_workspace(car_id)
    store.sync_bought(car, ws)   # a tool that was bought goes in its buyer's toolbox
    return {"ok": True, "id": item_id, "status": s["status"], "price": s.get("price") or ""}
