"""Runs ON THE LIVE HOST: remove temporary live sessions (user_agent=readme-shots)
and optionally clean up temporary test users passed as arguments.

Usage: python3 cleanup_live_session.py [username_or_prefix ...]
Prefix arguments starting with '*' are treated as LIKE patterns; otherwise exact username.
"""

import os
import sqlite3
import sys

DB = os.environ.get("MX_REMOTE_DB", "")
if not DB:
    raise SystemExit("MX_REMOTE_DB is required")
con = sqlite3.connect(DB, timeout=15)
cur = con.cursor()
cur.execute("PRAGMA foreign_keys = ON")
cur.execute("delete from sessions where user_agent = ?", ("readme-shots",))
print("deleted temp sessions:", cur.rowcount)

for arg in sys.argv[1:]:
    if arg.startswith("*"):
        rows = cur.execute("select id, username from users where username like ?", ("%" + arg[1:],)).fetchall()
    else:
        rows = cur.execute("select id, username from users where username = ?", (arg,)).fetchall()
    for uid, name in rows:
        for table in ("library_users", "sessions", "playlists", "favorites", "play_history", "playback_positions"):
            cur.execute(f"delete from {table} where user_id = ?", (uid,))
        cur.execute("delete from users where id = ?", (uid,))
        print("deleted temp user:", name, uid)

con.commit()
print("users:", cur.execute("select username, role from users order by created_at").fetchall())
print("library_users:", cur.execute("select library_id, user_id from library_users").fetchall())
print("libraries:", cur.execute("select name, grant_all_users from libraries order by created_at").fetchall())
print("playlists:", cur.execute("select name from playlists order by updated_at desc").fetchall())
print("migrations:", cur.execute("select version from schema_migrations order by version").fetchall())
con.close()
