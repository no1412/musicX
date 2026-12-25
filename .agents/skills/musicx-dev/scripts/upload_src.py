"""Pack the local MusicX source tree and sync it to the live host.

Excludes node_modules/dist/.git/runtime data/secrets and the .agents/.opencode
skill directories so local.env is never uploaded. Archive is kept in skill runtime/.
"""

import os
import sys
import tarfile

from skill_env import HOST, LOCAL_REPO, REMOTE_DIR, RUNTIME_DIR, SSH_PASS, SSH_PORT, SSH_USER, add_pylib, require

require("MX_HOST", "MX_SSH_USER", "MX_SSH_PASS", "MX_REMOTE_DIR")
add_pylib()
import paramiko  # noqa: E402

ROOT = LOCAL_REPO
ARCHIVE = RUNTIME_DIR / "musicx-src.tar.gz"

EXCLUDE_DIRS = {"web/node_modules", "web/dist", "backend/data", "data", "media", "backups", ".git", ".agents", ".opencode"}
EXCLUDE_FILES = {
    "backend/build.log",
    "backend/vet.log",
    "web/build.log",
    "web/npm-install.log",
    "backend/musicx",
    "backend/musicx.exe",
    ".env",
    "local.env",
}

files = []
for name in sorted(os.listdir(ROOT)):
    full = os.path.join(ROOT, name)
    if os.path.isfile(full):
        if name not in EXCLUDE_FILES:
            files.append(name)
    elif os.path.isdir(full):
        if name in EXCLUDE_DIRS:
            continue
        for dirpath, dirnames, filenames in os.walk(full):
            rel_dir = os.path.relpath(dirpath, ROOT).replace(os.sep, "/")
            dirnames[:] = [d for d in dirnames if f"{rel_dir}/{d}" not in EXCLUDE_DIRS and d not in (".git", "node_modules", "dist")]
            for fn in filenames:
                rel = f"{rel_dir}/{fn}"
                if rel in EXCLUDE_FILES or fn.endswith(".log") or fn.endswith(".test"):
                    continue
                files.append(rel)


def _normalize(ti):
    if ti.isdir():
        ti.mode = 0o755
    elif ti.isfile():
        ti.mode = 0o644
    ti.uid = ti.gid = 0
    ti.uname = ti.gname = ""
    return ti


with tarfile.open(ARCHIVE, "w:gz") as tf:
    for rel in files:
        tf.add(os.path.join(ROOT, rel.replace("/", os.sep)), arcname=rel, filter=_normalize)
print(f"archive: {ARCHIVE} ({os.path.getsize(ARCHIVE)} bytes, {len(files)} files)")

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(HOST, port=SSH_PORT, username=SSH_USER, password=SSH_PASS, timeout=20)
try:
    sftp = client.open_sftp()
    sftp.put(str(ARCHIVE), "/tmp/musicx-src.tar.gz")
    sftp.close()
    cmd = (
        f"mkdir -p {REMOTE_DIR} && tar -xzf /tmp/musicx-src.tar.gz -C {REMOTE_DIR} && "
        f"rm -f /tmp/musicx-src.tar.gz && ls -la {REMOTE_DIR}"
    )
    _, stdout, stderr = client.exec_command(cmd, timeout=120)
    out = stdout.read().decode("utf-8", "replace")
    err = stderr.read().decode("utf-8", "replace")
    rc = stdout.channel.recv_exit_status()
    print(out)
    if err:
        print(err, file=sys.stderr)
    sys.exit(rc)
finally:
    client.close()
