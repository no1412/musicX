"""Runs ON THE LIVE HOST: insert a temporary admin session (UA readme-shots).

Usage: python3 /tmp/create_live_session.py [db_path]
Prints the raw session token on stdout.
"""

import hashlib
import os
import secrets
import sqlite3
import sys
import time
import uuid

DB = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("MX_REMOTE_DB", "")
if not DB:
    raise SystemExit("MX_REMOTE_DB is required (or pass db_path)")
now_ms = int(time.time() * 1000)
token = secrets.token_urlsafe(32)
token_hash = hashlib.sha256(token.encode()).hexdigest()
session_id = str(uuid.uuid4())

con = sqlite3.connect(DB, timeout=15)
cur = con.cursor()
cur.execute("delete from sessions where user_agent = ?", ("readme-shots",))
row = cur.execute("select id from users where username='admin' and role='admin'").fetchone()
if not row:
    raise SystemExit("no admin user")
cur.execute(
    "insert into sessions (id, user_id, token_hash, user_agent, created_at, expires_at) values (?, ?, ?, ?, ?, ?)",
    (session_id, row[0], token_hash, "readme-shots", now_ms, now_ms + 3600_000),
)
con.commit()
con.close()
print(token)
