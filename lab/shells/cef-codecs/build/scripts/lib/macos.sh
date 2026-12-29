# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# What the macOS platforms (macosarm64.sh, macosx64.sh) share: they are built on
# GitHub's xcode-27 runners (Apple silicon). Sourced by them, once they have set
# ARCH_FLAG, OUT_CONFIG and ARCH_ENV. macosx64 is cross-compiled, which
# Chromium supports on an arm64 Mac (target_cpu="x64").

WORK="$HOME/cef"

# The Xcode of the SDK that CEF's branch is built with: 8127 (Chromium 158)
# with the 27.0 base SDK (https://chromiumembedded.github.io/cef/branches_and_building).
# To change with the branch, to a version that the runner's image has: the
# macos-26 image stops at Xcode 26.6, hence the xcode-27 runners.
XCODE_VERSION="${XCODE_VERSION:-27.0}"
# Where that Xcode is kept, whatever its version: the compile commands contain
# the SDK's path, and another path in a later job would make ninja build
# everything again.
XCODE_APP=/Applications/Xcode-cef.app

# The SDK's headers are the system's, which ninja does not watch: objects built
# with another Xcode are not used.
platform_toolchain_key() {
  xcodebuild -version | tr '\n' ' '
  echo "sdk $(xcrun --sdk macosx --show-sdk-version)"
}

platform_prepare() {
  # Spotlight would index the tens of GB that the build writes.
  sudo mdutil -a -i off > /dev/null 2>&1 || true
  select_xcode
  free_disk_mac
  # GNU tar and zstd pack the tree for the next job; the image has them.
  if ! command -v gtar > /dev/null || ! command -v zstd > /dev/null; then
    brew install gnu-tar zstd
  fi
}

# Keeps one Xcode, XCODE_VERSION's, at XCODE_APP, and deletes the others (tens
# of GB). The image's default one when it has not XCODE_VERSION.
select_xcode() {
  local want="/Applications/Xcode_${XCODE_VERSION}.app" keep app
  if [[ ! -d "$want" ]]; then
    want="$(dirname "$(dirname "$(xcode-select -p)")")"
    echo "::warning::Xcode $XCODE_VERSION is not on this image, using $want."
  fi
  keep="$(cd "$want" && pwd -P)"
  for app in /Applications/Xcode*.app; do
    if [[ -L "$app" ]]; then
      sudo rm -f "$app"
    elif [[ "$app" != "$keep" ]]; then
      echo "Deleting $app"
      sudo rm -rf "$app"
    fi
  done
  sudo mv "$keep" "$XCODE_APP"
  sudo xcode-select --switch "$XCODE_APP"
  xcodebuild -version
  xcrun --sdk macosx --show-sdk-path
}

# Simulators, the Android and .NET SDKs and the tool caches: tens of GB that
# Chromium does not need. At best; a failure here only costs space.
free_disk_mac() {
  local tool
  xcrun simctl delete all > /dev/null 2>&1 || true
  sudo xcrun simctl runtime delete all > /dev/null 2>&1 || true
  sudo rm -rf "${ANDROID_HOME:-$HOME/Library/Android/sdk}" "$HOME/.dotnet"
  # Keeps Python, which actions/setup-python installs there.
  for tool in "${RUNNER_TOOL_CACHE:-$HOME/hostedtoolcache}"/*; do
    if [[ "$(basename "$tool")" != Python ]]; then sudo rm -rf "$tool"; fi
  done
}
