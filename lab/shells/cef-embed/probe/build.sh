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
PROBE=ON bash "$here/build.sh" "$target" "$cef"
