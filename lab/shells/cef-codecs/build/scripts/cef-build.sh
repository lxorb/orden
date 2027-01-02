#!/usr/bin/env bash
# Builds a CEF "minimal" binary distribution from source with the proprietary
# codecs (H.264, AAC, HEVC) that the official builds at
# cef-builds.spotifycdn.com leave out on purpose
# (https://github.com/chromiumembedded/cef/issues/3559).
#
# Used by .github/workflows/web-lab-e-build-platform.yml, where one build is a chain of
# jobs of at most six hours each. Each command is one stage of such a job:
#
#   print-config            print what is built: version, branch, commit, GN args
#   prepare                 install what is missing, free disk space (every job)
#   find-objects            find the run whose objects the build can start from (first job)
#   fetch                   check out CEF and Chromium, patch, configure, and take
#                           up the objects of OBJECTS_DIR if any (first job)
#   restore                 unpack the tree that the previous job packed (next jobs)
#   build-patched           compile the files that the patches changed
#   build                   run ninja until the job's time is nearly up
#   check-codecs            check that FFmpeg's H.264 and AAC decoders were compiled
#   distrib                 make cef_binary_<version>_<platform>_minimal.tar.bz2
#   save                    pack the tree for the next job
#   save-objects            pack the objects for the next build (last job)
#   drop-objects            delete the objects that other runs saved for this platform
#   drop-artifacts <prefix> delete the artifacts of a run whose name starts with <prefix>
#
# A build starts from the objects of the last one of the same platform and CEF
# branch, when there is one: its output directory, and the list of its sources
# (scripts/source-times.py), with which the unchanged sources of the new
# checkout get back their old times, so that ninja rebuilds only what changed.
#
# What is specific to a platform is in scripts/platforms/<platform>.sh, which
# this script sources (see load_platform).
#
# Settings come from the environment:
#   PLATFORM               the platform, a file of scripts/platforms without its .sh
#                          (every stage but drop-artifacts)
#   CEF_VERSION            as in the official archive names; the file CEF_VERSION when empty
#   CEF_BRANCH             read from CEF_VERSION when empty
#   CEF_COMMIT             the whole commit; the file CEF_COMMIT when empty
#   GN_DEFINES_EXTRA       GN args added after the others, which they override
#   CEF_DECODERS           "own" (FFmpeg's, in the engine) or "system" (Windows' and
#                          macOS's, or Linux' FFmpeg, see system-decoders.py)
#   CEF_PGO                "false" to build without Chromium's PGO profiles
#   JOB_START              when the job started (seconds since the epoch), for build
#   BUILD_UNTIL_MINUTE     how many minutes after JOB_START the build stops (300)
#   SOURCE_RUN_ID          drop-artifacts: the run whose artifacts they
#                          handle (this run when empty)
#
# Adapted from scripts/cef-build.sh of https://github.com/qinuoyun/bottreas-cef
# (MIT), itself adapted from scripts/cef-codecs.sh of
# https://github.com/dpfaffenbauer/OpenArch (MIT, Copyright (c) 2026 Dominik
# Pfaffenbauer). Written for bash 3.2, the /bin/bash of the macOS runners.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${RUNNER_TEMP:-/tmp}/cef-state"
DIST_DIR="${RUNNER_TEMP:-/tmp}/cef-distrib"
SYMBOLS_DIR="${RUNNER_TEMP:-/tmp}/cef-symbols"
OBJECTS_DIR="${RUNNER_TEMP:-/tmp}/cef-objects"
CEF_DECODERS="${CEF_DECODERS:-own}"

# Test data that CEF never builds, dropped after configuring to shrink the tree
# that every job packs and unpacks (see prune).
PRUNE_DIRS="third_party/blink/web_tests chrome/test/data content/test/data"

# Sources of FFmpeg that only its "Chrome" branding compiles (its
# ffmpeg_generated.gni; checked at Chromium 150.0.7871.289's FFmpeg, ad41607):
# the H.264 and AAC decoders. See check_configured_codecs and check_codecs.
CODEC_SOURCES="libavcodec/h264dec.c libavcodec/aac/aacdec_float.c"

output() {
  echo "$1"
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "$1" >> "$GITHUB_OUTPUT"; fi
}

fail() {
  echo "::error::$*" >&2
  exit 1
}

sha256() {
  if command -v shasum > /dev/null; then shasum -a 256 "$@"; else sha256sum "$@"; fi
}

