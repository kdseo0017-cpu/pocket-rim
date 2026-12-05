#!/usr/bin/env bash
# DeepSeek worker launcher (OpenCode).
# Usage:
#   TASK="$(./scripts/worker.sh --new-task)"   # unique empty task file: $TMPDIR/worker.XXXXXXXX/task.md
#   (write the instructions into "$TASK")
#   ./scripts/worker.sh "$TASK"
#
# Output files are derived from the task path, so parallel sessions/workers never share them:
#   <task>.log  <task>.verify.log  <task>.protected.diff     (<task> = task path minus ".md")
# A task file inside the repository would pollute the worker's diff, so its outputs go to a
# fresh temp directory instead (the paths are printed).
#
# Pipeline:
#   1. Snapshot the working tree and back up protected files.
#   2. Run the worker:  timeout $WORKER_TIMEOUT opencode run --model $WORKER_MODEL "$(cat task)"
#      Full output -> $WORKER_LOG.
#   3. Protected-file guard: if the worker created/changed/deleted a protected file,
#      the file is restored from the backup, the worker's diff is saved to
#      $WORKER_PROTECTED_DIFF and the run fails.
#   4. Print `git status -s` and a diff --stat of ONLY the worker's changes
#      (new untracked files included).
#   5. Independent verification: run $WORKER_VERIFY_CMD (the worker's own exit code
#      is never trusted as "tests pass").
#
# Exit codes:
#   0    worker OK, guard OK, verification passed
#   2    usage error (missing/empty task file)
#   3    protected-file guard violation (files restored)
#   4    verification command failed
#   124  worker timed out
#   127  opencode not found
#   *    other worker failure (opencode exit code)
#
# Environment overrides (optional):
#   WORKER_MODEL           default: opencode-go/deepseek-v4.1-flash
#   WORKER_TIMEOUT         seconds, default: 240
#   WORKER_LOG             default: <task>.log
#   WORKER_VERIFY_CMD      default: "npm test && npm run typecheck"  (empty string = skip)
#   WORKER_VERIFY_LOG      default: <task>.verify.log
#   WORKER_PROTECTED       space-separated git pathspecs (replaces the default list)
#   WORKER_PROTECTED_DIFF  default: <task>.protected.diff
#   WORKER_START_STAGGER   seconds between parallel opencode startups, default: 2 (0 = off)
set -uo pipefail

TASK_FILE="${1:-}"
MODEL="${WORKER_MODEL:-opencode-go/deepseek-v4.1-flash}"
TIMEOUT_SEC="${WORKER_TIMEOUT:-240}"
VERIFY_CMD="${WORKER_VERIFY_CMD-npm test && npm run typecheck}"

# Fresh, unique directory under $TMPDIR (portable: GNU and BSD mktemp).
new_temp_dir() {
  local base="${TMPDIR:-/tmp}"
  mktemp -d "${base%/}/worker.XXXXXXXX"
}

if [[ -n "${WORKER_PROTECTED:-}" ]]; then
  read -r -a PROTECTED <<<"$WORKER_PROTECTED"
else
  PROTECTED=(
    ':(glob)src/**/types.ts'
    ':(glob)src/**/types/**'
    ':(glob)src/**/*.test.ts'
    ':(glob)src/**/*.test.tsx'
    ':(glob)src/**/testHelpers.ts'
    ':(glob)src/data/**'
    'package.json'
    'package-lock.json'
    'tsconfig.base.json'
    'tsconfig.json'
    'tsconfig.node.json'
    'tsconfig.sim.json'
    'vite.config.ts'
    'vitest.config.ts'
    'index.html'
    '.gitignore'
    '.claudeignore'
    'CLAUDE.md'
    'public/manifest.webmanifest'
    ':(glob)public/icons/**'
    ':(glob)docs/**'
    ':(glob)scripts/**'
    ':(glob).github/**'
  )
fi

if [[ -z "$TASK_FILE" ]]; then
  echo "usage: $0 <task-file.md> | --new-task" >&2
  exit 2
fi
if [[ "$TASK_FILE" == "--new-task" ]]; then
  task_dir="$(new_temp_dir)" || exit 1
  : >"$task_dir/task.md"
  printf '%s\n' "$task_dir/task.md"
  exit 0
