#!/usr/bin/env bash
# sandbox-mac.sh <built> <samples>: does AudioToolbox decode inside Chromium's own sandbox of a
# page, and what would it need? Chromium's profiles, with what the GPU process may do added.
set -uo pipefail
built=$(cd "$1" && pwd) samples=$(cd "$2" && pwd)
mkdir -p profiles
for name in common renderer; do
  curl -fsSL --retry 6 --retry-all-errors "https://chromium.googlesource.com/chromium/src/+/refs/tags/$CHROMIUM/sandbox/policy/mac/$name.sb?format=TEXT" |
    base64 -d > "profiles/$name.sb"
done
cat profiles/common.sb profiles/renderer.sb > profiles/page.sb
lookup='(allow mach-lookup (global-name "com.apple.audio.AudioComponentRegistrar"))'
read='(allow file-read* (subpath "/System/Library/Components/AudioCodecs.component"))'
(cat profiles/page.sb; echo "$lookup") > profiles/page-lookup.sb
(cat profiles/page.sb; echo "$read") > profiles/page-read.sb
(cat profiles/page.sb; echo "$lookup"; echo "$read") > profiles/page-both.sb
work=$(pwd)
version=$(sw_vers -productVersion)
for profile in page page-lookup page-read page-both; do
  for clip in stereo.m4a he.m4a; do
    echo "$profile $clip: $(sandbox-exec -f "profiles/$profile.sb" \
      -D BROWSER_PID=1 -D BUNDLE_ID=none -D BUNDLE_PATH="$work" -D EXECUTABLE_PATH="$built/probe" \
      -D USER_HOMEDIR_AS_LITERAL="$HOME" -D LOG_FILE_PATH=/dev/null -D OS_VERSION="$((${version%%.*} * 100))" \
      -D DISABLE_SANDBOX_DENIAL_LOGGING=FALSE -D ENABLE_LOGGING=TRUE -D DISABLE_METAL_SHADER_CACHE=FALSE \
      -D DARWIN_USER_CACHE_DIR=/tmp/none -D DARWIN_USER_DIR=/tmp/none -D DARWIN_USER_TEMP_DIR=/tmp/none \
      "$built/probe" "$samples/$clip" /dev/null 2>&1 | grep '^codec\|^end\|rror\|xec' | tr '\n' ' ') exit ${PIPESTATUS[0]}"
  done
done
log show --last 1m --predicate 'eventMessage CONTAINS "deny" AND eventMessage CONTAINS "probe"' --style compact 2> /dev/null |
  sed 's/.*deny/deny/' | sort | uniq -c | sort -rn | head -40
