"""Fun stuff: bot blackjack for play money ("funnybucks"; not real money, nothing can be bought or cashed out).

Per account in data/users/<user>/fun.json (deleted with the account):
  { "balance": int, "lastClaim": epoch seconds | 0, "low": epoch seconds it went under AUTO_BELOW | None, "stats": { hands, wins, losses, pushes, blackjacks, best },
    "game": None | { "shoe": [card], "dealer": [card], "hands": [{ cards, bet, done, doubled, split, result, win }],
                     "cur": hand index, "over": bool, "net": int } }
A card is "<rank><suit>" (rank A 2-9 T J Q K, suit S H D C). The whole round lives on the server so reloading or
calling the API by hand can't peek at the hole card or the next card.

Rules: 6-deck shoe (reshuffled when fewer than 78 cards are left at a deal), dealer stands on soft 17, dealer peeks for
blackjack with an ace or ten showing, blackjack pays 3:2 (rounded down), double on any first two cards (also after a
split), split one pair once (split aces get one card each; 21 after a split is not a blackjack), no insurance or surrender.

The hourly 100: claimed by hand with AUTO_BELOW funnybucks or more; under that it comes in by itself every hour (owner request 58), also
while nobody is looking. Nothing runs for it: _auto() adds what's due whenever the file is read. Only hours spent under the line count.
"""
import secrets
import time

import store

START = 1000
CLAIM = 100
CLAIM_EVERY = 3600
AUTO_BELOW = 1000
MAX_BET = 1_000_000
_rng = secrets.SystemRandom()
RANKS = "A23456789TJQK"
SUITS = "SHDC"


def _path(user):
    return store.p("users", store.norm_user(user), "fun.json")


def _load(user):
    d = store.read_json(_path(user), None)
    if not isinstance(d, dict):
        d = {"balance": START, "lastClaim": 0, "stats": {}, "game": None}
    d.setdefault("stats", {})
    d.setdefault("game", None)
    d["balance"] = max(0, int(d.get("balance", START)))
    return d


def _worth(d):
    """the balance with what's on the table: a bet in a hand that isn't over yet is still theirs"""
    g = d.get("game")
    return d["balance"] + (sum(h["bet"] for h in g["hands"]) if g and not g["over"] else 0)


def _auto(d):
    """Add the hourly 100s that came in by themselves; returns how much that was."""
    now, got = int(time.time()), 0
    if _worth(d) < AUTO_BELOW and not d.get("low"):
        d["low"] = now
    while _worth(d) < AUTO_BELOW:
        due = max(int(d.get("lastClaim", 0)) + CLAIM_EVERY, d["low"])
        if due > now:
            return got
        d["balance"] += CLAIM
        d["lastClaim"] = due
        got += CLAIM
    d["low"] = None
    return got


def _save(user, d):
    store.write_json(_path(user), d, backup=False)


def _value(cards):
    """(total, soft) of a hand: aces count 11 while that doesn't bust it."""
    total, aces = 0, 0
    for c in cards:
        r = c[0]
        if r == "A":
            aces += 1
            total += 1
        else:
            total += 10 if r in "TJQK" else int(r)
    soft = aces and total + 10 <= 21
    return (total + 10 if soft else total), bool(soft)


def _bj(cards):
    return len(cards) == 2 and _value(cards)[0] == 21


def _shoe():
    s = [r + x for r in RANKS for x in SUITS] * 6
    _rng.shuffle(s)
    return s


def _ten(c):
    return c[0] in "TJQK"


def public(user):
    """What the client sees: balance, claim timer, stats and the round without the hole card / shoe."""
    with store._lock:
        d = _load(user)
        was = d.get("low")
        got = _auto(d)
        if got or d["low"] != was:
            _save(user, d)
        return _view(d, got)


def board():
    """Leaderboard: every account that may play (the Blackjack role, a group with it, or admin), richest first.
    Win % = hands won (blackjacks included) / hands played; None before the first hand."""
    rows = []
    for u in store.list_users():
        if "fun.blackjack" not in store.permissions(u["user"]):
            continue
        d = _load(u["user"])
        _auto(d)   # as they'd see it; saved when they come by
        st = d["stats"]
        hands = int(st.get("hands", 0))
        rows.append({"user": u["user"], "display": u.get("display") or u["user"], "balance": d["balance"], "hands": hands,
                     "wins": int(st.get("wins", 0)), "winPct": round(100 * st.get("wins", 0) / hands, 1) if hands else None})
    rows.sort(key=lambda r: (-r["balance"], -(r["winPct"] or 0), r["user"]))
    return rows


def _view(d, got=0):
    wait = max(0, int(d.get("lastClaim", 0)) + CLAIM_EVERY - int(time.time()))
    g = d.get("game")
    out = {"balance": d["balance"], "claimIn": wait, "claim": CLAIM, "auto": _worth(d) < AUTO_BELOW, "autoBelow": AUTO_BELOW, "collected": got, "stats": d["stats"], "game": None, "board": board()}
    if g:
        dealer = g["dealer"] if g["over"] else [g["dealer"][0], "??"]
        hands = []
        for i, h in enumerate(g["hands"]):
            v, soft = _value(h["cards"])
            hands.append({"cards": h["cards"], "bet": h["bet"], "value": v, "soft": soft, "done": h["done"],
                          "doubled": h.get("doubled", False), "result": h.get("result"), "win": h.get("win", 0),
                          "can": _can(d, g, i) if not g["over"] and i == g["cur"] else []})
        dv = _value(g["dealer"] if g["over"] else g["dealer"][:1])
        out["game"] = {"dealer": dealer, "dealerValue": dv[0], "dealerSoft": dv[1], "hands": hands, "cur": g["cur"],
                       "over": g["over"], "net": g.get("net", 0), "left": len(g["shoe"])}
    return out


