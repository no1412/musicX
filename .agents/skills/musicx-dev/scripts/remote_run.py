"""Run a shell command on the live host over SSH.

Usage:
  python remote_run.py "command ..."
  python remote_run.py --file /path/to/script.sh

Exports MX_REMOTE_DIR / MX_REMOTE_DB / MX_SUDO_PASS from local.env so remote
scripts (such as /tmp/rebuild.sh) do not contain credentials.
"""

import shlex
import sys

from skill_env import HOST, REMOTE_DB, REMOTE_DIR, SSH_PASS, SSH_PORT, SSH_USER, SUDO_PASS, add_pylib, require

require("MX_HOST", "MX_SSH_USER", "MX_SSH_PASS", "MX_REMOTE_DIR")
add_pylib()
import paramiko  # noqa: E402


def connect():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, port=SSH_PORT, username=SSH_USER, password=SSH_PASS, timeout=20, banner_timeout=20, auth_timeout=20)
    return client


def main() -> None:
    if len(sys.argv) < 2:
        print("usage: remote_run.py <command> | remote_run.py --file <path>", file=sys.stderr)
        sys.exit(2)
    if sys.argv[1] == "--file":
        with open(sys.argv[2], "r", encoding="utf-8") as fh:
            cmd = fh.read()
    else:
        cmd = sys.argv[1]
    exports = (
        f"export MX_REMOTE_DIR={shlex.quote(REMOTE_DIR)} "
        f"MX_REMOTE_DB={shlex.quote(REMOTE_DB)} "
        f"MX_SUDO_PASS={shlex.quote(SUDO_PASS)}\n"
    )
    client = connect()
    try:
        _, stdout, stderr = client.exec_command(exports + cmd, timeout=1800, get_pty=False)
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        rc = stdout.channel.recv_exit_status()
        if out:
            print(out, end="")
        if err:
            print(err, end="", file=sys.stderr)
        sys.exit(rc)
    finally:
        client.close()


if __name__ == "__main__":
    main()
