"""Optional SQLite archive of closed matches. No credentials or individual player data."""
from pathlib import Path
import queue
import sqlite3
import sys
import threading

from network.room_players import RATE

APPLICATION = 0x544e524d
VERSION = 1
SCHEMA = """
CREATE TABLE rounds (
    id INTEGER PRIMARY KEY,
    opened TEXT NOT NULL,
    pool TEXT NOT NULL,
    mode TEXT NOT NULL,
    seats INTEGER NOT NULL,
    joins INTEGER NOT NULL,
    peak INTEGER NOT NULL,
    ticks INTEGER NOT NULL,
    linked INTEGER,
    tags INTEGER NOT NULL,
    reason TEXT NOT NULL
)
"""
INSERT = """INSERT INTO rounds (opened, pool, mode, seats, joins, peak, ticks, linked, tags, reason)
            VALUES (:opened, :pool, :mode, :seats, :joins, :peak, :ticks, :linked, :tags, :reason)"""


def connect(path, write=False):
    """Use a dedicated database. Never migrate or label an unrelated SQLite file."""
    mode = "rwc" if write else "ro"
    link = Path(path).absolute().as_uri() + "?mode=" + mode
    conn = sqlite3.connect(link, uri=True, timeout=3, check_same_thread=False)
    try:
        conn.row_factory = sqlite3.Row
        tag = conn.execute("PRAGMA application_id").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if write and not tag and not version and not conn.execute("SELECT 1 FROM sqlite_master").fetchone():
            with conn:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute(SCHEMA)
                conn.execute(f"PRAGMA application_id={APPLICATION}")
                conn.execute(f"PRAGMA user_version={VERSION}")
        elif tag != APPLICATION or version != VERSION:
            raise ValueError("expected a Tenon room archive (version 1)")
        return conn
    except BaseException:
        conn.close()
        raise


class Archive:
    """A slow disk should not block 30 Hz movement. Flush pending rows when the server closes."""

    def __init__(self, path):
        self.db = connect(path, True)
        self.pending = queue.Queue(maxsize=512)
        self.failure = None
        self.worker = threading.Thread(target=self.write, name="room-results", daemon=True)
        self.worker.start()

    def append(self, summary):
        try:
            self.pending.put_nowait(summary)
        except queue.Full:
            self.failed("room archive queue is full")

    def failed(self, reason):
        if self.failure is None:
            self.failure = str(reason)
            print("Tenon: match record was not saved:", reason, file=sys.stderr, flush=True)

    def write(self):
        while True:
            row = self.pending.get()
            if row is None:
                break
            try:
                with self.db:
                    self.db.execute(INSERT, row)
            except (sqlite3.Error, OverflowError) as error:
                self.failed(error)

    def close(self):
        if self.db is not None:
            self.pending.put(None)
            self.worker.join()
            self.db.close()
            self.db = None
        if self.failure is not None:
            raise OSError("incomplete room archive: " + self.failure)


def report(path, limit, pool=None):
    db = connect(path)
    try:
        db.execute("BEGIN")
        where = " WHERE pool = ?" if pool is not None else ""
        args = (pool,) if pool is not None else ()
        totals = db.execute("""SELECT COUNT(*) AS rounds, COALESCE(SUM(joins),0) AS joins,
                  COALESCE(MAX(peak),0) AS peak, COUNT(linked) AS wins,
                  COALESCE(SUM(tags),0) AS tags, MIN(linked) AS best
                  FROM rounds""" + where, args).fetchone()
        rows = db.execute("SELECT * FROM rounds" + where + " ORDER BY id DESC LIMIT ?", (*args, limit))
        return dict(version=VERSION, rate=RATE, pool=pool, totals=dict(totals), rows=list(map(dict, rows)))
    finally:
        db.close()
