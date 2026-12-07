"""Automatic backups (backup.py): what goes in the zip, what stays out, keeping / pruning, and safe names."""
import os
import time
import unittest
import zipfile

import _env
import backup
import store


def touch(path, text="x"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


class Backups(unittest.TestCase):
    def setUp(self):
        self.d = _env.fresh_data()
        os.environ.pop("GARAGE_BACKUPS", None)   # default folder: <data>/backups
        store.create_user("owner", "owner password")
        touch(store.p("cars", "x", "car.json"), "{}")
        touch(store.p("cars", "x", "files", "abc.jpg"), "photo")
        touch(store.p("sessions.json"), "{}")
        touch(store.p("manual.db"), "index")
        touch(store.p("rockauto", "123.json"), "[]")
        touch(store.p("cars", "x", "workspace.json.tmp"), "half")

    def tearDown(self):
        os.environ["GARAGE_BACKUPS"] = "off"

    def test_contents(self):
        b = backup.make()
        self.assertRegex(b["name"], backup.NAME_RE)
        with zipfile.ZipFile(backup.path_of(b["name"])) as z:
            names = set(z.namelist())
        for want in ("accounts.json", "cars/x/car.json", "cars/x/files/abc.jpg", "BACKUP.txt"):
            self.assertIn(want, names)
        for skip in ("sessions.json", "manual.db", "rockauto/123.json", "cars/x/workspace.json.tmp"):
            self.assertNotIn(skip, names)
        self.assertFalse(any(n.startswith("backups/") for n in names))
        self.assertFalse(backup.due())

    def test_names_are_checked(self):
        for bad in ("../accounts.json", "peeg-2020-01-01-000000.zip/../../x", "", "peeg.zip"):
            with self.assertRaises(KeyError):
                backup.path_of(bad)

    def test_prune_keeps_newest(self):
        folder = backup.folder()
        os.makedirs(folder, exist_ok=True)
        old = time.time() - 100 * 86400
        for i in range(5):
            p = os.path.join(folder, f"peeg-2020-01-0{i + 1}-000000.zip")
            touch(p, "zip")
            os.utime(p, (old + i, old + i))
        backup.prune()
        left = [b["name"] for b in backup.listing()]
        self.assertEqual(len(left), backup.KEEP_MIN)
        self.assertEqual(left[0], "peeg-2020-01-05-000000.zip")


if __name__ == "__main__":
    unittest.main()
