#!/usr/bin/env bash
# FaceSort - start on macOS / Linux
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  echo "First run: installing packages (a few minutes)..."
  python3 -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements.txt || exit 1
fi
exec .venv/bin/python -m uvicorn app:app --host 0.0.0.0 --port "${PORT:-8000}"
