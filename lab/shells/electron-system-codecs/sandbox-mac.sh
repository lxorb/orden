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
    said=$(PROFILE="profiles/$profile.sb" "$built/probe" "$samples/$clip" /dev/null \
      BROWSER_PID 1 BUNDLE_ID none BUNDLE_PATH "$work" EXECUTABLE_PATH "$built/probe" \
      USER_HOMEDIR_AS_LITERAL "$HOME" LOG_FILE_PATH /dev/null OS_VERSION "$((${version%%.*} * 100))" \
      DISABLE_SANDBOX_DENIAL_LOGGING FALSE ENABLE_LOGGING TRUE DISABLE_METAL_SHADER_CACHE FALSE \
      DARWIN_USER_CACHE_DIR /tmp/none DARWIN_USER_DIR /tmp/none DARWIN_USER_TEMP_DIR /tmp/none 2>&1)
    echo "$profile $clip: exit $? $(echo "$said" | grep -v '^sound' | tail -4 | tr '\n' ' ')"
  done
done
log show --last 1m --predicate 'eventMessage CONTAINS "deny" AND eventMessage CONTAINS "probe"' --style compact 2> /dev/null |
  sed 's/.*deny/deny/' | sort | uniq -c | sort -rn | head -40
