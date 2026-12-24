#!/usr/bin/env bash
set -euo pipefail

if [ $# -eq 0 ]; then
  echo "usage: $0 <deploy command>" >&2
  exit 2
fi

passing='\[code: 10013\]| -> 5[0-9][0-9] |fetch failed|took too long|timed out|TimeoutError'
said=$(mktemp)
trap 'rm -f "$said"' EXIT

for wait in 20 60 ''; do
  status=0
  "$@" 2>&1 | tee "$said" || status=$?
  if [ "$status" -eq 0 ] || [ -z "$wait" ] || ! grep -qE "$passing" "$said"; then exit "$status"; fi
  echo "::warning::Cloudflare did not answer the deploy in time; trying again in $wait seconds"
  sleep "$wait"
done
