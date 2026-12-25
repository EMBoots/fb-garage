"""Bot blackjack (fun.py): hand values, the hourly claim, bets, and that every round's money adds up."""
import random
import time
import unittest

import _env
import fun
import store


class Values(unittest.TestCase):
    def test_hand_values(self):
        self.assertEqual(fun._value(["AS", "KH"]), (21, True))
        self.assertEqual(fun._value(["AS", "AH", "9C"]), (21, True))
        self.assertEqual(fun._value(["AS", "AH", "9C", "KD"]), (21, False))
        self.assertEqual(fun._value(["TS", "6H", "9C"]), (25, False))
        self.assertTrue(fun._bj(["AS", "QD"]))
        self.assertFalse(fun._bj(["AS", "5D", "5C"]))


class Play(unittest.TestCase):
    def setUp(self):
        _env.fresh_data()
        store.create_user("player", "player password")
        fun._rng = random.Random(1234)   # repeatable shoes

    def tearDown(self):
        fun._rng = random.SystemRandom()

    def test_new_account_and_claim(self):
        v = fun.public("player")
        self.assertEqual(v["balance"], fun.START)
        self.assertIsNone(v["game"])
        v = fun.claim("player")
        self.assertEqual(v["balance"], fun.START + fun.CLAIM)
        with self.assertRaises(store.Denied):
            fun.claim("player")   # once an hour
        d = fun._load("player")
        d["lastClaim"] = int(time.time()) - fun.CLAIM_EVERY
        fun._save("player", d)
        self.assertEqual(fun.claim("player")["balance"], fun.START + 2 * fun.CLAIM)

    def _set(self, **kv):
        d = fun._load("player")
        d.update(kv)
        fun._save("player", d)

    def test_comes_in_by_itself_under_1000(self):
        now = int(time.time())
        # five hours under the line, last one 5.5 hours ago: five came in, the timer keeps its half hour
        self._set(balance=200, low=now - 9 * 3600, lastClaim=now - 5 * 3600 - 1800)
        v = fun.public("player")
        self.assertEqual((v["balance"], v["collected"], v["auto"]), (700, 500, True))
        self.assertAlmostEqual(v["claimIn"], 1800, delta=3)
        self.assertEqual(fun.public("player")["collected"], 0)   # once
        with self.assertRaises(store.Denied):
            fun.claim("player")

    def test_stops_at_1000_then_by_hand(self):
        now = int(time.time())
        self._set(balance=850, low=now - 99 * 3600, lastClaim=now - 99 * 3600)
        v = fun.public("player")
        self.assertEqual((v["balance"], v["collected"], v["auto"]), (1050, 200, False))
        self.assertEqual(fun.public("player")["balance"], 1050)   # nothing by itself from here
        self.assertEqual(fun.claim("player")["balance"], 1150)

    def test_only_hours_under_the_line_count(self):
        now = int(time.time())
        self._set(balance=300, lastClaim=now - 50 * 3600)   # just lost it: one that was waiting, not fifty
        self.assertEqual(fun.public("player")["balance"], 400)

    def test_a_bet_on_the_table_still_counts(self):
        self._set(balance=0, lastClaim=0, game={"shoe": ["2S"] * 100, "dealer": ["9S", "7H"], "cur": 0, "over": False, "net": 0,
                                                "hands": [{"cards": ["5S", "6H"], "bet": 5000, "done": False}]})
        v = fun.public("player")
        self.assertEqual((v["balance"], v["auto"]), (0, False))

    def test_bets(self):
        for bad in ("abc", None, 0, -5):
            with self.assertRaises(ValueError):
                fun.act("player", "deal", bad)
        with self.assertRaises(store.Denied):
            fun.act("player", "deal", fun.START + 1)
        with self.assertRaises(store.Denied):
            fun.act("player", "hit")   # no hand yet

    def test_hidden_card_stays_hidden(self):
        for _ in range(50):
            v = fun.act("player", "deal", 1)
            g = v["game"]
            if not g["over"]:
                self.assertEqual(g["dealer"][1], "??")
                self.assertNotIn("shoe", g)
                return
        self.fail("every hand ended at the deal")

    def test_money_adds_up(self):
        """Over many rounds with every kind of move, the balance changes by exactly each round's `net` (and what came in by itself)."""
        rng = random.Random(99)
        for _ in range(600):
            before = fun._load("player")["balance"]
            if before < 10:
                d = fun._load("player")
                d["balance"] = 1000
                fun._save("player", d)
                before = 1000
            v = fun.act("player", "deal", rng.choice([1, 5, 10]))
            got = v["collected"]   # the hourly 100 that came in by itself
            while not v["game"]["over"]:
                can = v["game"]["hands"][v["game"]["cur"]]["can"]
                v = fun.act("player", rng.choice(can))
                got += v["collected"]
            self.assertEqual(v["balance"] - before - got, v["game"]["net"])
        st = fun._load("player")["stats"]
        self.assertEqual(st["hands"], st.get("wins", 0) + st.get("losses", 0) + st.get("pushes", 0))

    def test_board_only_lists_players_with_the_role(self):
        store.create_user("admin", "admin password", admin=True)
        store.create_user("other", "other password")
        store.set_roles("player", ["blackjack"])
        names = [r["user"] for r in fun.board()]
        self.assertIn("player", names)
        self.assertIn("admin", names)
        self.assertNotIn("other", names)


if __name__ == "__main__":
    unittest.main()
