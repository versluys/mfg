#!/usr/bin/env bash
# Create or update one PR comment identified by a hidden marker. Owned by the Lead.
# Usage: scripts/ci/upsert-comment.sh <pr-number> <marker> <body-file>
set -euo pipefail
PR="$1"; MARK="<!-- $2 -->"; BODY="$(printf '%s\n%s' "$MARK" "$(cat "$3")")"
ID=$(gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" --paginate --jq ".[] | select(.body | startswith(\"$MARK\")) | .id" | head -1)
if [ -n "$ID" ]; then
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$ID" -f body="$BODY" >/dev/null
else
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$PR/comments" -f body="$BODY" >/dev/null
fi
