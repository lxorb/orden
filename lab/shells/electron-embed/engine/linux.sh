#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(realpath -m "${1:?usage: linux.sh <empty folder> [jobs]}")"
JOBS="${2:-$(nproc)}"
mkdir -p "$WORK/tree"
cd "$WORK"
[ -d depot_tools ] || git clone -q --depth 1 https://chromium.googlesource.com/chromium/tools/depot_tools.git
export PATH="$WORK/depot_tools:$PATH" DEPOT_TOOLS_METRICS=0
cd tree
if [ ! -f src/.lab-patched ]; then
  [ -f .gclient ] || gclient config --name src/electron --unmanaged https://github.com/electron/electron
  [ -d src/electron ] || git clone -q --depth 1 -b v45.8.2 https://github.com/electron/electron src/electron
  gclient sync --no-history --shallow -j 16
  git -C src/electron apply --whitespace=nowarn "$ROOT/patches/electron.patch"
  git -C src apply --whitespace=nowarn "$ROOT/patches/chromium.patch"
  touch src/.lab-patched
fi
cd src
export CHROMIUM_BUILDTOOLS_PATH="$PWD/buildtools"
mkdir -p out/Lab
cp "$ROOT/args.gn" out/Lab/args.gn
gn gen out/Lab
third_party/ninja/ninja -C out/Lab -j "$JOBS" electron electron:electron_dist_zip
ls -l out/Lab/dist.zip
