#!/usr/bin/env bash
# Photo-studio Python environment (CPython 3.11 + Blender 4.5 LTS as a module, CPU-only Cycles, ~400 MB).
#
# The environment lives in a shared cache, $ART_VENV (default: $HOME/.art-venv), and tools/art/.venv is a symlink to
# it, so every checkout / worktree reuses one install:
#   1. tools/art/.venv already imports bpy                  -> nothing to do
#   2. $ART_VENV exists and imports bpy                      -> link it (pip only runs if requirements.txt changed)
#   3. otherwise                                             -> create $ART_VENV, install, link
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python3.11}"
ART_VENV="${ART_VENV:-$HOME/.art-venv}"
STAMP_NAME=".pocket-rim-art-requirements.sha256"
REQ_SHA="$(sha256sum requirements.txt | cut -d' ' -f1)"

works() { [ -x "$1/bin/python" ] && "$1/bin/python" -c "import bpy" >/dev/null 2>&1; }

sync_requirements() {
  local venv="$1"
  if [ "$(cat "$venv/$STAMP_NAME" 2>/dev/null || true)" != "$REQ_SHA" ]; then
    "$venv/bin/python" -m pip install --upgrade pip
    "$venv/bin/python" -m pip install -r requirements.txt
    echo "$REQ_SHA" > "$venv/$STAMP_NAME"
  fi
}

if [ -e .venv ] && works .venv; then
  sync_requirements "$(cd .venv && pwd -P)"
  echo "art venv: reusing $(cd .venv && pwd -P)"
elif works "$ART_VENV"; then
  sync_requirements "$ART_VENV"
  rm -rf .venv
  ln -s "$ART_VENV" .venv
  echo "art venv: linked cached $ART_VENV"
else
  "$PY" -m venv "$ART_VENV"
  sync_requirements "$ART_VENV"
  rm -rf .venv
  ln -s "$ART_VENV" .venv
  echo "art venv: created $ART_VENV"
fi
.venv/bin/python -c "import bpy; print('bpy', bpy.app.version_string)"