tar_cmd() {
  # GNU tar: save needs --remove-files, which macOS's bsdtar does not have.
  if command -v gtar > /dev/null; then gtar "$@"; else tar "$@"; fi
}

# ---------------------------------------------------------------------------
# The version

# Reads CEF_VERSION (150.0.24+g62e98ba+chromium-150.0.7871.289) with the branch (7871), and
# CEF_COMMIT. The Chromium in it may be a later fix than the one that CEF names itself.
load_version() {
  local pattern='^[0-9]+\.[0-9]+\.[0-9]+\+g[0-9a-f]+\+chromium-[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' commit
  CEF_VERSION="${CEF_VERSION:-$(tr -d '[:space:]' < "$ROOT/CEF_VERSION")}"
  [[ $CEF_VERSION =~ $pattern ]] || fail "CEF_VERSION '$CEF_VERSION' is not a CEF version (150.0.24+g62e98ba+chromium-150.0.7871.289)."
  CHROMIUM_VERSION="${CEF_VERSION##*+chromium-}"
  # CEF names its release branches after Chromium's build number (7871) ...
  CEF_BRANCH="${CEF_BRANCH:-$(echo "$CHROMIUM_VERSION" | cut -d. -f3)}"
  # ... and its versions after the commit ("+g62e98ba+").
  commit="${CEF_VERSION#*+g}"
  commit="${commit%%+*}"
  CEF_COMMIT="${CEF_COMMIT:-$(tr -d '[:space:]' < "$ROOT/CEF_COMMIT")}"
  [[ $CEF_COMMIT =~ ^[0-9a-f]{40}$ && $CEF_COMMIT == "$commit"* ]] || fail "CEF_COMMIT '$CEF_COMMIT' is not the whole commit of $CEF_VERSION."
}

# ---------------------------------------------------------------------------
# The platform
#
# scripts/platforms/<platform>.sh must set:
#   ARCH_FLAG    the architecture's flag of automate-git.py and make_distrib.py (--arm64-build)
#   OUT_CONFIG   Chromium's output directory, under out/ (Release_GN_arm64)
#   ARCH_ENV     the variable that makes gclient_hook.py configure it (CEF_ENABLE_ARM64)
#   WORK         where CEF and Chromium are checked out: the same path in every
#                job, since the build files refer to it
# and may set or redefine what follows, the defaults.

PY=python3
BUILD_TARGETS=(cefclient) # make_distrib.py takes the framework or the libraries from cefclient's output

# Installs what the runner lacks and frees disk space (prepare, every job).
platform_prepare() { :; }

# Installs the Python and the other tools that depot_tools names, into the directory $1.
platform_start_depot_tools() {
  (cd "$1" && bash -c 'set -e; source ./cipd_bin_setup.sh; cipd_bin_setup; source ./bootstrap_python3; bootstrap_python3')
}

# Runs once the tree is there, after fetch and after restore (a toolchain that
# the tree names and that the runner lacks, for instance).
platform_after_checkout() { :; }

# Prints the GN args of the platform, added to the common ones.
platform_gn_defines() { :; }

# Called when the time is up, after ninja got SIGTERM: whatever else stopping
# ninja and its compilers takes on the platform.
platform_stop_build() { :; }

# Called when tar failed to unpack an archive, with the file of its errors and
# the directory it unpacked into: succeeds when the platform could mend what
# failed (Git Bash's tar cannot make a link whose target comes later in the
# archive, for instance).
platform_restore_failed() { return 1; }

platform_cpus() { getconf _NPROCESSORS_ONLN; }

# Prints what else the objects depend on that ninja does not watch, such as the
# system's headers, which the depfiles leave out: objects whose key differs are
# not used (see toolchain_key).
platform_toolchain_key() { :; }

load_platform() {
  local file var
  [[ -n "${PLATFORM:-}" ]] || fail "PLATFORM is required: one of $(cd "$ROOT/scripts/platforms" && find . -name '*.sh' | sed -e 's|^\./||' -e 's/\.sh$//' | sort | tr '\n' ' ')"
  file="$ROOT/scripts/platforms/$PLATFORM.sh"
  [[ -f "$file" ]] || fail "Unknown platform $PLATFORM: no scripts/platforms/$PLATFORM.sh."
  # shellcheck source-path=SCRIPTDIR source=platforms/macosarm64.sh
  source "$file"
  for var in ARCH_FLAG OUT_CONFIG ARCH_ENV WORK; do
    [[ -n "${!var:-}" ]] || fail "scripts/platforms/$PLATFORM.sh does not set $var."
  done
  SRC="$WORK/chromium/src"
  OUT="$SRC/out/$OUT_CONFIG"
  NINJA="$SRC/third_party/ninja/ninja"
  DIST_NAME="cef_binary_${CEF_VERSION}_${PLATFORM}_minimal"
  # The artifact of the objects that the next build of the branch starts from.
  OBJECTS_NAME="cef-objects-$PLATFORM-$CEF_BRANCH"
  if [[ "$CEF_DECODERS" == system ]]; then OBJECTS_NAME="$OBJECTS_NAME-system"; fi
  # Objects made with other GN args are of no use to the next build.
  OBJECTS_NAME="$OBJECTS_NAME${GN_DEFINES_EXTRA:+-${GN_DEFINES_EXTRA//[^a-z0-9_]/-}}"
  export PATH="$WORK/depot_tools:$PATH"
}

