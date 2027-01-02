#!/usr/bin/env bash
# plan.sh [system...]: what has to be built (all six without a name), for engine.yml.
#
# The key of an engine is the hash of everything it is made from, as git has it. A system has a
# release of this key or it has not, and only what has none is built.
set -euo pipefail
cd "$(dirname "$0")/.."

key=$(git ls-tree -r HEAD build surface decoders | sha256sum | cut -c1-12)
echo "key=$key"
version=$(cut -d+ -f1 build/CEF_VERSION)
there=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | select(.draft | not) | .tag_name')

[[ $# -gt 0 ]] || set -- linux64 linuxarm64 windows64 windowsarm64 macosarm64 macosx64
others=() macs=()
for system; do
  if grep -qxF -- "$version-$key-$system" <<< "$there"; then
    echo "$system is there" >&2
    continue
  fi
  case $system in
    linux64 | linuxarm64) others+=("{\"platform\":\"$system\",\"runner\":\"ubuntu-24.04\"}") ;;
    windows64 | windowsarm64) others+=("{\"platform\":\"$system\",\"runner\":\"windows-2025\"}") ;;
    macosarm64 | macosx64) macs+=("{\"platform\":\"$system\",\"runner\":\"xcode-27\"}") ;;
    *) echo "no system $system" >&2; exit 1 ;;
  esac
done
list() { local IFS=,; echo "[$*]"; }
echo "others=$(list ${others[@]+"${others[@]}"})"
echo "macs=$(list ${macs[@]+"${macs[@]}"})"
