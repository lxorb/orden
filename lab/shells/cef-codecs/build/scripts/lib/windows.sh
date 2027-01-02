# shellcheck shell=bash disable=SC2034 # the variables are read by scripts/cef-build.sh
# What the Windows platforms (windows64.sh, windowsarm64.sh) share: they are
# built on GitHub's windows-2025 runners (x64), in Git Bash (the workflow's
# shell). Sourced by them, once they have set ARCH_FLAG, OUT_CONFIG, ARCH_ENV,
# BUILD_TARGETS and WINDOWS_CPU (x64 or arm64, the CPU built for).
#
# Adapted from the Windows parts of scripts/cef-build.sh of
# https://github.com/qinuoyun/bottreas-cef (MIT).

# A short path (Chromium's paths are long) on the drive with the most room,
# which platform_prepare chooses in every job and hands to the next steps
# through GITHUB_ENV. In its MSYS form: Git Bash turns it into C:/cef for the
# native programs.
WORK="${CEF_WORK:-/c/cef}"

# actions/setup-python makes python.exe, not python3.exe.
PY=python

# The Visual Studio of the image, not Google's internal toolchain package:
# ensure_visual_studio tells Chromium which one.
export DEPOT_TOOLS_WIN_TOOLCHAIN=0

platform_prepare() {
  free_disk_windows
  use_roomiest_drive
  git config --global core.longpaths true
  git config --global core.autocrlf false # CEF's patches and Chromium's files have to end their lines alike.
  if ! command -v zstd > /dev/null; then choco install zstandard -y --no-progress; fi
  ensure_visual_studio
}

platform_start_depot_tools() {
  (cd "$1" && cmd.exe //d //c 'call cipd_bin_setup.bat && call bootstrap\win_tools.bat')
}

# Every job, since each runs on a new runner: the Windows SDK that the tree's
# Chromium asks for.
platform_after_checkout() {
  ensure_windows_sdk
}

# Git Bash's kill does not reach the native ninja.exe and its compilers, which
# would keep writing to the tree while save packs it.
platform_stop_build() {
  local image
  taskkill //F //T //IM ninja.exe > /dev/null 2>&1 || true
  for image in clang-cl.exe lld-link.exe; do
    taskkill //F //IM "$image" > /dev/null 2>&1 || true
  done
}

platform_cpus() { echo "${NUMBER_OF_PROCESSORS:-4}"; }

# The headers of Visual Studio and of the Windows SDK are the system's, which
# ninja does not watch: objects built with other versions are not used.
platform_toolchain_key() {
  local vs msvc
  vs="$("/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" -latest -products '*' -property installationPath | tr -d '\r')"
  for msvc in "$(cygpath -u "$vs")"/VC/Tools/MSVC/*; do echo "msvc $(basename "$msvc")"; done
  grep -E '^SDK_VERSION *=' "$SRC/build/vs_toolchain.py" || true
}

# Git Bash's tar makes a symlink by copying its target (MSYS emulates links),
# so a link whose target comes later in the archive fails and tar exits 2
# after unpacking everything else. Makes those links again now that the whole
# tree is there. Fails when tar reported anything else.
platform_restore_failed() {
  local line link target pattern="^tar: (.+): Cannot create symlink to '(.+)': No such file or directory$"
  if grep -Ev "Cannot create symlink to|Exiting with failure status" "$1" | grep -q .; then return 1; fi
  while IFS= read -r line; do
    [[ $line =~ $pattern ]] || continue
    link="$2/${BASH_REMATCH[1]}"
    target=${BASH_REMATCH[2]}
    rm -rf "$link"
    (
      cd "$(dirname "$link")" || { echo "Skipped ${BASH_REMATCH[1]}: no directory for it."; exit 0; }
      if MSYS=winsymlinks:nativestrict ln -s "$target" "$(basename "$link")" 2> /dev/null; then exit 0; fi
      if [[ -e $target ]]; then cp -r "$target" "$(basename "$link")"; exit 0; fi
      echo "Skipped ${BASH_REMATCH[1]}: its target $target is not in the tree either."
    )
  done < "$1"
}

# Toolsets of the image that Chromium does not need: tens of GB on C:. At
# best; a failure here only costs space.
free_disk_windows() {
  local tool
  df -h /c /d 2> /dev/null || true
  rm -rf /c/Android "/c/Program Files (x86)/Android" /c/ghcup /c/Strawberry /c/rtools* \
    "/c/Program Files/dotnet" "/c/Program Files/MongoDB" "/c/Program Files/PostgreSQL" \
    /c/msys64 /c/Miniconda /c/tools/php* 2> /dev/null || true
  # Keeps Python, which actions/setup-python installs there.
  for tool in "${RUNNER_TOOL_CACHE:-/c/hostedtoolcache/windows}"/*; do
    if [[ "$(basename "$tool")" != Python ]]; then rm -rf "$tool" 2> /dev/null || true; fi
  done
}

# The tree, the temporary files and vpython's environments go on the drive with
# the most room: C: alone ran out in bottreas-cef while Chromium's hooks
# unpacked their Python packages into the temporary directory.
use_roomiest_drive() {
  local drive=c letter
  if [[ -d /d ]] && (( $(df -k /d | awk 'NR == 2 { print $4 }') > $(df -k /c | awk 'NR == 2 { print $4 }') )); then
    drive=d
  fi
  letter="$(echo "$drive" | tr '[:lower:]' '[:upper:]')"
  WORK="/$drive/cef"
  mkdir -p "/$drive/tmp" "/$drive/vpython"
  df -h /c /d 2> /dev/null || true
  echo "Working in $WORK"
  if [[ -n "${GITHUB_ENV:-}" ]]; then
    {
      echo "CEF_WORK=$WORK"
      # Backslashes: cmd and the batch files of depot_tools read them.
      printf 'TEMP=%s:\\tmp\n' "$letter"
      printf 'TMP=%s:\\tmp\n' "$letter"
      printf 'VPYTHON_VIRTUALENV_ROOT=%s:\\vpython\n' "$letter"
    } >> "$GITHUB_ENV"
  fi
}

# The compiler is Chromium's clang-cl, but the libraries (the C runtime, ATL) of
# WINDOWS_CPU come from Visual Studio: installs them when the image's lacks
# them (the arm64 ones are optional components).
#
# Chromium is then told to use that Visual Studio, whatever the image has:
# CEF's runhooks.patch makes build/vs_toolchain.py take GYP_MSVS_VERSION as
# it is, and fail when that version is not installed (2022, as CEF's build
# setup has it, on the image that only has 2026).
ensure_visual_studio() {
  local installer="/c/Program Files (x86)/Microsoft Visual Studio/Installer" vs cpu="$WINDOWS_CPU" component major year
  vs="$("$installer/vswhere.exe" -latest -products '*' -property installationPath | tr -d '\r')"
  [[ -n "$vs" ]] || fail "vswhere found no Visual Studio."
  major="$("$installer/vswhere.exe" -latest -products '*' -property installationVersion | tr -d '\r' | cut -d. -f1)"
  case "$major" in
    17) year=2022 ;;
    18) year=2026 ;;
    *) fail "Visual Studio $major at $vs: Chromium knows 2022 (17) and 2026 (18) (MSVS_VERSIONS in build/vs_toolchain.py)." ;;
  esac
  echo "Visual Studio $year ($("$installer/vswhere.exe" -latest -products '*' -property displayName | tr -d '\r')) at $vs"
  if [[ -n "${GITHUB_ENV:-}" ]]; then
    printf 'GYP_MSVS_VERSION=%s\nvs%s_install=%s\n' "$year" "$year" "$vs" >> "$GITHUB_ENV"
  fi
  if has_vs_libraries "$vs" "$cpu"; then
    echo "Visual Studio's $cpu libraries: present"
    return
  fi
  [[ "$cpu" == arm64 ]] || fail "Visual Studio at $vs has no $cpu libraries (VC/Tools/MSVC/*/lib/$cpu, atlmfc/lib/$cpu)."
  echo "Installing Visual Studio's arm64 libraries"
  for component in Microsoft.VisualStudio.Component.VC.Tools.ARM64 Microsoft.VisualStudio.Component.VC.ATL.ARM64; do
    "$installer/setup.exe" modify --installPath "$vs" --add "$component" --quiet --norestart --nocache ||
      fail "The Visual Studio Installer failed to add $component."
  done
  has_vs_libraries "$vs" "$cpu" || fail "Visual Studio's arm64 libraries did not install."
}