disk() {
  df -h "$(dirname "$WORK")" | awk 'NR == 2 { print $4 " free of " $2 }'
}

# The GN args of the build. CEF adds what it requires itself (gn_args.py:
# is_component_build=false, enable_widevine and so on); these are on top.
gn_defines() {
  local defines platform_defines
  defines="is_official_build=true proprietary_codecs=true"
  if [[ "$CEF_DECODERS" == system ]]; then
    defines="$defines ffmpeg_branding=Chromium media_use_openh264=false"
    # On macOS Chromium itself asks the system for H.264.
    if [[ "$PLATFORM" == macos* ]]; then defines="$defines enable_ffmpeg_video_decoders=false"; fi
  else
    defines="$defines ffmpeg_branding=Chrome"
  fi
  # No line tables: the tree that the jobs hand to each other is smaller. The
  # names of the functions are there without them, see distrib.
  defines="$defines symbol_level=0"
  # A compiler warning must not cost a day of build.
  defines="$defines treat_warnings_as_errors=false"
  platform_defines="$(platform_gn_defines)"
  if [[ -n "$platform_defines" ]]; then defines="$defines $platform_defines"; fi
  # Official builds use Chromium's PGO profiles; without them, they must be off.
  if [[ "${CEF_PGO:-true}" != true ]]; then defines="$defines chrome_pgo_phase=0"; fi
  # GN takes the last value of an arg, so the workflow's input overrides the above.
  echo "$defines${GN_DEFINES_EXTRA:+ $GN_DEFINES_EXTRA}"
}

# ---------------------------------------------------------------------------
# The stages

print_config() {
  echo "CEF:        $CEF_VERSION"
  echo "Branch:     $CEF_BRANCH"
  echo "Commit:     $CEF_COMMIT"
  echo "Platform:   $PLATFORM"
  echo "Tree:       $WORK"
  echo "Output:     $OUT"
  echo "Targets:    ${BUILD_TARGETS[*]}"
  echo "Archive:    $DIST_NAME.tar.bz2"
  echo "GN_DEFINES: $(gn_defines)"
  echo "Objects:    $OBJECTS_NAME"
}

prepare() {
  echo "Disk: $(disk)"
  platform_prepare
  echo "Disk: $(disk)"
}

# depot_tools at the commit that CEF names, with the tools that this commit names. Without
# this automate-git.py runs whatever its main branch is at that moment.
checkout_depot_tools() {
  local tools="$WORK/depot_tools" commit
  commit="$(curl -fsSL --retry 6 --retry-all-errors "$CEF_RAW/CHROMIUM_BUILD_COMPATIBILITY.txt" |
    sed -nE "s/^ *'depot_tools_checkout': '([0-9a-f]{40})'.*/\\1/p")"
  [[ -n "$commit" ]] || fail "CEF names no depot_tools commit."
  echo "depot_tools: $commit"
  git init -q "$tools"
  git -C "$tools" fetch -q --depth 1 https://chromium.googlesource.com/chromium/tools/depot_tools.git "$commit"
  git -C "$tools" checkout -q FETCH_HEAD
  platform_start_depot_tools "$tools"
}

