"""Remove temporary live sessions and optionally temp test users, then delete local token.

Usage: python close_live_session.py [username_or_*prefix ...]
"""

import shlex
import subprocess
import sys

from skill_env import PYTHON, RUNTIME_DIR, TOKEN_FILE

SCRIPTS = RUNTIME_DIR.parent / "scripts"


def main() -> None:
    upload = subprocess.run(
        [PYTHON, str(SCRIPTS / "remote_put.py"), str(SCRIPTS / "cleanup_live_session.py"), "/tmp/cleanup_live_session.py"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if upload.returncode != 0:
        print(upload.stdout, upload.stderr, file=sys.stderr)
        sys.exit(upload.returncode)
    remote_cmd = shlex.join(["python3", "/tmp/cleanup_live_session.py", *sys.argv[1:]])
    run = subprocess.run(
        [PYTHON, str(SCRIPTS / "remote_run.py"), remote_cmd + "; rm -f /tmp/cleanup_live_session.py /tmp/create_live_session.py"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    print(run.stdout, end="")
    if run.stderr:
        print(run.stderr, end="", file=sys.stderr)
    if run.returncode != 0:
        sys.exit(run.returncode)
    if TOKEN_FILE.exists():
        TOKEN_FILE.unlink()
        print("removed local token file")


if __name__ == "__main__":
    main()
