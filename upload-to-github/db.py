"""SQLite storage. One file: data/facesort.db"""
from __future__ import annotations

import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

DATA_DIR = Path(os.getenv("FACESORT_DATA", Path(__file__).parent / "data")).resolve()
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "facesort.db"

_local = threading.local()
_write_lock = threading.RLock()

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  passcode TEXT NOT NULL UNIQUE,
  guests_can_edit INTEGER NOT NULL DEFAULT 0,
  created REAL NOT NULL,
  expires REAL
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  ext TEXT NOT NULL,
  sha1 TEXT NOT NULL,
  width INTEGER, height INTEGER,
  size INTEGER,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | processing | done | error
  error TEXT,
  created REAL NOT NULL,
  UNIQUE(album_id, sha1)
);
CREATE TABLE IF NOT EXISTS persons (
  id INTEGER PRIMARY KEY,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  name TEXT,
  share_token TEXT UNIQUE,
  cover_face_id INTEGER,
  num INTEGER,
  share_pin TEXT,
  created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS faces (
  id INTEGER PRIMARY KEY,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
  x1 REAL, y1 REAL, x2 REAL, y2 REAL,
  score REAL, quality REAL,
  emb BLOB NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,      -- 1 = placed by a person, never moved automatically
  ignored INTEGER NOT NULL DEFAULT 0      -- 1 = "not a guest / not a face"
);
CREATE TABLE IF NOT EXISTS rejects (       -- "this face is NOT this person"
  face_id INTEGER NOT NULL REFERENCES faces(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  PRIMARY KEY (face_id, person_id)
);
CREATE TABLE IF NOT EXISTS dismissed (     -- "these two are NOT the same person"
  a INTEGER NOT NULL, b INTEGER NOT NULL, PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS site (          -- start-page settings: name, colour, logo...
  key TEXT PRIMARY KEY, value TEXT
);
CREATE TABLE IF NOT EXISTS reviews (       -- what guests said; shown only when the owner approves
  id INTEGER PRIMARY KEY,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  person_id INTEGER UNIQUE REFERENCES persons(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL,
  text TEXT,
  name TEXT,
  approved INTEGER NOT NULL DEFAULT 0,
  created REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS faces_album ON faces(album_id);
CREATE INDEX IF NOT EXISTS faces_person ON faces(person_id);
CREATE INDEX IF NOT EXISTS faces_photo ON faces(photo_id);
CREATE INDEX IF NOT EXISTS photos_album ON photos(album_id, status);
"""


def conn() -> sqlite3.Connection:
    c = getattr(_local, "c", None)
    if c is None:
        c = sqlite3.connect(DB_PATH, timeout=30)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys=ON")
        _local.c = c
    return c


def init() -> None:
    with _write_lock:
        conn().executescript(SCHEMA)
        pcols = {r["name"] for r in conn().execute("PRAGMA table_info(photos)")}
        if "size" not in pcols:
            conn().execute("ALTER TABLE photos ADD COLUMN size INTEGER")
        # photos that were being worked on when the server stopped go back in the queue
        conn().execute("UPDATE photos SET status='queued' WHERE status='processing'")
        conn().execute("CREATE INDEX IF NOT EXISTS photos_name ON photos(album_id, filename, size)")
        acols = {r["name"] for r in conn().execute("PRAGMA table_info(albums)")}
        if "helpers_on" not in acols:   # album passcode is for helpers only, and off until the owner turns it on
            conn().execute("ALTER TABLE albums ADD COLUMN helpers_on INTEGER NOT NULL DEFAULT 0")
        for col, sql in (("message", "TEXT"), ("subject", "TEXT")):
            if col not in {r["name"] for r in conn().execute("PRAGMA table_info(albums)")}:
                conn().execute(f"ALTER TABLE albums ADD COLUMN {col} {sql}")
        if "settled_face" not in acols:   # faces up to this one are already sorted: later uploads never move them
            conn().execute("ALTER TABLE albums ADD COLUMN settled_face INTEGER NOT NULL DEFAULT 0")
            conn().execute("UPDATE albums SET settled_face=COALESCE((SELECT MAX(id) FROM faces WHERE album_id=albums.id), 0)")
        cols = {r["name"] for r in conn().execute("PRAGMA table_info(persons)")}
        for col in ("phone", "email", "sent_at"):
            if col not in cols:   # how to reach this person, and when their link was last sent
                conn().execute(f"ALTER TABLE persons ADD COLUMN {col} {'REAL' if col == 'sent_at' else 'TEXT'}")
        if "num" not in cols:
            conn().execute("ALTER TABLE persons ADD COLUMN num INTEGER")
        if "share_pin" not in cols:
            conn().execute("ALTER TABLE persons ADD COLUMN share_pin TEXT")
        for r in conn().execute("SELECT id FROM persons WHERE share_pin IS NULL").fetchall():
            conn().execute("UPDATE persons SET share_pin=? WHERE id=?", (new_pin(), r["id"]))
        conn().commit()


NEW_SESSION_AFTER = 30 * 60     # photos added this long after the last ones count as "added later"


def settle_if_new_session(album_id: int) -> None:
    """Called before photos are added. When the album was already filled earlier,
    everything sorted so far is frozen: new photos may join people, never move them."""
    import time
    with tx() as c:
        r = c.execute("SELECT MAX(created) t, SUM(status IN ('queued','processing')) busy FROM photos WHERE album_id=?",
                      (album_id,)).fetchone()
        if r["t"] and not r["busy"] and time.time() - r["t"] > NEW_SESSION_AFTER:
            c.execute("""UPDATE albums SET settled_face=MAX(settled_face,
                         COALESCE((SELECT MAX(id) FROM faces WHERE album_id=?), 0)) WHERE id=?""", (album_id, album_id))


def new_pin() -> str:
    """Password for a person's private link: 6 digits, easy to type on a phone."""
    import secrets
    return f"{secrets.randbelow(10**6):06d}"


def new_person(c, album_id: int, name=None) -> int:
    """Insert a person with the next stable number for the album ("Guest 12")."""
    import secrets
    import time
    n = c.execute("SELECT COALESCE(MAX(num), 0) + 1 FROM persons WHERE album_id=?", (album_id,)).fetchone()[0]
    cur = c.execute("INSERT INTO persons(album_id, name, num, created, share_token, share_pin) VALUES (?,?,?,?,?,?)",
                    (album_id, name, n, time.time(), secrets.token_urlsafe(12), new_pin()))
    return cur.lastrowid


@contextmanager
def tx():
    """Serialised write transaction."""
    with _write_lock:
        c = conn()
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise


def q(sql: str, *args):
    return conn().execute(sql, args).fetchall()


def q1(sql: str, *args):
    return conn().execute(sql, args).fetchone()


def get_site(key: str, default=None):
    r = q1("SELECT value FROM site WHERE key=?", key)
    return r["value"] if r else default


def set_site(key: str, value) -> None:
    with tx() as c:
        if value is None:
            c.execute("DELETE FROM site WHERE key=?", (key,))
        else:
            c.execute("INSERT INTO site(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                      (key, str(value)))


def album_dir(album_id: int) -> Path:
    p = DATA_DIR / "albums" / str(album_id)
    (p / "originals").mkdir(parents=True, exist_ok=True)
    (p / "view").mkdir(exist_ok=True)
    (p / "thumbs").mkdir(exist_ok=True)
    (p / "faces").mkdir(exist_ok=True)
    return p
