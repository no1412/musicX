"""Create a temporary live admin session and save its token to runtime/live_token.txt.

Uploads create_live_session.py, runs it over SSH, captures stdout token.
"""

import subprocess
import sys

from skill_env import PYTHON, RUNTIME_DIR, TOKEN_FILE, add_pylib

SCRIPTS = RUNTIME_DIR.parent / "scripts"


def main() -> None:
    upload = subprocess.run(
        [PYTHON, str(SCRIPTS / "remote_put.py"), str(SCRIPTS / "create_live_session.py"), "/tmp/create_live_session.py"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if upload.returncode != 0:
        print(upload.stdout, upload.stderr, file=sys.stderr)
        sys.exit(upload.returncode)
    run = subprocess.run(
        [PYTHON, str(SCRIPTS / "remote_run.py"), "python3 /tmp/create_live_session.py"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if run.returncode != 0:
        print(run.stdout, run.stderr, file=sys.stderr)
        sys.exit(run.returncode)
    token = run.stdout.strip().splitlines()[0].strip()
    TOKEN_FILE.write_text(token, encoding="utf-8")
    print(f"saved token to {TOKEN_FILE} (len={len(token)})")


if __name__ == "__main__":
    add_pylib()
    main()
