#!/usr/bin/env bash
# own-artifact.sh <name>: the run of the newest artifact of that name, or nothing.
#
# An engine is made only from runs of its own repository: an artifact counts when its run is of
# this repository and of the branch that this run is on. Needs GH_TOKEN, and what GitHub sets.
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${GITHUB_REF_NAME:?}"
export GITHUB_REF_NAME
# shellcheck disable=SC2016 # jq reads the variable itself
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=${1:?}&per_page=100" --jq '
  [.artifacts[] | select(
    (.expired | not) and .workflow_run.repository_id != null
    and .workflow_run.head_repository_id == .workflow_run.repository_id
    and .workflow_run.head_branch == env.GITHUB_REF_NAME
  )] | sort_by(.created_at) | last | .workflow_run.id // empty'
