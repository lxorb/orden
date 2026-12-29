# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# macOS x64, cross-compiled on GitHub's xcode-27 runners (Apple silicon): the
# hosted Intel runners are paid ones. Chromium's toolchains run natively on the
# arm64 host and build for x64.
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/macos.sh for what the macOS platforms
# share.

# Without --x64-build, make_distrib.py would not name the archive macosx64.
ARCH_FLAG=--x64-build
OUT_CONFIG=Release_GN_x64
# Makes gn_args.py configure x64 on an arm64 Mac.
ARCH_ENV=CEF_ENABLE_AMD64

# shellcheck source-path=SCRIPTDIR source=../lib/macos.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/macos.sh"