def _can(d, g, i):
    h = g["hands"][i]
    if h["done"]:
        return []
    acts = ["hit", "stand"]
    if len(h["cards"]) == 2 and d["balance"] >= h["bet"]:
        acts.append("double")
        if len(g["hands"]) == 1 and _rank10(h["cards"][0]) == _rank10(h["cards"][1]):
            acts.append("split")
    return acts


def _rank10(c):
    return "T" if _ten(c) else c[0]


def claim(user):
    with store._lock:
        d = _load(user)
        got = _auto(d)
        if got:   # it came in by itself just now
            _save(user, d)
            return _view(d, got)
        t = int(time.time())
        if t - int(d.get("lastClaim", 0)) < CLAIM_EVERY:
            raise store.Denied("not yet: you can claim again in " + _mins(int(d["lastClaim"]) + CLAIM_EVERY - t))
        d["balance"] += CLAIM
        d["lastClaim"] = t
        _save(user, d)
        return _view(d)


def _mins(s):
    m = (s + 59) // 60
    return f"{m} minute{'s' if m != 1 else ''}"


def act(user, action, bet=None):
    with store._lock:
        d = _load(user)
        got = _auto(d)
        g = d.get("game")
        if action == "deal":
            if g and not g["over"]:
                raise store.Denied("finish this hand first")
            try:
                bet = int(bet)
            except (TypeError, ValueError):
                raise ValueError("bet: a whole number of funnybucks")
            if bet < 1:
                raise ValueError("bet at least 1")
            if bet > d["balance"] or bet > MAX_BET:
                raise store.Denied("you don't have that many funnybucks")
            shoe = g["shoe"] if g and len(g["shoe"]) >= 78 else _shoe()
            d["balance"] -= bet
            p1, d1, p2, d2 = shoe.pop(), shoe.pop(), shoe.pop(), shoe.pop()
            g = d["game"] = {"shoe": shoe, "dealer": [d1, d2], "hands": [{"cards": [p1, p2], "bet": bet, "done": False}],
                             "cur": 0, "over": False, "net": 0}
            pbj, dbj = _bj(g["hands"][0]["cards"]), _bj(g["dealer"])
            if pbj or (dbj and (d1[0] == "A" or _ten(d1))):   # player blackjack, or the dealer peeks and has one
                g["hands"][0]["done"] = True
                _finish(d, g)
        else:
            if not g or g["over"]:
                raise store.Denied("deal a hand first")
            i = g["cur"]
            h = g["hands"][i]
            if action not in _can(d, g, i):
                raise store.Denied(f"you can't {action} now")
            if action == "hit":
                h["cards"].append(g["shoe"].pop())
                if _value(h["cards"])[0] >= 21:
                    h["done"] = True
            elif action == "stand":
                h["done"] = True
            elif action == "double":
                d["balance"] -= h["bet"]
                h["bet"] *= 2
                h["doubled"] = True
                h["cards"].append(g["shoe"].pop())
                h["done"] = True
            elif action == "split":
                d["balance"] -= h["bet"]
                a, b = h["cards"]
                aces = a[0] == "A"
                g["hands"] = [{"cards": [a, g["shoe"].pop()], "bet": h["bet"], "done": aces, "split": True},
                              {"cards": [b, g["shoe"].pop()], "bet": h["bet"], "done": aces, "split": True}]
                for x in g["hands"]:
                    if _value(x["cards"])[0] == 21:
                        x["done"] = True
            _advance(d, g)
        got += _auto(d)
        _save(user, d)
        return _view(d, got)


def _advance(d, g):
    while g["cur"] < len(g["hands"]) and g["hands"][g["cur"]]["done"]:
        g["cur"] += 1
    if g["cur"] >= len(g["hands"]):
        g["cur"] = len(g["hands"]) - 1
        _finish(d, g)


def _finish(d, g):
    """Dealer plays (unless every hand is bust / it's settled by a blackjack), then each hand is paid."""
    hands = g["hands"]
    single_bj = len(hands) == 1 and not hands[0].get("split") and _bj(hands[0]["cards"])
    dbj = _bj(g["dealer"])
    live = [h for h in hands if _value(h["cards"])[0] <= 21]
    if live and not single_bj and not dbj:
        while True:
            v, soft = _value(g["dealer"])
            if v >= 17:
                break
            g["dealer"].append(g["shoe"].pop())
    dv = _value(g["dealer"])[0]
    st = d["stats"]
    net = 0
    for h in hands:
        pv = _value(h["cards"])[0]
        pbj = _bj(h["cards"]) and not h.get("split")
        if pv > 21:
            res, back = "bust", 0
        elif pbj and not dbj:
            res, back = "blackjack", h["bet"] + h["bet"] * 3 // 2
        elif dbj and not pbj:
            res, back = "lose", 0
        elif pbj and dbj:
            res, back = "push", h["bet"]
        elif dv > 21 or pv > dv:
            res, back = "win", h["bet"] * 2
        elif pv == dv:
            res, back = "push", h["bet"]
        else:
            res, back = "lose", 0
        h["result"], h["win"], h["done"] = res, back - h["bet"], True
        d["balance"] += back
        net += back - h["bet"]
        st["hands"] = st.get("hands", 0) + 1
        k = {"bust": "losses", "lose": "losses", "push": "pushes", "win": "wins", "blackjack": "wins"}[res]
        st[k] = st.get(k, 0) + 1
        if res == "blackjack":
            st["blackjacks"] = st.get("blackjacks", 0) + 1
    st["best"] = max(st.get("best", 0), net)
    g["net"] = net
    g["over"] = True