fetch() {
  local pgo="" actual
  echo "CEF $CEF_VERSION for $PLATFORM: branch $CEF_BRANCH, commit $CEF_COMMIT"
  mkdir -p "$WORK"
  CEF_RAW="https://raw.githubusercontent.com/chromiumembedded/cef/$CEF_COMMIT"
  curl -fsSL --retry 6 --retry-all-errors -o "$WORK/automate-git.py" "$CEF_RAW/tools/automate/automate-git.py"
  checkout_depot_tools

  # The clone that automate-git.py would make; it takes this one, as it is at the commit, and
  # applies the patches in it as soon as Chromium is there.
  git clone -q https://github.com/chromiumembedded/cef.git "$WORK/cef"
  git -C "$WORK/cef" checkout -q "$CEF_COMMIT"
  "$PY" "$ROOT/scripts/newer-chromium.py" "$WORK/cef"

  if [[ "${CEF_PGO:-true}" == true ]]; then pgo="--with-pgo-profiles"; fi
  # CEF's own checkout tool: CEF at the commit, the Chromium of CEF_VERSION (without its git history,
  # which saves tens of GB) and Chromium's hooks (clang, rust...). It would also
  # build, but cannot stop and carry on, so that is done below.
  # shellcheck disable=SC2086 # $pgo is empty or one word
  "$PY" "$WORK/automate-git.py" --download-dir="$WORK" \
    --depot-tools-dir="$WORK/depot_tools" --branch="$CEF_BRANCH" \
    --checkout="$CEF_COMMIT" --chromium-checkout="refs/tags/$CHROMIUM_VERSION" \
    --no-depot-tools-update --no-chromium-history $pgo \
    "$ARCH_FLAG" --no-debug-build --no-build --no-distrib
  # automate-git.py works on a clone of its own; src/cef is a copy of it.
  rm -rf "$WORK/cef"

  # The version is computed from git, as make_distrib.py will do it; it names
  # the archive, so a mismatch is better found now than in a day.
  actual="$("$PY" "$SRC/cef/tools/cef_version.py" current | tr -d '\r')"
  [[ "$actual" == "$CEF_VERSION" ]] || fail "The checkout is CEF $actual, not $CEF_VERSION."

  platform_after_checkout

  # The output directory of the last build, which gn gen updates below.
  local objects=false
  if restore_objects; then objects=true; fi

  if [[ "$CEF_DECODERS" == system ]]; then "$PY" "$ROOT/system-decoders.py" "$SRC"; fi
  # A page as an element of another one.
  "$PY" "$ROOT/scripts/before-gn.py" "$SRC" "$ROOT/../../cef-embed/engine/patch.py"

  # What automate-git.py does before it builds: translate CEF's API files,
  # apply CEF's patches to Chromium, write args.gn and run gn gen. Only the
  # one Release configuration.
  (cd "$SRC/cef" && env GN_DEFINES="$(gn_defines)" GN_OUT_CONFIGS="$OUT_CONFIG" \
    "$ARCH_ENV=1" "$PY" tools/gclient_hook.py)
  cat "$OUT/args.gn"
  grep -q 'proprietary_codecs *= *true' "$OUT/args.gn" || fail "args.gn lacks proprietary_codecs = true."
  check_configured_codecs

  # Once everything that writes into the sources has run (CEF's patches, its
  # generated files): the unchanged files get back the times they had when
  # those objects were built.
  if [[ $objects == true ]]; then
    "$PY" "$ROOT/scripts/source-times.py" apply "$SRC" "$OBJECTS_DIR/sources.gz"
    rm -rf "$OBJECTS_DIR"
  fi

  prune
  count_steps
  echo "Disk: $(disk)"
}

# Compiles what the patches changed first: a mistake there costs an hour here, and not a day.
patched_targets() {
  local files file
  files="content/browser/surface_embed/surface_embed_connector_impl.cc
    components/surface_embed/browser/surface_embed_host.cc
    components/surface_embed/renderer/surface_embed_web_plugin.cc
    chrome/browser/ui/views/frame/contents_web_view.cc
    components/constrained_window/constrained_window_views.cc
    components/constrained_window/native_web_contents_modal_dialog_manager_views.cc
    components/performance_manager/performance_manager_tab_helper.cc
    chrome/browser/ui/exclusive_access/fullscreen_controller.cc
    content/browser/web_contents/web_contents_impl.cc
    cef/libcef/browser/surface_embed.cc
    cef/libcef/browser/chrome/chrome_content_browser_client_cef.cc
    cef/libcef/renderer/chrome/chrome_content_renderer_client_cef.cc"
  if [[ "$CEF_DECODERS" == system ]]; then
    files="$files media/ffmpeg/ffmpeg_common.cc media/base/supported_types.cc media/filters/ffmpeg_audio_decoder.cc"
    case "$PLATFORM" in
      linux*) files="$files third_party/ffmpeg/libavcodec/systemdec_linux.c" ;;
      windows*) files="$files third_party/ffmpeg/libavcodec/systemdec_win.c content/renderer/renderer_main_platform_delegate_win.cc" ;;
      macos*) files="$files media/filters/mac/audio_toolbox_audio_decoder.cc media/gpu/mac/video_toolbox_h264_accelerator.cc media/gpu/mac/video_toolbox_video_decoder.cc" ;;
    esac
  fi
  for file in $files; do echo "../../$file^"; done
}

