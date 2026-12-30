#!/usr/bin/env bash
set -euo pipefail

FIRST_WITH_OLDEST=0.24.1

fail() {
  echo "::error::$1" >&2
  exit 1
}

if [[ "$GITHUB_REF" == refs/tags/v* ]]; then
  version=${GITHUB_REF_NAME#v} tag=$GITHUB_REF_NAME rolling=false
else
  latest=$(git tag --list 'v*' --sort=-version:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)
  latest=${latest:-v0.0.0}
  IFS=. read -r major minor patch <<<"${latest#v}"
  version=$major.$minor.$((patch + 1))-$GITHUB_RUN_NUMBER tag=edge rolling=true
fi
channel=stable
[[ "$version" == *-* ]] && channel=unstable

plain=${version%%-*}
IFS=. read -r major minor _ <<<"$plain"
[ "$major" = 0 ] || fail "decide which versions may update themselves to $version; before 1.0.0 it was one minor version back"
oldest=0.$((minor > 0 ? minor - 1 : 0)).0

step=
if [ "$plain" != "$FIRST_WITH_OLDEST" ]; then
  if [ "$(printf '%s\n%s\n' "$plain" "$FIRST_WITH_OLDEST" | sort -V | head -n 1)" = "$FIRST_WITH_OLDEST" ]; then
    git rev-parse -q --verify "refs/tags/v$FIRST_WITH_OLDEST" >/dev/null ||
      fail "v$FIRST_WITH_OLDEST was never released, so $version is the first that reads oldest; name it in FIRST_WITH_OLDEST"
    step=v$FIRST_WITH_OLDEST
  elif [ "$channel" = stable ]; then
    fail "$version reads oldest before $FIRST_WITH_OLDEST does; name it in FIRST_WITH_OLDEST"
  fi
fi

{
  echo "code=$((100000 + GITHUB_RUN_NUMBER))"
  echo "version=$version"
  echo "tag=$tag"
  echo "rolling=$rolling"
  echo "channel=$channel"
  echo "oldest=$oldest"
  echo "step=$step"
} >>"$GITHUB_OUTPUT"
