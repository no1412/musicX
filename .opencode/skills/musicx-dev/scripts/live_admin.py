"""Small HTTP helper for live /api/v1 requests using the temporary live token.

Token is stored in skill runtime/live_token.txt (created by open_live_session.py).
"""

import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

from skill_env import API_BASE, TOKEN_FILE


def token() -> str:
    if not TOKEN_FILE.exists():
        raise SystemExit(f"missing {TOKEN_FILE}; run open_live_session.py first")
    return TOKEN_FILE.read_text(encoding="utf-8").strip()


def req(method: str, path: str, body=None, timeout: int = 20):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(
        API_BASE + path,
        method=method,
        data=data,
        headers={
            "Cookie": "musicx_session=" + token(),
            "X-Requested-With": "MusicX",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8")


if __name__ == "__main__":
    for method, path in [
        ("GET", "/admin/libraries"),
        ("GET", "/admin/scans?limit=5"),
        ("GET", "/settings/transcode-cache"),
    ]:
        status, text = req(method, path)
        print(method, path, status, text[:1000])
