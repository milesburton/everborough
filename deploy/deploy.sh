#!/usr/bin/env bash
# Builds the app, copies it to a self-hosted server and restarts it. See docs: guides/hosting.
set -euo pipefail
HOST="${EVERBOROUGH_HOST:?set EVERBOROUGH_HOST to user@host}"
cd "$(dirname "$0")/.."
npm run build
ssh "$HOST" 'mkdir -p everborough/dist everborough/deploy'
rsync -a --delete dist/ "$HOST:everborough/dist/"
rsync -a deploy/serve.ts deploy/everborough.service "$HOST:everborough/deploy/"
rsync -a package.json "$HOST:everborough/"
ssh "$HOST" 'sudo install -m 644 everborough/deploy/everborough.service /etc/systemd/system/everborough.service \
  && sudo systemctl daemon-reload \
  && sudo systemctl enable everborough >/dev/null 2>&1 \
  && sudo systemctl restart everborough'
for _ in $(seq 1 20); do
  if ssh "$HOST" 'curl -fsS http://127.0.0.1:8791/health'; then
    echo " healthy"
    exit 0
  fi
  sleep 0.5
done
echo "Everborough did not answer /health" >&2
ssh "$HOST" 'journalctl -u everborough -n 30 --no-pager' >&2
exit 1
