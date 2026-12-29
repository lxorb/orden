# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# Windows x64, built on GitHub's windows-2025 runners.
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/windows.sh for what the Windows
# platforms share.

# Without --x64-build, automate-git.py and make_distrib.py build and name a
# 32-bit (windows32) distribution.
ARCH_FLAG=--x64-build
OUT_CONFIG=Release_GN_x64
ARCH_ENV=CEF_ENABLE_AMD64
WINDOWS_CPU=x64

# make_distrib.py packs bootstrap.exe and bootstrapc.exe, which cefclient does
# not build (automate-git.py adds them the same way).
BUILD_TARGETS=(cefclient bootstrap bootstrapc)

# shellcheck source-path=SCRIPTDIR source=../lib/windows.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/windows.sh"