# Whether the Visual Studio at $1 has the C runtime and ATL libraries of CPU $2.
has_vs_libraries() {
  local msvc
  for msvc in "$(cygpath -u "$1")"/VC/Tools/MSVC/*; do
    if [[ -d "$msvc/lib/$2" && -d "$msvc/atlmfc/lib/$2" ]]; then return 0; fi
  done
  return 1
}

# Chromium asks for one Windows SDK version (SDK_VERSION in
# build/vs_toolchain.py: 10.0.26100.0 for Chromium 150), with its "Debugging
# Tools for Windows", whose dbghelp.dll of WINDOWS_CPU it copies next to the
# binaries. Installs it when the image lacks either.
# Installers by version, from https://learn.microsoft.com/windows/apps/windows-sdk/downloads
ensure_windows_sdk() {
  local kits="/c/Program Files (x86)/Windows Kits/10" version url
  version="$(sed -n "s/^SDK_VERSION = '\(.*\)'/\1/p" "$SRC/build/vs_toolchain.py" | tr -d '\r')"
  [[ -n "$version" ]] || fail "No SDK_VERSION in build/vs_toolchain.py."
  if [[ -d "$kits/Lib/$version/um/$WINDOWS_CPU" && -f "$kits/Debuggers/$WINDOWS_CPU/dbghelp.dll" ]]; then
    echo "Windows SDK $version and its Debugging Tools: present"
    return
  fi
  case "$version" in
    10.0.28000.0) url="https://go.microsoft.com/fwlink/?linkid=2382519" ;;
    10.0.26100.0) url="https://go.microsoft.com/fwlink/?linkid=2382321" ;;
    *) fail "Chromium wants Windows SDK $version; add its installer to ensure_windows_sdk in scripts/lib/windows.sh." ;;
  esac
  echo "Installing Windows SDK $version from $url"
  curl -fsSL -o "$RUNNER_TEMP/winsdksetup.exe" "$url"
  # Every feature: the C++ headers and libraries, the tools and the debuggers.
  "$RUNNER_TEMP/winsdksetup.exe" //features + //quiet //norestart //ceip off
  [[ -d "$kits/Lib/$version/um/$WINDOWS_CPU" ]] || fail "Windows SDK $version did not install its $WINDOWS_CPU libraries."
  [[ -f "$kits/Debuggers/$WINDOWS_CPU/dbghelp.dll" ]] || fail "The Debugging Tools for Windows did not install for $WINDOWS_CPU."
}