# What the objects depend on and ninja does not watch: the compilers, and the
# headers that the compile commands take as the system's, which the depfiles
# leave out (-MMD, /showIncludes:user). Objects whose key differs are not used.
toolchain_key() {
  local sysroots="$SRC/build/linux/sysroot_scripts/sysroots.json"
  echo "branch $CEF_BRANCH"
  grep -hE '^(CLANG|RUST)_(SUB_)?REVISION =' \
    "$SRC/tools/clang/scripts/update.py" "$SRC/tools/rust/update_rust.py" || true
  # Chromium's own C++ library, included with -isystem.
  grep -E "^  '(libcxx|libcxxabi|libunwind|llvm_libc)_revision'" "$SRC/DEPS" || true
  if [[ -f "$sysroots" ]]; then echo "sysroots $(sha256 < "$sysroots" | cut -d' ' -f1)"; fi
  platform_toolchain_key
}

# Unpacks into OUT the output directory that save-objects packed into
# OBJECTS_DIR, if there is one and it was built with the same toolchains. Fails
# when the build has to start from nothing.
restore_objects() {
  if [[ ! -f "$OBJECTS_DIR/SHA256SUMS" ]]; then
    echo "No objects of a previous build: building everything."
    return 1
  fi
  if [[ "$(cat "$OBJECTS_DIR/toolchain.txt")" != "$(toolchain_key)" ]]; then
    echo "::warning::The objects of the previous build were built with other toolchains: building everything."
    diff "$OBJECTS_DIR/toolchain.txt" <(toolchain_key) || true
    rm -rf "$OBJECTS_DIR"
    return 1
  fi
  # Not a reason to build everything, but one to expect more steps than the
  # change of version explains, should a path of the tree be in some command.
  if [[ "$(cat "$OBJECTS_DIR/work.txt")" != "$WORK" ]]; then
    echo "::warning::The objects were built in $(cat "$OBJECTS_DIR/work.txt"), this tree is $WORK."
  fi
  rm -rf "$OUT"
  if ! unpack "$OBJECTS_DIR" objects "$SRC/out" || [[ ! -f "$OUT/build.ninja" ]]; then
    echo "::warning::The objects of the previous build could not be unpacked: building everything."
    rm -rf "$OUT" "$OBJECTS_DIR"
    return 1
  fi
  echo "Unpacked the objects of the previous build. Disk: $(disk)"
}

# How many steps ninja has to run, in the log and in the job's summary: the
# whole build, or what changed since the objects of the previous one.
count_steps() {
  local plan="${RUNNER_TEMP:-/tmp}/ninja-plan.txt" steps
  "$NINJA" -C "$OUT" -n "${BUILD_TARGETS[@]}" > "$plan"
  steps="$(grep -c '^\[' "$plan" || true)"
  echo "Ninja has $steps steps to run. The first ones:"
  grep '^\[' "$plan" | head -n 40 || true
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    echo "Ninja has **$steps** steps to run for ${BUILD_TARGETS[*]}." >> "$GITHUB_STEP_SUMMARY"
  fi
}

# Moves PRUNE_DIRS out of the tree unless gn read files from them, then lets
# ninja check (dry run) that the build needs nothing that went with them. If it
# does, everything is put back.
prune() {
  local trash="$WORK/pruned" dir
  mkdir -p "$trash"
  for dir in $PRUNE_DIRS; do
    [[ -d "$SRC/$dir" ]] || continue
    if grep -qF "../../$dir/" "$OUT/build.ninja.d"; then
      echo "Keeping $dir: gn reads files from it"
      continue
    fi
    mkdir -p "$trash/$(dirname "$dir")"
    mv "$SRC/$dir" "$trash/$dir"
  done
  if "$NINJA" -C "$OUT" -n "${BUILD_TARGETS[@]}" > /dev/null; then
    rm -rf "$trash"
    return
  fi
  echo "::warning::The build needs files from $PRUNE_DIRS; keeping them."
  for dir in $PRUNE_DIRS; do
    if [[ -d "$trash/$dir" ]]; then mv "$trash/$dir" "$SRC/$dir"; fi
  done
  rm -rf "$trash"
}

