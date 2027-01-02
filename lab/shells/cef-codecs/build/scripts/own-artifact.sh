#!/usr/bin/env bash
# own-artifact.sh <name>: the run of the newest artifact of that name, or nothing.
#
# An engine is made only from runs of its own repository: an artifact counts when its run is of
# this repository and ran a commit that the one being built contains. Needs GH_TOKEN, and what
# GitHub sets. A commit that GitHub cannot compare does not count.
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=${1:?}&per_page=100" --jq '
  [.artifacts[] | select(
    (.expired | not) and .workflow_run.repository_id != null
    and .workflow_run.head_repository_id == .workflow_run.repository_id
  )] | sort_by(.created_at) | reverse | .[].workflow_run | "\(.id) \(.head_sha)"')
while read -r run commit; do
  [[ -n $run ]] || continue
  status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$commit" --jq .status) || status=unknown
  if [[ $status == behind || $status == identical ]]; then
    echo "$run"
    exit
  fi
  echo "$1 of run $run does not count: its commit is $status." >&2
done <<< "$runs"
