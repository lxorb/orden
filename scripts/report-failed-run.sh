#!/usr/bin/env bash
set -euo pipefail

runs=repos/${GITHUB_REPOSITORY:-lxorb/orden}/actions
run=${1:-$GITHUB_RUN_ID}
issue=${ISSUE:?which issue of lxorb/orden-issues collects these failures}

failures() {
  gh api "$runs/runs/$1/jobs?per_page=100" --paginate --jq '.jobs[]
    | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled")
    | [.id, .name, .conclusion, ([.steps[] | select(.conclusion == "failure") | .name] | join(", "))] | @tsv' |
    while IFS=$'\t' read -r id job conclusion steps; do
      echo "- $job ($conclusion)${steps:+: $steps}"
      reasons=$(curl -sfL -H "Authorization: Bearer $GH_TOKEN" "${GITHUB_API_URL:-https://api.github.com}/$runs/jobs/$id/logs" |
        tr -d '\r' | sed -n 's/^[^ ]* ##\[error\]//p' | grep -v 'with exit code [0-9]*\.\?$' | cut -c1-300 | sed -n 1,30p) || true
      sed "s|^|- $job: |" <<<"${reasons:-$unsaid}"
    done
}
unsaid='its log gives no reason'
unnumbered() { sed 's/[0-9][0-9.,]*/N/g'; }

IFS=$'\t' read -r name url attempt branch sha before < <(gh api "$runs/runs/$run" \
  --jq '[.name, .html_url, .run_attempt, .head_branch, .head_sha,
    "workflows/\(.workflow_id)/runs?branch=\(.head_branch)&event=\(.event)&created=<\(.created_at)&per_page=20"] | @tsv')
IFS=$'\t' read -r last last_url < <(gh api "$runs/$before" \
  --jq '[.workflow_runs[] | select(.conclusion == "failure" or .conclusion == "success")][0] | [.id // "none", .html_url // "none"] | @tsv')
known=$([ "$last" = none ] || failures "$last" | sed "/: $unsaid\$/d" | unnumbered)
now=$(failures "$run")
new='' old=''
while read -r line; do
  if grep -qxF -- "$(unnumbered <<<"$line")" <<<"$known"; then old+=$line$'\n'; else new+=$line$'\n'; fi
done <<<"${now:-- no job says it failed}"
body="$name run $url (attempt $attempt) on $branch at $sha failed.

New since the run before ($last_url):
${new:-- nothing
}
Failed in the run before too:
${old:-- nothing
}${DETAIL:+
$DETAIL}"

[ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '### This run failed\n\n%s\n' "$body" >>"$GITHUB_STEP_SUMMARY"
echo "::error title=$name failed::${body//$'\n'/%0A}"
GH_TOKEN="${ISSUES_TOKEN:?NIGHTLY_ISSUES_TOKEN is not set, so nobody is told on lxorb/orden-issues#$issue}" \
  gh api "repos/lxorb/orden-issues/issues/$issue/comments" -f body="$body" --jq .html_url