# The patched files, before everything else, as only they are likely to fail.
build_patched() {
  # shellcheck disable=SC2046 # one word each
  build_targets -k 0 $(patched_targets)
}

build() {
  BUILD_STATUS=finished
  build_targets "${BUILD_TARGETS[@]}"
  output "status=$BUILD_STATUS"
}

# Builds the targets until BUILD_UNTIL_MINUTE minutes after JOB_START. Sets
# BUILD_STATUS to "running" when the next job has to carry on.
build_targets() {
  export DEPOT_TOOLS_UPDATE=0
  local stop budget stopped="${RUNNER_TEMP:-/tmp}/ninja-stopped" ninja_pid watchdog rc=0
  stop=$(( ${JOB_START:?JOB_START is required} + ${BUILD_UNTIL_MINUTE:-300} * 60 ))
  budget=$(( stop - $(date +%s) ))
  rm -f "$stopped"
  if (( budget < 600 )); then
    echo "Less than 10 minutes left, leaving the build to the next job"
    BUILD_STATUS=running
    return
  fi
  echo "Building for at most $(( budget / 60 )) minutes. Disk: $(disk)"

  # Ninja carries on by design: stopped, the next job's ninja redoes only the
  # steps that did not finish. A watchdog stops it when the time is up.
  NINJA_STATUS="[%p %f/%t %e] " "$NINJA" -C "$OUT" -j "$(platform_cpus)" "$@" &
  ninja_pid=$!
  (
    sleep "$budget"
    kill -0 "$ninja_pid" || exit 0
    touch "$stopped"
    kill -TERM "$ninja_pid"
    platform_stop_build
    # Ninja exits within seconds; this is only the backstop.
    sleep 600
    kill -KILL "$ninja_pid"
  ) 2> /dev/null &
  watchdog=$!
  wait "$ninja_pid" || rc=$?
  kill "$watchdog" 2> /dev/null || true
  wait "$watchdog" 2> /dev/null || true

  echo "Disk: $(disk)"
  if [[ -f "$stopped" ]]; then
    BUILD_STATUS=running
  elif (( rc != 0 )); then
    fail "ninja failed with exit code $rc."
  fi
}

# Checks, once gn has written the build files, that FFmpeg's build compiles the
# CODEC_SOURCES: a mistake costs half an hour here, a day at check_codecs.
check_configured_codecs() {
  local source
  for source in $CODEC_SOURCES; do
    if [[ "$CEF_DECODERS" == system ]]; then
      if grep -rqsF --include='*.ninja' "third_party/ffmpeg/$source" "$OUT/obj/third_party/ffmpeg"; then
        fail "The build files of FFmpeg compile $source, which the system's decoders replace."
      fi
      continue
    fi
    grep -rqsF --include='*.ninja' "third_party/ffmpeg/$source" "$OUT/obj/third_party/ffmpeg" ||
      fail "The build files of FFmpeg do not compile $source: the proprietary decoders would not be in it."
    echo "Configured: $source"
  done
}

# Checks that the CODEC_SOURCES were compiled. Their objects are the proof that
# the codecs are in the binary, whatever its symbols were stripped of.
check_codecs() {
  local objects="$OUT/obj/third_party/ffmpeg" source name object found
  [[ -d "$objects" ]] || fail "No $objects: FFmpeg was not built."
  for source in $CODEC_SOURCES; do
    name="$(basename "$source" .c)"
    found=""
    for object in "$name.o" "$name.obj"; do
      found="$(find "$objects" -name "$object" | head -n 1)"
      if [[ -n "$found" ]]; then break; fi
    done
    if [[ "$CEF_DECODERS" == system ]]; then
      [[ -z "$found" ]] || fail "FFmpeg was built with $source, which the system's decoders replace."
      echo "Not in the engine: $source"
      continue
    fi
    [[ -n "$found" ]] || fail "FFmpeg was built without $source: the proprietary decoders are not in it."
    echo "Compiled: ${found#"$OUT/"}"
  done
}

