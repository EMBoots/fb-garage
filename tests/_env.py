"""Shared set-up for the tests: puts the repo on the import path and points every data folder at a throw-away temp
folder BEFORE store / server are imported, so a test run can never touch real data (GARAGE_DATA is always overridden)."""
import atexit
import os
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

TMP = tempfile.mkdtemp(prefix="peeg-test-")
atexit.register(shutil.rmtree, TMP, True)
os.environ["GARAGE_DATA"] = os.path.join(TMP, "data")
os.environ["GARAGE_MANUALS"] = os.path.join(TMP, "manuals")
os.environ["GARAGE_BACKUPS"] = "off"   # no background backup thread; tests call backup.make() themselves
os.environ["GARAGE_REMINDERS"] = "off"   # no reminder thread either (tests call notify.run())
os.environ.pop("GARAGE_BACKUP_DAYS", None)
os.makedirs(os.environ["GARAGE_MANUALS"], exist_ok=True)

import store  # noqa: E402


def fresh_data():
    """A new, empty data folder for one test (store, fun and backup all read it through store.DATA)."""
    d = tempfile.mkdtemp(dir=TMP)
    store.init(d)
    store._fails.clear()
    return d


def stamp(sec):
    """An ISO time `sec` seconds from now (workspace records compare `updated` as text)."""
    import time
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() + sec)) + ".000Z"
