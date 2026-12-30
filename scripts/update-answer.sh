#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
out=packaging/updates/dist/updates

case "${1:-}" in
  gather)
    mkdir -p "$out"
    newest=$(gh release view --json tagName --jq .tagName)
    for channel in stable unstable; do
      [ "$channel" = stable ] && tag=$newest || tag=edge
      names=$(gh release view "$tag" --json assets --jq '.assets[].name')
      if grep -qxF update.json <<<"$names"; then
        gh release download "$tag" --pattern update.json --output "$out/$channel.json" --clobber
      elif gh release download "$tag" --pattern latest.json --output - | jq -e 'has("oldest") | not' >/dev/null; then
        echo "::notice::$tag is from before update.json, so $channel gets no answer"
      else
        echo "::error::$tag lacks its update.json, and without it nobody on $channel would get an answer"
        exit 1
      fi
    done
    ;;
  deploy)
    cd services/sync
    pnpm exec wrangler deploy --config ../../packaging/updates/wrangler.jsonc
    ;;
  check)
    for file in "$out"/*.json; do
      curl -fsS --max-time 10 "https://orden.so/updates/${file##*/}" | cmp - "$file" || {
        echo "orden.so took too long to answer ${file##*/} as GitHub has it"
        exit 1
      }
    done
    ;;
  *)
    echo 'usage: update-answer.sh gather|deploy|check' >&2
    exit 2
    ;;
esac
