#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

repo=repos/${GITHUB_REPOSITORY:-lxorb/orden}
runs=$repo/actions
until=${2:-$(gh api "$runs/runs/$GITHUB_RUN_ID" --jq .created_at)}
since=${1:-$until}
if [ -z "${1:-}" ]; then
  looks=$(gh api "$runs/workflows/failed-runs.yml/runs?event=schedule&created=<$until&per_page=50" --jq '.workflow_runs[] | [.id, .created_at] | @tsv')
  while IFS=$'\t' read -r look at; do
    [ -n "$look" ] || continue
    since=$at
    ended=$(gh api "$runs/runs/$look/jobs" --jq '.jobs[].steps[] | select(.name == "Look" and .conclusion == "success") | .name')
    [ -z "$ended" ] || break
  done <<<"$looks"
fi
started=$(date -u -d "$since - 3 days" +%Y-%m-%dT%H:%M:%SZ)
unsaid='its log gives no reason'
unnumbered() { sed 's/[0-9][0-9.,]*/N/g'; }

failures() {
  gh api "$runs/runs/$1/jobs?per_page=100" --paginate --jq '.jobs[]
    | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled")
    | [.id, .name, .conclusion, ([.steps[] | select(.conclusion == "failure" or .conclusion == "cancelled") | .name] | join(", "))] | @tsv' |
    while IFS=$'\t' read -r id job conclusion steps; do
      if [ "$conclusion" = cancelled ]; then
        reasons=$(gh api "$repo/check-runs/$id/annotations" --jq '.[].message | select(contains("exceeded the maximum execution time"))')
        [ -n "$reasons" ] || continue
      else
        reasons=$(curl -sfL -H "Authorization: Bearer $GH_TOKEN" "${GITHUB_API_URL:-https://api.github.com}/$runs/jobs/$id/logs" |
          tr -d '\r' | sed -n 's/^[^ ]* ##\[error\]//p' | grep -v 'with exit code [0-9]*\.\?$' | cut -c1-300 | sed -n 1,30p) || true
      fi
      echo "- $job ($conclusion)${steps:+: $steps}"
      sed "s|^|- $job: |" <<<"${reasons:-$unsaid}"
    done
}

ended=$(for end in failure cancelled timed_out startup_failure; do
  gh api "$runs/runs?status=$end&created=>$started&per_page=100" --paginate --jq ".workflow_runs[]
    | select(.updated_at > \"$since\" and .updated_at <= \"$until\")
    | select(.head_branch // \"\" | test(\"^(main|unstable|v[0-9].*)\$\"))
    | select((.event | startswith(\"pull_request\") | not) and .path != \".github/workflows/failed-runs.yml\")
    | select(.event != \"workflow_dispatch\" or .triggering_actor.login == \"github-actions[bot]\")
    | [.id, .name, .html_url, .run_attempt, .head_branch, .head_sha, .conclusion,
      \"workflows/\\(.workflow_id)/runs?branch=\\(.head_branch)&event=\\(.event)&status=completed&created=<\\(.created_at)&per_page=20\"] | @tsv"
done)
told=0
while IFS=$'\t' read -r run name url attempt branch sha conclusion before; do
  [ -n "$run" ] || continue
  now=$(failures "$run")
  if [ -z "$now" ] && [ "$conclusion" = cancelled ]; then continue; fi
  last_url=none known=''
  earlier=$(gh api "$runs/$before" --jq '.workflow_runs[] | [.id, .html_url, .conclusion] | @tsv')
  while IFS=$'\t' read -r last its_url its_conclusion; do
    [ -n "$last" ] || continue
    [ "$its_conclusion" = success ] || known=$(failures "$last")
    if [ "$its_conclusion" = success ] || [ -n "$known" ]; then last_url=$its_url && break; fi
  done <<<"$earlier"
  known=$(sed "/: $unsaid\$/d" <<<"$known" | unnumbered)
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
}"
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '### %s failed\n\n%s\n' "$name" "$body" >>"$GITHUB_STEP_SUMMARY"
  echo "::error title=$name failed::${body//$'\n'/%0A}"
  told=$((told + 1))
done <<<"$ended"
echo "$told failed runs ended after $since and by $until."
echo "told=$told" >>"${GITHUB_OUTPUT:-/dev/null}"
