#!/bin/sh
# Run on the live host via remote_run.py (which exports MX_SUDO_PASS / paths).
set -u
: "${MX_REMOTE_DIR:?Set MX_REMOTE_DIR in local.env (remote_run.py exports it)}"
: "${MX_SUDO_PASS:?Set MX_SUDO_PASS in local.env (remote_run.py exports it)}"
cd "$MX_REMOTE_DIR" || exit 1
APP_PORT="${MX_APP_PORT:-8008}"

echo "=== build start: $(date '+%F %T')"
printf '%s\n' "$MX_SUDO_PASS" | sudo -S docker compose build > /tmp/musicx-build.log 2>&1
rc=$?
echo "=== build exit: $rc at $(date '+%F %T')"
if [ "$rc" -ne 0 ]; then tail -n 40 /tmp/musicx-build.log; exit "$rc"; fi
tail -n 6 /tmp/musicx-build.log
echo "=== recreate"
printf '%s\n' "$MX_SUDO_PASS" | sudo -S docker compose up -d --force-recreate 2>&1 | tail -n 6
sleep 2
echo "=== status"
printf '%s\n' "$MX_SUDO_PASS" | sudo -S docker ps --filter name=musicx --format '{{.Names}} {{.Status}} {{.Ports}}' 2>/dev/null
echo "=== local checks"
for p in /api/v1/health /api/v1/auth/status / /favicon.svg /songs; do
  printf "%s -> " "$p"
  curl -s -o /dev/null -m 5 -w "%{http_code} %{content_type} %{size_download}b\n" "http://127.0.0.1:${APP_PORT}$p"
done
