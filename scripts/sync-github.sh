#!/usr/bin/env bash
# Sync local changes to GitHub (origin).
# Usage:
#   bash scripts/sync-github.sh "Commit message"
#   bash scripts/sync-github.sh "Commit message" path/to/new-file [more files...]
#
# With file paths: stages those files (new or changed) and pushes them.
# Without file paths: stages changed files that git already tracks, then pushes.
# Untracked files are never added unless you name them.

set -euo pipefail

if [ $# -lt 1 ] || [ -z "${1// }" ]; then
  echo "Usage: bash scripts/sync-github.sh \"Commit message\" [file ...]" >&2
  exit 1
fi

message="$1"
shift

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Not inside a git repository." >&2
  exit 1
fi

if [ "$#" -gt 0 ]; then
  git add -- "$@"
else
  git add -u
fi

if git diff --cached --quiet; then
  echo "No staged changes to commit."
else
  full_message=$(printf '%s\n\n🤖 Generated with Freebuff\nCo-Authored-By: Freebuff <noreply@freebuff.com>' "$message")
  git commit -m "$full_message"
fi

branch="$(git branch --show-current)"
if [ -z "$branch" ]; then
  echo "Detached HEAD. Checkout a branch first." >&2
  exit 1
fi

git push -u origin "$branch"
echo "Synced branch '$branch' to origin."
