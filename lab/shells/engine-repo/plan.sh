#!/usr/bin/env bash
# plan.sh [system...]: what has to be built (all six without a name), for engine.yml.
#
# The key of a system's engine is the hash of everything it is made from, as git has it; the
# scripts of other systems are not in it. A system has a release of its key or it has not, and
# only what has none is built. With BEFORE, the commit before a push, it is also only what the
# push has changed, so that it leaves the chains of the other systems alone.
set -euo pipefail
cd "$(dirname "$0")/.."

key_of() { # <commit> <system> <its file in build/scripts/lib>
  local common own
  common=$(git ls-tree -r "$1" build surface decoders | grep -v 'build/scripts/\(platforms\|lib\)/')
  own=$(git ls-tree "$1" "build/scripts/platforms/$2.sh" "build/scripts/lib/$3.sh")
  [[ $(wc -l <<< "$own") == 2 ]] || { echo "$1 does not have both scripts of $2" >&2; return 1; }
  sha256sum <<< "$common"$'\n'"$own" | cut -c1-12
}

version=$(cut -d+ -f1 build/CEF_VERSION)
there=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | select(.draft | not) | .tag_name')

[[ $# -gt 0 ]] || set -- linux64 linuxarm64 windows64 windowsarm64 macosarm64 macosx64
others=() macs=()
for system; do
  case $system in
    linux64 | linuxarm64) family=linux runner=ubuntu-24.04 ;;
    windows64 | windowsarm64) family=windows runner=windows-2025 ;;
    macosarm64 | macosx64) family=macos runner=xcode-27 ;;
    *) echo "no system $system" >&2; exit 1 ;;
  esac
  key=$(key_of HEAD "$system" "$family")
  if grep -qxF -- "$version-$key-$system" <<< "$there"; then
    echo "$system: $key is there" >&2
    continue
  fi
  if [[ -n ${BEFORE:-} ]]; then
    before=$(key_of "$BEFORE" "$system" "$family")
    if [[ $before == "$key" ]]; then
      echo "$system: $key is not of this push" >&2
      continue
    fi
  fi
  one="{\"platform\":\"$system\",\"runner\":\"$runner\",\"key\":\"$key\"}"
  if [[ $system == macos* ]]; then macs+=("$one"); else others+=("$one"); fi
done
list() { local IFS=,; echo "[$*]"; }
echo "others=$(list ${others[@]+"${others[@]}"})"
echo "macs=$(list ${macs[@]+"${macs[@]}"})"
