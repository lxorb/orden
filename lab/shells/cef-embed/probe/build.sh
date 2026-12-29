#!/usr/bin/env bash
# build.sh <linux64|windows64|windowsarm64|macosarm64>: the shell on the official engine that probe.py opens.
set -euo pipefail
target=$1
here=$(cd "$(dirname "$0")/.." && pwd)
python=$(command -v python3 || command -v python)
cef="$here/cef-$target"
name="cef_binary_156.0.35+gee5e2fa+chromium-156.0.8078.149_$target"
if [ ! -d "$cef" ]; then
  curl -fsSL --retry 3 -o "$here/cef.tar.xz" "https://cef-builds.spotifycdn.com/${name//+/%2B}.tar.xz"
  (cd "$here" && cmake -E tar xf cef.tar.xz && mv "$name" "$cef" && rm cef.tar.xz)
fi
"$python" "$here/probe/probe.py" "$target" "$cef"

cd "$here/../.."
node ui/build.mjs cef-embed
cat "$here/probe/probe.js" >>"$here/dist/ui/app.js"

case "$target" in
  linux64) how=(-G Ninja -DCMAKE_BUILD_TYPE=Release) ;;
  windows64) how=(-A x64 -DUSE_SANDBOX=OFF) ;;
  macosarm64) how=(-DPROJECT_ARCH=arm64 -DCMAKE_BUILD_TYPE=Release) ;;
  windowsarm64) how=(-A ARM64 -DPROJECT_ARCH=arm64 -DUSE_SANDBOX=OFF) ;;
esac
if command -v cygpath >/dev/null; then cef=$(cygpath -m "$cef"); fi
cmake -S "$here" -B "$here/build" "${how[@]}" -DCEF_ROOT="$cef" -DPROBE=ON
cmake --build "$here/build" --config Release --target web-lab --parallel
