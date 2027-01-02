#!/usr/bin/env bash
# cures.sh <system> <folder with the *_minimal.tar.bz2> <folder for the log and the pictures>:
# builds shell/ on that engine and runs cures.py with it. Not 0 if anything is missing.
set -euo pipefail
system=$1
here=$(cd "$(dirname "$0")" && pwd)
archive=$(ls "$(cd "$2" && pwd)"/*_minimal.tar.bz2)
mkdir -p "$3"
out=$(cd "$3" && pwd)
work=$(mktemp -d)

(cd "$work" && cmake -E tar xf "$archive")
engine=$(ls -d "$work"/cef_binary_*)
case "$system" in
  linux64 | linuxarm64) how=(-DCMAKE_BUILD_TYPE=Release) program=Release/check-shell ;;
  windows64) how=(-A x64 -DUSE_SANDBOX=OFF) program=Release/check-shell.exe ;;
  windowsarm64) how=(-A ARM64 -DPROJECT_ARCH=arm64 -DUSE_SANDBOX=OFF) program=Release/check-shell.exe ;;
  macosarm64) how=(-DPROJECT_ARCH=arm64 -DCMAKE_BUILD_TYPE=Release) program=Release/check-shell.app/Contents/MacOS/check-shell ;;
  macosx64) how=(-DPROJECT_ARCH=x86_64 -DCMAKE_BUILD_TYPE=Release) program=Release/check-shell.app/Contents/MacOS/check-shell ;;
  *) echo "no system $system" >&2; exit 1 ;;
esac
if command -v cygpath >/dev/null; then engine=$(cygpath -m "$engine"); fi
{
  cmake -S "$here/shell" -B "$work/build" "${how[@]}" -DCEF_ROOT="$engine"
  cmake --build "$work/build" --config Release --target check-shell --parallel 4
} >"$out/shell-build.log" 2>&1 || { tail -40 "$out/shell-build.log"; exit 1; }

python=${CHECK_PYTHON:-$(command -v python || command -v python3)}
PYTHONUTF8=1 "$python" "$here/cures.py" "$work/build/$program" "$out" 2>&1 | tee "$out/cures.log"
