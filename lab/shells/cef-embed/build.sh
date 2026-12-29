#!/usr/bin/env bash
# build.sh <linux64|windows64|windowsarm64|macosarm64> <engine>: the shell in build/Release, on an unpacked CEF.
# PROBE=ON for an engine that probe/probe.py opened.
set -euo pipefail
target=$1
here=$(cd "$(dirname "$0")" && pwd)
cef=$(cd "$2" && pwd)

cd "$here/../.."
node ui/build.mjs cef-embed
if [ "${PROBE:=OFF}" = ON ]; then cat "$here/probe/probe.js" >>"$here/dist/ui/app.js"; fi

case "$target" in
  linux64) how=(-G Ninja -DCMAKE_BUILD_TYPE=Release) ;;
  windows64) how=(-A x64 -DUSE_SANDBOX=OFF) ;;
  windowsarm64) how=(-A ARM64 -DPROJECT_ARCH=arm64 -DUSE_SANDBOX=OFF) ;;
  macosarm64) how=(-DPROJECT_ARCH=arm64 -DCMAKE_BUILD_TYPE=Release) ;;
esac
if command -v cygpath >/dev/null; then cef=$(cygpath -m "$cef"); fi
cmake -S "$here" -B "$here/build" "${how[@]}" -DCEF_ROOT="$cef" -DPROBE="$PROBE"
cmake --build "$here/build" --config Release --target web-lab --parallel 4
