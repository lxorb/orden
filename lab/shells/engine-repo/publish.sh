#!/usr/bin/env bash
# publish.sh <folder>: the files in it become the release of PLATFORM with the key KEY. Prints
# the line for packaging/engine.sha256 of Orden.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(cat build/CEF_VERSION)
tag="${version%%+*}-$KEY-$PLATFORM"
archive=$(find "$1" -name '*_minimal.tar.bz2')
[[ -f $archive ]] || { echo "not one archive: $archive" >&2; exit 1; }

gh attestation verify "$archive" --repo "$GITHUB_REPOSITORY" \
  --signer-workflow "$GITHUB_REPOSITORY/.github/workflows/build.yml" \
  --source-ref refs/heads/main --source-digest "$GITHUB_SHA"

# A draft is what an earlier try of this job left.
if [[ $(gh release view "$tag" --json isDraft --jq .isDraft 2> /dev/null) == true ]]; then
  gh release delete "$tag" --yes
fi
gh release create "$tag" --draft --target "$GITHUB_SHA" --title "$PLATFORM: $version" \
  --notes "Made from $GITHUB_SHA." "$1"/*
gh release edit "$tag" --draft=false

name=$(gh release view "$tag" --json assets --jq '.assets[].name | select(endswith("_minimal.tar.bz2"))')
line="$(sha256sum "$archive" | cut -d' ' -f1)  https://github.com/$GITHUB_REPOSITORY/releases/download/$tag/$name"
echo "$line" | tee -a "$GITHUB_STEP_SUMMARY"
