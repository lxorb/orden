# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# Linux x64, built on GitHub's ubuntu-24.04 runners.
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/linux.sh for what the Linux platforms
# share.

# Without --x64-build, make_distrib.py would name the archive linux32.
ARCH_FLAG=--x64-build
OUT_CONFIG=Release_GN_x64
ARCH_ENV=CEF_ENABLE_AMD64
CEF_INSTALL_SYSROOT=amd64

# shellcheck source-path=SCRIPTDIR source=../lib/linux.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/linux.sh"
