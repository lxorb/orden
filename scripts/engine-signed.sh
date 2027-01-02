#!/usr/bin/env bash
set -euo pipefail

from=lxorb/orden-engine
pins="$(dirname "$0")/../packaging/engine.sha256"
work=$(mktemp -d)
while read -r sum url; do
  [[ "$url" == "https://github.com/$from/releases/download/"* ]] || { echo "$url is not a release of $from" >&2; exit 1; }
  curl -fsSL --retry 5 --retry-all-errors -o "$work/engine" "$url"
  echo "$sum  $work/engine" | sha256sum -c --quiet -
  gh attestation verify "$work/engine" --repo "$from" --source-ref refs/heads/main --deny-self-hosted-runners \
    --signer-workflow "$from/.github/workflows/build.yml"
done <"$pins"
