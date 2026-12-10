#!/usr/bin/env bash
# Creates tools/art/.venv (CPython 3.11 + Blender 4.5 LTS as a module). ~400 MB download, CPU-only Cycles.
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python3.11}"
"$PY" -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
.venv/bin/python -c "import bpy; print('bpy', bpy.app.version_string)"
