#!/usr/bin/env bash
# Get the newest FaceSort and restart it. Photos, names and passcodes are kept.
set -euo pipefail
cd /opt/facesort
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "FaceSort updated."
