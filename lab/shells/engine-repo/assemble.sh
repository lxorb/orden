#!/usr/bin/env bash
# assemble.sh <new folder>: the first content of the engine's own repository, from the lab.
#
#   build/      the version and the scripts that build it
#   surface/    a page as an element of another one
#   decoders/   the system's H.264 and AAC decoders, in FFmpeg's form
#   check/      the player and the small shell that an engine has to pass
#   chain/      what to build, how to publish, and the look for new versions
set -euo pipefail
cd "$(dirname "$0")/.."
to=$1
mkdir "$to"
mkdir -p "$to"/{build,surface,decoders,check,chain,.github/workflows}

cp -r cef-codecs/build/{CEF_VERSION,CEF_COMMIT,LICENSE,system-decoders.py,scripts} "$to/build/"
cp engine-repo/{plan.sh,publish.sh,notice.py} "$to/chain/"
cp engine-repo/README.md "$to/"
cp cef-embed/engine/{patch.py,pinch.patch,surface_embed.h,surface_embed.cc,cef_surface_embed.h,.gitattributes} "$to/surface/"
cp electron-system-codecs/decoders/systemdec_{linux,win}.c "$to/decoders/"
cp -r cef-codecs/{play.py,growth.py,judge.py,damage.py,media.sh,play-media.sh,page} "$to/check/"
cp -r cef-embed/check/{cures.py,cures.sh,shell} "$to/check/"
cp engine-repo/{engine,system,notice}.yml "$to/.github/workflows/"
cp ../../.github/workflows/web-lab-e-build-platform.yml "$to/.github/workflows/build.yml"
find "$to" -name __pycache__ -type d -prune -exec rm -r {} +

# The names of the lab, each of which has to be there.
rename() {
  grep -q -- "$2" "$to/$1" || { echo "$1 has no $2" >&2; exit 1; }
  sed -i "s|$2|$3|g" "$to/$1"
}
rename build/scripts/cef-build.sh 'ROOT/../../cef-embed/engine' 'ROOT/../surface'
rename build/scripts/cef-build.sh web-lab-e-build-platform.yml build.yml
rename build/system-decoders.py 'parents\[2\] / "electron-system-codecs/decoders"' 'parents[1] / "decoders"'
rename .github/workflows/build.yml lab/shells/cef-codecs/build build
rename .github/workflows/build.yml 'name: web-lab-e CEF for one platform' 'name: Build'
rename .github/workflows/build.yml web-lab-e-engine.yml system.yml
if grep -rn 'lab/shells\|web-lab' "$to"; then echo "names of the lab are left" >&2; exit 1; fi
