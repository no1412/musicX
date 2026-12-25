"""Download the live SQLite database (db + wal + shm) into skill runtime/musicx-live/."""

import os

from skill_env import HOST, LOCAL_DB_DIR, REMOTE_DIR, SSH_PASS, SSH_PORT, SSH_USER, add_pylib, require

require("MX_HOST", "MX_SSH_USER", "MX_SSH_PASS", "MX_REMOTE_DIR")
add_pylib()
import paramiko  # noqa: E402

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(HOST, port=SSH_PORT, username=SSH_USER, password=SSH_PASS, timeout=20)
sftp = client.open_sftp()
os.makedirs(LOCAL_DB_DIR, exist_ok=True)
for suffix in ("", "-wal", "-shm"):
    remote = f"{REMOTE_DIR}/data/music.db{suffix}"
    local = os.path.join(LOCAL_DB_DIR, f"music.db{suffix}")
    try:
        st = sftp.stat(remote)
        sftp.get(remote, local)
        print(suffix or "db", st.st_size, "->", local)
    except Exception as error:
        print("skip", remote, error)
sftp.close()
client.close()
