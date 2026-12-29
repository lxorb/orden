# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# Windows arm64, cross-compiled on GitHub's windows-2025 runners (x64), as CEF
# builds its own (docs/automated_build_setup.md, "ARM64 Build Commands").
# Sourced by scripts/cef-build.sh: see load_platform there for what a platform
# sets and may redefine, and scripts/lib/windows.sh for what the Windows
# platforms share.

ARCH_FLAG=--arm64-build
OUT_CONFIG=Release_GN_arm64
# Makes gn_args.py configure arm64 on an x64 machine.
ARCH_ENV=CEF_ENABLE_ARM64
WINDOWS_CPU=arm64

# CEF builds cefsimple for Windows arm64, not cefclient (automate-git.py); it
# builds libcef.dll all the same, which make_distrib.py takes. make_distrib.py
# also packs bootstrap.exe and bootstrapc.exe.
BUILD_TARGETS=(cefsimple bootstrap bootstrapc)

# As the official Windows arm64 builds: without ThinLTO, and without PGO
# profiles (which also spares fetch their download), whatever the workflow's
# pgo input says.
CEF_PGO=false
platform_gn_defines() { echo "use_thin_lto=false"; }

# shellcheck source-path=SCRIPTDIR source=../lib/windows.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib/windows.sh"
