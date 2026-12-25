"""Upload one local file to a remote path over SFTP.

Usage: python remote_put.py <local> <remote>

Shell scripts are uploaded with LF line endings: a Windows checkout (core.autocrlf=true)
would otherwise ship CRLF and break `sh script.sh` on the host.
"""

import io
import sys
from pathlib import Path

from skill_env import HOST, SSH_PASS, SSH_PORT, SSH_USER, add_pylib, require

require("MX_HOST", "MX_SSH_USER", "MX_SSH_PASS")
add_pylib()
import paramiko  # noqa: E402

if len(sys.argv) != 3:
    raise SystemExit("usage: remote_put.py <local> <remote>")

local, remote = sys.argv[1], sys.argv[2]
data = Path(local).read_bytes()
if remote.endswith(".sh"):
    data = data.replace(b"\r\n", b"\n")
client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(HOST, port=SSH_PORT, username=SSH_USER, password=SSH_PASS, timeout=20)
try:
    sftp = client.open_sftp()
    sftp.putfo(io.BytesIO(data), remote)
    sftp.close()
finally:
    client.close()
print("uploaded", local, "->", remote)
