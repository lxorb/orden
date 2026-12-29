# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# Linux arm64, cross-compiled on GitHub's ubuntu-24.04 runners (x64), as CEF
# builds its own (docs/automated_build_setup.md, "ARM64 Build Commands"):
# Chromium's toolchains are made for x64 Linux machines only.
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/linux.sh for what the Linux platforms
# share.

ARCH_FLAG=--arm64-build
OUT_CONFIG=Release_GN_arm64
ARCH_ENV=CEF_ENABLE_ARM64
# The arm64 sysroot for CEF, and the x64 one for the tools that the build runs
# (Chromium's hooks install it on an x64 machine anyway).
CEF_INSTALL_SYSROOT=amd64,arm64

# As the official Linux arm64 builds: without ThinLTO, and without PGO profiles
# (which also spares fetch their download), whatever the workflow's pgo input
# says.
CEF_PGO=false
LINUX_GN_DEFINES="use_thin_lto=false"

# shellcheck source-path=SCRIPTDIR source=../lib/linux.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/linux.sh"
