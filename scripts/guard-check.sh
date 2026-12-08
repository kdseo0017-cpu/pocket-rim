#!/usr/bin/env bash
# guard-check.sh — protected-file guard + verification for the native subagent pipeline.
#
# Baseline: HEAD. Every file changed against HEAD (staged or not, incl. deletions:
# `git diff --name-only HEAD`) plus every new untracked file
# (`git ls-files --others --exclude-standard`) is checked. If any of them matches a
# protected path (same list as scripts/worker.sh, plus .claude/**) the script fails
# with exit 3 and prints the violations — unless the file is whitelisted with --allow.
# After the guard passes it runs the test command (default `npm test`) and then
# `npm run typecheck`; either failing exits 4.
#
# usage:
#   scripts/guard-check.sh [--allow <pathspec>]... [--] [test command...]
#
#   --allow <pathspec>  whitelist a path/glob (e.g. --allow 'src/sim/combat/types.ts').
#                       Plain patterns are treated as git glob pathspecs; patterns that
#                       start with ':' are passed to git unchanged as an exclude.
#   test command        e.g. `npx vitest run src/sim/combat`. Default: npm test.
#
# exit codes: 0 ok · 2 usage / not a git repo · 3 protected-file violation · 4 verify failed
set -uo pipefail

PROTECTED=(
  ':(glob)**/types.ts'
  ':(glob)**/types/**'
  ':(glob)**/*.test.ts'
  ':(glob)**/*.test.tsx'
  ':(glob)**/testHelpers.ts'
  ':(glob)src/data/**'
  'package.json'
  'package-lock.json'
  ':(glob)tsconfig*.json'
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
  ':(glob).claude/**'
)

EXCLUDES=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --allow)
      [[ $# -ge 2 && -n "$2" ]] || { echo "guard-check: --allow needs a pathspec" >&2; exit 2; }
      if [[ "$2" == :* ]]; then
        EXCLUDES+=(":(exclude)${2#:}")
      else
        EXCLUDES+=(":(exclude,glob)$2")
      fi
      shift 2
      ;;
    --allow=*)
      v="${1#--allow=}"
      [[ -n "$v" ]] || { echo "guard-check: --allow needs a pathspec" >&2; exit 2; }
      EXCLUDES+=(":(exclude,glob)$v")
      shift
      ;;
    -h|--help)
      sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    --)
      shift
      break
      ;;
    *)
      break
      ;;
  esac
done

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "guard-check: not a git repository" >&2; exit 2; }
cd "$ROOT" || exit 2
git rev-parse --verify -q HEAD >/dev/null || { echo "guard-check: HEAD not found" >&2; exit 2; }

# --- 1. protected-file guard (baseline: HEAD) ---------------------------------
changed="$(git diff --name-only HEAD -- "${PROTECTED[@]}" "${EXCLUDES[@]}")" || { echo "guard-check: git diff failed" >&2; exit 2; }
untracked="$(git ls-files --others --exclude-standard -- "${PROTECTED[@]}" "${EXCLUDES[@]}")" || { echo "guard-check: git ls-files failed" >&2; exit 2; }

violations="$(printf '%s\n%s\n' "$changed" "$untracked" | sed '/^$/d' | sort -u)"
if [[ -n "$violations" ]]; then
  echo "guard-check: FAIL — protected files changed or added since HEAD:" >&2
  while IFS= read -r f; do
    if git cat-file -e "HEAD:$f" 2>/dev/null; then
      if [[ -e "$f" ]]; then state="modified"; else state="deleted"; fi
    else
      state="new"
    fi
    echo "  [$state] $f" >&2
  done <<<"$violations"
  echo "guard-check: revert these files or whitelist them explicitly with --allow <pathspec>." >&2
  exit 3
fi
echo "guard-check: protected-file guard OK (baseline HEAD $(git rev-parse --short HEAD))"

# --- 2. verification -----------------------------------------------------------
if [[ $# -gt 0 ]]; then
  TEST_CMD=("$@")
else
  TEST_CMD=(npm test)
fi

echo "guard-check: running ${TEST_CMD[*]}"
"${TEST_CMD[@]}" || { echo "guard-check: FAIL — test command failed: ${TEST_CMD[*]}" >&2; exit 4; }

echo "guard-check: running npm run typecheck"
npm run typecheck || { echo "guard-check: FAIL — npm run typecheck failed" >&2; exit 4; }

echo "guard-check: PASS"