fi
if [[ ! -s "$TASK_FILE" ]]; then
  echo "worker: task file not found or empty: $TASK_FILE" >&2
  exit 2
fi
if ! command -v opencode >/dev/null 2>&1; then
  echo "worker: opencode CLI not found in PATH" >&2
  exit 127
fi
TASK_FILE="$(cd "$(dirname "$TASK_FILE")" && pwd -P)/$(basename "$TASK_FILE")"

# Always run from the repository root so relative paths in the task resolve.
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "worker: not inside a git repository" >&2
  exit 2
}
cd "$REPO_ROOT" || exit 1

# Per-task output files (see header).
OUT_BASE="${TASK_FILE%.md}"
case "$OUT_BASE" in
  "$REPO_ROOT"/*) OUT_BASE="$(new_temp_dir)/task" || exit 1 ;;
esac
LOG_FILE="${WORKER_LOG:-$OUT_BASE.log}"
VERIFY_LOG="${WORKER_VERIFY_LOG:-$OUT_BASE.verify.log}"
PROTECTED_DIFF="${WORKER_PROTECTED_DIFF:-$OUT_BASE.protected.diff}"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
BACKUP_DIR="$WORK_DIR/protected"

# Tree object of the current working tree (tracked + untracked, minus ignored),
# built in a throw-away index so the real index is never touched.
worktree_tree() {
  local idx="$WORK_DIR/index.$1"
  cp "$(git rev-parse --git-path index)" "$idx" 2>/dev/null || true
  GIT_INDEX_FILE="$idx" git add -A >/dev/null 2>&1
  GIT_INDEX_FILE="$idx" git write-tree
}

# "<sha256>  <path>" for every protected file that exists (tracked or untracked).
protected_manifest() {
  git ls-files -co --exclude-standard -z -- "${PROTECTED[@]}" 2>/dev/null \
    | sort -zu \
    | while IFS= read -r -d '' f; do
        [[ -f "$f" ]] && printf '%s  %s\n' "$(sha256sum <"$f" | cut -d' ' -f1)" "$f"
      done
}

backup_protected() {
  local f
  while IFS= read -r f; do
    mkdir -p "$BACKUP_DIR/$(dirname "$f")"
    cp -p "$f" "$BACKUP_DIR/$f"
  done < <(printf '%s\n' "$1" | sed -E 's/^[0-9a-f]+  //' | sed '/^$/d')
}

# ---------------------------------------------------------------------------
# 1. Snapshot
# ---------------------------------------------------------------------------
TREE_BEFORE="$(worktree_tree before)"
MANIFEST_BEFORE="$(protected_manifest)"
backup_protected "$MANIFEST_BEFORE"

# ---------------------------------------------------------------------------
# 2. Run worker
# ---------------------------------------------------------------------------
# Stagger parallel opencode startups (default 2s gap) so concurrent server
# initializations do not collide and exit 1; worker bodies still run in parallel.
START_STAGGER_SEC="${WORKER_START_STAGGER:-2}"
if (( START_STAGGER_SEC > 0 )); then
  stagger_wait() {
    local stamp_file="${TMPDIR:-/tmp}/pocket-rim-opencode-start.ts"
    local now last wait_sec
    now=$(date +%s)
    last=0
    [[ -f "$stamp_file" ]] && read -r last <"$stamp_file" 2>/dev/null || true
    [[ "$last" =~ ^[0-9]+$ ]] || last=0
    wait_sec=$(( last + START_STAGGER_SEC - now ))
    if (( wait_sec > 0 )); then
      sleep "$wait_sec"
      now=$(date +%s)
    fi
    printf '%s\n' "$now" >"$stamp_file"
  }
  lock_file="${TMPDIR:-/tmp}/pocket-rim-opencode-start.lock"
  if command -v flock >/dev/null 2>&1; then
    (
      flock -x 9
      stagger_wait
    ) 9>"$lock_file"
  else
    # Fallback when flock is unavailable: atomic mkdir spinlock with stale guard.
    lock_dir="${lock_file}.d"
    waited=0
    while ! mkdir "$lock_dir" 2>/dev/null; do
      sleep 0.2
      waited=$(( waited + 1 ))
      (( waited >= 50 )) && break
    done
    trap 'rmdir "$lock_dir" 2>/dev/null || true; rm -rf "$WORK_DIR"' EXIT
    stagger_wait
    rmdir "$lock_dir" 2>/dev/null || true
    trap 'rm -rf "$WORK_DIR"' EXIT
  fi
fi

start_ts=$(date +%s)
timeout "$TIMEOUT_SEC" opencode run --model "$MODEL" "$(cat "$TASK_FILE")" </dev/null >"$LOG_FILE" 2>&1
code=$?
elapsed=$(( $(date +%s) - start_ts ))

# ---------------------------------------------------------------------------
# 3. Protected-file guard
# ---------------------------------------------------------------------------
MANIFEST_AFTER="$(protected_manifest)"
guard_failed=0
if [[ "$MANIFEST_BEFORE" != "$MANIFEST_AFTER" ]]; then
  guard_failed=1
  mapfile -t violated < <(
    diff <(printf '%s\n' "$MANIFEST_BEFORE") <(printf '%s\n' "$MANIFEST_AFTER") \
      | grep -E '^[<>] ' | sed -E 's/^[<>] [0-9a-f]+  //' | sort -u
  )
  : >"$PROTECTED_DIFF"
  for p in "${violated[@]}"; do
    if [[ -f "$BACKUP_DIR/$p" ]]; then
      git diff --no-index -- "$BACKUP_DIR/$p" "$p" >>"$PROTECTED_DIFF" 2>/dev/null
      mkdir -p "$(dirname "$p")"
      cp -p "$BACKUP_DIR/$p" "$p"            # changed or deleted -> restore
    else
      git diff --no-index -- /dev/null "$p" >>"$PROTECTED_DIFF" 2>/dev/null
      rm -f -- "$p"                           # newly created -> remove
    fi
  done
  echo "worker: GUARD VIOLATION — worker touched protected files (restored):" >&2
  printf '  - %s\n' "${violated[@]}" >&2
  echo "  worker's diff saved to $PROTECTED_DIFF" >&2
fi

# ---------------------------------------------------------------------------
# 4. Report the worker's changes (after any restore)
# ---------------------------------------------------------------------------
TREE_AFTER="$(worktree_tree after)"
pct=$(( TIMEOUT_SEC > 0 ? elapsed * 100 / TIMEOUT_SEC : 0 ))
echo "worker: opencode exit=$code (model=$MODEL, ${elapsed}s = ${pct}% of ${TIMEOUT_SEC}s timeout, log=$LOG_FILE)"
if (( code != 124 && pct >= 75 )); then
  echo "worker: WARNING — used ${pct}% of the timeout; split the task or raise WORKER_TIMEOUT" >&2
fi
echo "----- git status -s -----"
git status -s
echo "----- worker changes (diff --stat, untracked included) -----"
git diff --stat "$TREE_BEFORE" "$TREE_AFTER"

if (( code != 0 )); then
  if (( code == 124 )); then
    echo "worker: TIMEOUT after ${TIMEOUT_SEC}s" >&2
  else
    echo "worker: FAILED exit=$code" >&2
  fi
  echo "----- last 40 lines of $LOG_FILE -----" >&2
  tail -n 40 "$LOG_FILE" >&2
  exit "$code"
fi
if (( guard_failed )); then
  exit 3
fi

# ---------------------------------------------------------------------------
# 5. Independent verification
# ---------------------------------------------------------------------------
if [[ -z "$VERIFY_CMD" ]]; then
  echo "worker: verification skipped (WORKER_VERIFY_CMD is empty)"
  exit 0
fi
if bash -c "$VERIFY_CMD" >"$VERIFY_LOG" 2>&1; then
  echo "worker: VERIFY OK ($VERIFY_CMD)"
  exit 0
fi
echo "worker: VERIFY FAILED ($VERIFY_CMD, log=$VERIFY_LOG)" >&2
echo "----- last 40 lines of $VERIFY_LOG -----" >&2
tail -n 40 "$VERIFY_LOG" >&2
exit 4
