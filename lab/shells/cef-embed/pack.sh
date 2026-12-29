#!/usr/bin/env bash
# pack.sh <zip>: what build.sh made, as one zip that runs where it is unpacked.
set -euo pipefail
zip=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/build/Release"
rm -f "$zip"
case "$(uname -s)" in
  Darwin) ditto -c -k --keepParent web-lab.app "$zip" ;;
  Linux)
    strip --strip-unneeded libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so libvulkan.so.1 web-lab
    zip -qry9 "$zip" . -x chrome-sandbox
    ;;
  *) 7z a -tzip -mx7 -bso0 "$zip" . '-x!*.lib' '-x!*.exp' '-x!*.pdb' ;;
esac
ls -l "$zip"