# Makes the minimal distribution, the same kind as cef-builds.spotifycdn.com
# serves, and puts it into DIST_DIR with its SHA-256 and the args.gn it was
# built with. What turns the addresses of a crash report into functions goes into
# SYMBOLS_DIR, of the same link: the .pdb files of Windows and the .dSYM of macOS.
# On Linux it is the symbol table of the libcef.so in the distribution itself.
distrib() {
  export DEPOT_TOOLS_UPDATE=0
  local out="$WORK/distrib"
  rm -rf "$out" "$DIST_DIR"
  mkdir -p "$out" "$DIST_DIR"
  (cd "$SRC/cef/tools" && CEF_ARCHIVE_FORMAT=tar.bz2 "$PY" make_distrib.py \
    --output-dir="$out" --ninja-build "$ARCH_FLAG" --minimal --no-docs)
  [[ -f "$out/$DIST_NAME.tar.bz2" ]] || fail "Expected $DIST_NAME.tar.bz2, got: $(ls "$out")"
  mv "$out/$DIST_NAME.tar.bz2" "$DIST_DIR/"
  rm -rf "$SYMBOLS_DIR"
  mkdir -p "$SYMBOLS_DIR"
  find "$out" -maxdepth 1 -name '*_symbols.tar.bz2' -exec mv {} "$SYMBOLS_DIR/" \;
  if [[ "$PLATFORM" == linux* ]]; then readelf -WS "$OUT/libcef.so" | grep symtab || echo "No symbol table."; fi
  ls -lh "$SYMBOLS_DIR"
  du -ah "$out" | sort -h | tail -n 8
  cp "$OUT/args.gn" "$DIST_DIR/$DIST_NAME.args.gn"
  (cd "$DIST_DIR" && sha256 "$DIST_NAME.tar.bz2" > "$DIST_NAME.tar.bz2.sha256")
  cat "$DIST_DIR/$DIST_NAME.tar.bz2.sha256"
  ls -lh "$DIST_DIR"
}

# Packs WORK into parts of 1 GB in STATE_DIR. Each file is deleted as soon as it
# is packed, so that the tree and its archive never need the disk at once.
save() {
  rm -rf "$STATE_DIR"
  mkdir -p "$STATE_DIR"
  pack "$STATE_DIR" cef "$(dirname "$WORK")" "$(basename "$WORK")"
  (cd "$STATE_DIR" && sha256 cef.tar.zst.part-* > SHA256SUMS)
  du -sh "$STATE_DIR"
}

# Unpacks what save packed.
restore() {
  unpack "$STATE_DIR" cef "$(dirname "$WORK")" || fail "Could not unpack the tree."
  [[ -d "$OUT" ]] || fail "The unpacked tree has no $OUT."
  platform_after_checkout
  echo "Disk: $(disk)"
}

# Packs the output directory and the list of the sources into OBJECTS_DIR, for
# the next build of the branch to start from (see fetch). In the last job, once
# the distribution is uploaded: OUT is deleted as it is packed. Sets the step
# outputs "saved" and "name", the artifact's. It starts at most a few minutes
# after BUILD_UNTIL_MINUTE, and its step's timeout keeps the job within 360.
save_objects() {
  output "name=$OBJECTS_NAME"
  rm -rf "$OBJECTS_DIR"
  mkdir -p "$OBJECTS_DIR"
  toolchain_key > "$OBJECTS_DIR/toolchain.txt"
  echo "$WORK" > "$OBJECTS_DIR/work.txt"
  "$PY" "$ROOT/scripts/source-times.py" record "$SRC" "$OBJECTS_DIR/sources.gz"
  pack "$OBJECTS_DIR" objects "$SRC/out" "$OUT_CONFIG"
  (cd "$OBJECTS_DIR" && sha256 toolchain.txt work.txt sources.gz objects.tar.zst.part-* > SHA256SUMS)
  du -sh "$OBJECTS_DIR"
  output saved=true
}

# Packs <parent>/<name> into parts of 1 GB, <dir>/<archive>.tar.zst.part-*.
# Each file is deleted as soon as it is packed, so that the tree and its archive
# never need the disk at once. zstd writes one file, which split cuts once it is
# written: in Git Bash, zstd writing into a pipe to split took twice as long
# (39 minutes for a checkout of Windows, against 19).
pack() {
  local whole="$1/$2.tar.zst" parent="$3" name="$4"
  tar_cmd -C "$parent" --remove-files -cf - "$name" |
    zstd -q -T0 -10 --long=27 -o "$whole"
  split -b 1024m "$whole" "$whole.part-"
  rm "$whole"
}

