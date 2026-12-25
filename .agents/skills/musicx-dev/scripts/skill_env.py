"""Shared environment loader for MusicX skill helper scripts.

Reads local.env from the skill root (without overriding real environment
variables), adds the bundled/local pylib directory to sys.path for paramiko,
and exposes common paths/connection settings.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = SKILL_DIR / "local.env"
RUNTIME_DIR = SKILL_DIR / "runtime"


def _load_env_file() -> None:
    if not ENV_FILE.exists():
        return
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_env_file()
RUNTIME_DIR.mkdir(parents=True, exist_ok=True)


def env(name: str, default: str = "") -> str:
    return os.environ.get(name) or default


def require(*names: str) -> None:
    missing = [name for name in names if not env(name)]
    if missing:
        raise SystemExit(
            "missing required config: " + ", ".join(missing)
            + ". Copy local.env.example to local.env and fill in the values."
        )


def add_pylib() -> None:
    candidates = [RUNTIME_DIR / "pylib"]
    configured = env("MX_PYLIB")
    if configured:
        candidates.append(Path(configured))
    for candidate in candidates:
        if candidate.exists() and str(candidate) not in sys.path:
            sys.path.insert(0, str(candidate))
            return


HOST = env("MX_HOST")
SSH_PORT = int(env("MX_SSH_PORT", "22"))
SSH_USER = env("MX_SSH_USER")
SSH_PASS = env("MX_SSH_PASS")
SUDO_PASS = env("MX_SUDO_PASS")
APP_BASE = env("MX_APP_BASE", "http://localhost:8008").rstrip("/")
API_BASE = env("MX_API_BASE", APP_BASE + "/api/v1").rstrip("/")
REMOTE_DIR = env("MX_REMOTE_DIR")
REMOTE_DB = env("MX_REMOTE_DB", (REMOTE_DIR + "/data/music.db") if REMOTE_DIR else "")
LOCAL_REPO = Path(env("MX_LOCAL_REPO", str(SKILL_DIR.parents[2]))).resolve()
TEMP_DIR = Path(env("MX_TEMP_DIR", str(RUNTIME_DIR)))
TOKEN_FILE = RUNTIME_DIR / "live_token.txt"
LOCAL_DB_DIR = RUNTIME_DIR / "musicx-live"
LOCAL_DB = LOCAL_DB_DIR / "music.db"
PYTHON = env("MX_PYTHON", sys.executable)
NODE = env("MX_NODE", "node")
NPM = env("MX_NPM", "npm")
CHROME = env("MX_CHROME", "chrome")
GO = env("MX_GO", "go")
GOROOT = env("MX_GOROOT", "")
FFMPEG = env("MX_FFMPEG", "ffmpeg")
FFPROBE = env("MX_FFPROBE", "ffprobe")
SCREENSHOT_DIR = Path(env("MX_SCREENSHOT_DIR", str(LOCAL_REPO / "docs" / "screenshots")))
