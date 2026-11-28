#!/usr/bin/env bash
# DeepSeek worker launcher (OpenCode).
# Usage: ./scripts/worker.sh <task-file.md>
#
# - Sends the task file's contents as the prompt to the OpenCode worker model.
# - Full output is saved to $WORKER_LOG (default /tmp/worker_last.log).
# - Exit 0  -> prints `git status -s` and `git diff --stat` only.
# - Exit !0 -> prints the last 40 lines of the log and exits with the same code.
#
# Environment overrides (optional):
#   WORKER_MODEL    (default: opencode-go/deepseek-v4.1-flash)
#   WORKER_TIMEOUT  seconds (default: 240)
#   WORKER_LOG      (default: /tmp/worker_last.log)
set -uo pipefail

TASK_FILE="${1:-}"
MODEL="${WORKER_MODEL:-opencode-go/deepseek-v4.1-flash}"
TIMEOUT_SEC="${WORKER_TIMEOUT:-240}"
LOG_FILE="${WORKER_LOG:-/tmp/worker_last.log}"

if [[ -z "$TASK_FILE" ]]; then
  echo "usage: $0 <task-file.md>" >&2
  exit 2
fi
if [[ ! -s "$TASK_FILE" ]]; then
  echo "worker: task file not found or empty: $TASK_FILE" >&2
  exit 2
fi
if ! command -v opencode >/dev/null 2>&1; then
  echo "worker: opencode CLI not found in PATH" >&2
  exit 127
fi

# Always run from the repository root so relative paths in the task resolve.
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$REPO_ROOT" || exit 1

start_ts=$(date +%s)
timeout "$TIMEOUT_SEC" opencode run --model "$MODEL" "$(cat "$TASK_FILE")" >"$LOG_FILE" 2>&1
code=$?
elapsed=$(( $(date +%s) - start_ts ))

if [[ $code -eq 0 ]]; then
  echo "worker: OK (model=$MODEL, ${elapsed}s, log=$LOG_FILE)"
  git status -s
  git diff --stat
  exit 0
fi

if [[ $code -eq 124 ]]; then
  echo "worker: TIMEOUT after ${TIMEOUT_SEC}s (model=$MODEL, log=$LOG_FILE)" >&2
else
  echo "worker: FAILED exit=$code (model=$MODEL, ${elapsed}s, log=$LOG_FILE)" >&2
fi
echo "----- last 40 lines of $LOG_FILE -----" >&2
tail -n 40 "$LOG_FILE" >&2
exit "$code"
