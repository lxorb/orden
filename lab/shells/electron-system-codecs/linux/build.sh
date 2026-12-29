#!/usr/bin/env bash
# build.sh <electron folder with the library without codecs> <FFmpeg revision of that Electron>
# Puts the shim before the library: libffmpeg.so is the shim, libffmpeg_real.so the library.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
folder=$(cd "$1" && pwd)
case "$(uname -m)" in aarch64) arch=arm64 ;; *) arch=x64 ;; esac

work=$(mktemp -d)
curl -fsSL "https://chromium.googlesource.com/chromium/third_party/ffmpeg/+archive/$2.tar.gz" | tar -xz -C "$work"

mv "$folder/libffmpeg.so" "$folder/libffmpeg_real.so"
patchelf --set-soname libffmpeg_real.so "$folder/libffmpeg_real.so"
cc -shared -fPIC -O2 -Wall -Wno-deprecated-declarations -fvisibility=hidden \
  -I "$work/chromium/config/Chromium/linux/$arch" -I "$work" \
  -o "$folder/libffmpeg.so" "$here/shim.c" \
  -Wl,-soname,libffmpeg.so -Wl,-rpath,'$ORIGIN' -Wl,--no-as-needed \
  "$folder/libffmpeg_real.so" -ldl
ls -l "$folder"/libffmpeg*.so
