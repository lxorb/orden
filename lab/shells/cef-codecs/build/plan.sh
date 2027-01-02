#!/usr/bin/env bash
# plan.sh [platform...]: what has to be built (all six without a name), for the workflow.
#
# The key of an engine is the hash of everything it is made from: the version, the patches and
# the scripts, as git has them. An archive has its key in its name, so the archive of this key
# is there or it is not, and only what is not there is built.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

made_from=(
  lab/shells/cef-codecs/build/CEF_VERSION
  lab/shells/cef-codecs/build/system-decoders.py
  lab/shells/cef-codecs/build/scripts
  lab/shells/electron-system-codecs/decoders
  lab/shells/cef-embed/engine/patch.py
  lab/shells/cef-embed/engine/pinch.patch
  lab/shells/cef-embed/engine/surface_embed.h
  lab/shells/cef-embed/engine/surface_embed.cc
  lab/shells/cef-embed/engine/cef_surface_embed.h
)
for one in "${made_from[@]}"; do
  [[ -n "$(git ls-tree HEAD "$one")" ]] || { echo "git has no $one" >&2; exit 1; }
done
key=$(git ls-tree -r HEAD "${made_from[@]}" | sha256sum | cut -c1-12)
echo "key=$key"

[[ $# -gt 0 ]] || set -- linux64 linuxarm64 windows64 windowsarm64 macosarm64 macosx64
others=() macs=()
for platform; do
  name="cef-$platform-$key"
  there=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=100" --jq '[.artifacts[] | select(.expired | not)] | length')
  if [[ $there != 0 ]]; then
    echo "$name is there" >&2
    continue
  fi
  case $platform in
    linux*) others+=("{\"platform\":\"$platform\",\"runner\":\"ubuntu-24.04\"}") ;;
    windows*) others+=("{\"platform\":\"$platform\",\"runner\":\"windows-2025\"}") ;;
    macos*) macs+=("{\"platform\":\"$platform\",\"runner\":\"xcode-27\"}") ;;
    *) echo "no platform $platform" >&2; exit 1 ;;
  esac
done
list() { local IFS=,; echo "[$*]"; }
echo "others=$(list ${others[@]+"${others[@]}"})"
echo "macs=$(list ${macs[@]+"${macs[@]}"})"
