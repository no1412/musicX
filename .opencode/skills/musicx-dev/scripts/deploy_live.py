"""One-command live deploy: upload source, upload rebuild script, rebuild & recreate container.

Run this AFTER local `go test` and `npm run build` pass.
"""

import subprocess
import sys

from skill_env import PYTHON, RUNTIME_DIR

SCRIPTS = RUNTIME_DIR.parent / "scripts"


def run_step(args: list[str]) -> None:
    result = subprocess.run([PYTHON, *args])
    if result.returncode != 0:
        sys.exit(result.returncode)


def main() -> None:
    run_step([str(SCRIPTS / "upload_src.py")])
    run_step([str(SCRIPTS / "remote_put.py"), str(SCRIPTS / "rebuild.sh"), "/tmp/rebuild.sh"])
    run_step([str(SCRIPTS / "remote_run.py"), "sh /tmp/rebuild.sh"])


if __name__ == "__main__":
    main()