# Unpacks what pack packed into <dir> into <dest>. Each part is deleted once it
# has been read.
unpack() {
  local dir="$1" whole="$1/$2.tar.zst" dest="$3" part rc=0 errors
  errors="$(mktemp)"
  (cd "$dir" && sha256 -c SHA256SUMS) || return 1
  mkdir -p "$dest"
  # The parts joined into one file, which zstd reads: through a pipe from cat,
  # Git Bash took twice as long to unpack (16 minutes against 8 on Windows).
  rm -f "$whole"
  for part in "$whole".part-*; do
    cat "$part" >> "$whole" || return 1
    rm "$part"
  done
  zstd -d -q --long=27 -c "$whole" | tar_cmd -C "$dest" -xf - 2> "$errors" || rc=$?
  rm -f "$whole"
  cat "$errors" >&2
  if (( rc != 0 )); then
    platform_restore_failed "$errors" "$dest" || { echo "tar failed (exit $rc)." >&2; return 1; }
  fi
}

# Deletes the artifacts of the run whose name starts with $1.
drop_artifacts() {
  local prefix="${1:?usage: cef-build.sh drop-artifacts <name prefix>}" id
  gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/${SOURCE_RUN_ID:-$GITHUB_RUN_ID}/artifacts" \
    --jq ".artifacts[] | select(.name | startswith(\"$prefix\")) | .id" |
    while read -r id; do
      gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id"
      echo "Deleted artifact $id"
    done
}

# Sets the step output "run" to the run that saved the latest objects of the
# platform and branch, or to nothing, and "name" to their artifact's.
find_objects() {
  local run
  output "name=$OBJECTS_NAME"
  run="$(bash "$ROOT/scripts/own-artifact.sh" "$OBJECTS_NAME")"
  if [[ -n "$run" ]]; then
    echo "Starting from the objects $OBJECTS_NAME of run $run."
  else
    echo "No objects $OBJECTS_NAME: building everything."
  fi
  output "run=$run"
}

# Deletes the objects of the platform and branch that other runs saved, once
# this run has uploaded its own.
drop_objects() {
  local id
  gh api --paginate "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$OBJECTS_NAME&per_page=100" \
    --jq ".artifacts[] | select(.workflow_run.id != ${GITHUB_RUN_ID:?}) | .id" |
    while read -r id; do
      gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id"
      echo "Deleted artifact $id"
    done
}

# ---------------------------------------------------------------------------
# Running a stage

# Runs one stage with its output also in a log. When the stage fails, the end
# of that log goes into error annotations: they can be read without signing in
# to GitHub, the job logs cannot.
run_stage() {
  local log="${RUNNER_TEMP:-/tmp}/cef-stage.log" rc
  : > "$log"
  # Not "( ... ) || rc=$?": in that position bash ignores set -e inside the
  # subshell, and a failed command would not stop the stage.
  set +e
  ( set -e; "$@" ) > >(tee -a "$log") 2>&1
  rc=$?
  set -e
  sleep 1 # lets tee write the last lines
  if (( rc != 0 )); then annotate_failure "$1" "$rc" "$log"; fi
  return "$rc"
}

# An annotation shows about 4 KB, and a step keeps at most 10 of them: first the
# lines that look like errors, then the end of the log in pieces.
annotate_failure() {
  local stage="$1" rc="$2" log="$3" chunks="${RUNNER_TEMP:-/tmp}/cef-annotations" file
  rm -rf "$chunks"
  mkdir -p "$chunks"
  grep -aiE 'error|fatal|failed|traceback|exception|denied|not found|no such|timed out|cannot|could not' "$log" |
    grep -avE '^\s*$' | tail -n 40 | cut -c1-300 > "$chunks/0-errors" || true
  tail -n 120 "$log" | cut -c1-300 | split -b 3500 - "$chunks/1-tail-"
  for file in $(cd "$chunks" && find . -type f | sed 's|^\./||' | sort | tail -n 9); do
    [[ -s "$chunks/$file" ]] || continue
    echo "::error title=cef-build.sh $stage failed (exit $rc), $file::$(sed -e 's/%/%25/g' -e 's/\r//g' "$chunks/$file" | awk '{ printf "%s%%0A", $0 }')"
  done
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    { echo "### cef-build.sh $stage failed (exit $rc)"; echo '```'; tail -n 200 "$log"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
  fi
}

stage="${1:-}"
case "$stage" in
  print-config | prepare | find-objects | fetch | restore | build-patched | build | check-codecs | distrib | save | save-objects | drop-objects)
    load_version
    load_platform
    run_stage "$(echo "$stage" | tr - _)"
    ;;
  drop-artifacts) drop_artifacts "${2:-}" ;;
  *)
    echo "usage: $0 print-config|prepare|find-objects|fetch|restore|build-patched|build|check-codecs|distrib|save|save-objects|drop-objects|drop-artifacts <prefix>" >&2
    exit 2
    ;;
esac
