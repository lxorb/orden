#!/usr/bin/env bash
# build.sh <electron folder with the library without codecs> <FFmpeg revision of that Electron>
# Puts the shim before the library: libffmpeg.so is the shim, libffmpeg_real.so the library.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
folder=$(cd "$1" && pwd)
case "$(uname -m)" in aarch64) arch=arm64 ;; *) arch=x64 ;; esac
flags=(-shared -fPIC -O2 -Wall -Wno-deprecated-declarations -fvisibility=hidden -fno-builtin)

work=$(mktemp -d)
curl -fsSL "https://chromium.googlesource.com/chromium/third_party/ffmpeg/+archive/$2.tar.gz" | tar -xzm -C "$work"

mv "$folder/libffmpeg.so" "$folder/libffmpeg_real.so"
patchelf --set-soname libffmpeg_real.so "$folder/libffmpeg_real.so"
cc "${flags[@]}" -DSHIM -I "$work/chromium/config/Chromium/linux/$arch" -I "$work" \
  -o "$folder/libffmpeg.so" "$here/shim.c" "$here/memory.c" \
  -Wl,-soname,libffmpeg.so -Wl,-rpath,'$ORIGIN' -Wl,--no-as-needed "$folder/libffmpeg_real.so" -ldl

# One for each version of the system's FFmpeg; an empty library stands in for it here.
for version in 58 59 60 61 62 63; do
  cc -shared -o "$work/libavcodec.so" -Wl,-soname,"libavcodec.so.$version" -x c /dev/null
  cc "${flags[@]}" -o "$folder/libsystemcodec.so.$version" "$here/memory.c" \
    -Wl,--no-as-needed "$work/libavcodec.so"
done
ls -l "$folder"/libffmpeg*.so "$folder"/libsystemcodec*
