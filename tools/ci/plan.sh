#!/usr/bin/env bash
# Prints what CI must test: tests=true|false and ios=true|false (.github/workflows/ci.yml, job `plan`).
#
# tests=false only for a merge into main where nothing is new: the merge has exactly the files of the
# branch it merged, and that branch's last commit passed this workflow as a pull request. Every other
# case, an error included, runs the tests.
set -uo pipefail
tests=true
ios=true

if git cat-file -e "${BASE:-none}^{commit}" 2>/dev/null; then
  if changed=$(git diff --name-only "$BASE" HEAD) && ! grep -qE '^(apps/ios/|docs/fragrance-catalog\.json$|\.github/workflows/)' <<<"$changed"; then ios=false; fi
fi

if [ "${GITHUB_EVENT_NAME:-}" = push ] && branch=$(git rev-parse -q --verify 'HEAD^2') &&
  [ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse "$branch^{tree}")" ] &&
  git merge-base --is-ancestor 'HEAD^1' "$branch"; then
  last=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$branch&event=pull_request&per_page=1" \
    --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"' 2>/dev/null) || last=''
  if [ "$last" = 'completed success' ]; then
    echo "Same files as $branch, which passed as a pull request." >&2
    tests=false
    ios=false
  fi
fi
echo "tests=$tests"
echo "ios=$ios"
