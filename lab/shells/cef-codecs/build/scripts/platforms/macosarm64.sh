# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# macOS arm64, built on GitHub's xcode-27 runners (Apple silicon).
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/macos.sh for what the macOS platforms
# share.

ARCH_FLAG=--arm64-build
OUT_CONFIG=Release_GN_arm64
ARCH_ENV=CEF_ENABLE_ARM64

# shellcheck source-path=SCRIPTDIR source=../lib/macos.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/macos.sh"
