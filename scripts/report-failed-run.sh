#!/usr/bin/env bash
set -euo pipefail

repo=${GITHUB_REPOSITORY:-lxorb/orden}
run=${1:-$GITHUB_RUN_ID}
issue=${ISSUE:?which issue of lxorb/orden-issues collects these failures}

IFS=$'\t' read -r name url attempt branch sha < <(gh api "repos/$repo/actions/runs/$run" \
  --jq '[.name, .html_url, .run_attempt, .head_branch, .head_sha] | @tsv')
failed=$(gh api "repos/$repo/actions/runs/$run/attempts/$attempt/jobs?per_page=100" --paginate --jq '.jobs[]
  | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled")
  | "- \(.name) (\(.conclusion))" + ([.steps[] | select(.conclusion == "failure") | .name] | if length > 0 then ": " + join(", ") else "" end)
  + ([.steps[] | select((.name | startswith("What was measured is within")) and .conclusion != "success" and .conclusion != "failure")] | if length > 0 then "; its budgets were not judged" else "" end)')
body=$(printf '%s run %s (attempt %s) on %s at %s failed.\n\n%s\n' "$name" "$url" "$attempt" "$branch" "$sha" "${failed:-- no job says it failed}")
[ -z "${DETAIL:-}" ] || body=$(printf '%s\n\n%s\n' "$body" "$DETAIL")

[ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '### This run failed\n\n%s\n' "$body" >>"$GITHUB_STEP_SUMMARY"
echo "::error title=$name failed::$(printf '%s' "$body" | tr '\n' ' ')"
if [ -z "${ISSUES_TOKEN:-}" ]; then
  echo "::warning::no NIGHTLY_ISSUES_TOKEN, so the failure is said here only, not on lxorb/orden-issues#$issue"
  exit 0
fi
GH_TOKEN="$ISSUES_TOKEN" gh api "repos/lxorb/orden-issues/issues/$issue/comments" -f body="$body" --jq .html_url
