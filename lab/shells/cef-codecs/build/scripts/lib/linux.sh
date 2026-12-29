# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# What the Linux platforms (linux64.sh, linuxarm64.sh) share: they are built on
# GitHub's ubuntu-24.04 runners (x64). Sourced by them, once they have set
# ARCH_FLAG, OUT_CONFIG, ARCH_ENV, CEF_INSTALL_SYSROOT, and
# LINUX_GN_DEFINES when they add GN args to those below.

# gn_args.py ignores CEF_ENABLE_* on Linux (ARCH_ENV is set all the same,
# because load_platform requires it): it makes the configuration of a CPU when
# that CPU's Debian sysroot is there. gclient_hook.py installs the sysroots of
# CEF_INSTALL_SYSROOT; they live in the tree, so the next jobs have them.
export CEF_INSTALL_SYSROOT
export DEBIAN_FRONTEND=noninteractive

# cefsimple, not cefclient, as CEF builds for Linux (automate-git.py): with
# use_sysroot, CEF's BUILD.gn gives cefclient no GTK (cef_use_gtk), whose
# headers it includes. cefsimple builds libcef.so all the same, which
# make_distrib.py takes, with chrome-sandbox.
BUILD_TARGETS=(cefsimple chrome_sandbox)

# The disk with the most room, which platform_prepare chooses in every job and
# hands to the next steps through GITHUB_ENV.
WORK="${CEF_WORK:-$HOME/cef}"

# Those of the official Linux builds, as CEF's automated build setup gives them
# (docs/automated_build_setup.md), and those of the platform.
platform_gn_defines() { echo "use_sysroot=true is_cfi=false${LINUX_GN_DEFINES:+ $LINUX_GN_DEFINES}"; }

platform_prepare() {
  free_disk_linux
  use_roomiest_disk
  if ! command -v zstd > /dev/null; then
    sudo apt-get update -q
    sudo apt-get install -y -q zstd
  fi
}

# Chromium's build dependencies, from its own script: every job, since each
# runs on a new runner.
platform_after_checkout() {
  sudo "$SRC/build/install-build-deps.sh" --no-prompt --no-chromeos-fonts --no-arm --no-nacl
}

# The SDKs and toolsets of the image that Chromium does not need: tens of GB on
# /. At best; a failure here only costs space.
free_disk_linux() {
  local tool
  sudo rm -rf /usr/share/dotnet /usr/local/lib/android /usr/local/share/boost \
    /usr/local/share/chromium /usr/local/share/powershell /usr/share/swift \
    /opt/ghc /usr/local/.ghcup /opt/microsoft /opt/google /opt/az \
    /usr/local/julia* /usr/local/lib/node_modules || true
  # Keeps Python, which actions/setup-python installs there.
  for tool in "${RUNNER_TOOL_CACHE:-/opt/hostedtoolcache}"/*; do
    if [[ "$(basename "$tool")" != Python ]]; then sudo rm -rf "$tool"; fi
  done
  # The swap stays: the ThinLTO link of libcef.so needs it on a 16 GB runner.
  sudo docker image prune --all --force > /dev/null 2>&1 || true
}

# The tree goes to /mnt when it has more room than /, which keeps / for the
# archive of the tree (RUNNER_TEMP) that save writes and restore reads.
use_roomiest_disk() {
  local root mnt
  root="$(df -k --output=avail / | tail -n 1)"
  mnt=0
  if mountpoint -q /mnt; then mnt="$(df -k --output=avail /mnt | tail -n 1)"; fi
  if (( mnt > root )); then WORK=/mnt/cef; else WORK="$HOME/cef"; fi
  sudo mkdir -p "$WORK"
  sudo chown "$(id -u):$(id -g)" "$WORK"
  df -h / /mnt 2> /dev/null || true
  echo "Working in $WORK"
  if [[ -n "${GITHUB_ENV:-}" ]]; then echo "CEF_WORK=$WORK" >> "$GITHUB_ENV"; fi
}
