"""Poll the latest live scan job until completion; optionally start a library scan.

Usage:
  python wait_scan.py                 # poll latest job
  python wait_scan.py <library_id> start
"""

import json
import sys
import time

import live_admin as admin


def main() -> None:
    lib = sys.argv[1] if len(sys.argv) > 1 else ""
    if len(sys.argv) > 2 and sys.argv[2] == "start":
        if not lib:
            raise SystemExit("library_id required to start scan")
        print(admin.req("POST", f"/admin/libraries/{lib}/scan"))
    deadline = time.time() + 300
    while time.time() < deadline:
        status, text = admin.req("GET", "/admin/scans?limit=1")
        if status != 200:
            print("scans error", status, text[:300])
            return
        item = json.loads(text)["items"][0]
        print(item["library_name"], item["status"], item["processed"], "/", item["total"], "updated", item["updated"], "skipped", item["skipped"], "errors", item["errors"])
        if item["status"] in ("completed", "failed", "canceled"):
            break
        time.sleep(3)


if __name__ == "__main__":
    main()
