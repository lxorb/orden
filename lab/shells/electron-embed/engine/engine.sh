#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE="$RUNNER_TEMP/state"
DIST="$RUNNER_TEMP/engine"
WINDOWS_CPU="${CPU:-x64}"
ELECTRON=v45.8.2

fail() {
  echo "::error::$*" >&2
  exit 1
}

source "$ROOT/windows.sh"
SRC="$WORK/src"
OUT="$SRC/out/Lab"
NINJA="$SRC/third_party/ninja/ninja.exe"
export PATH="$WORK/depot_tools:$PATH" DEPOT_TOOLS_METRICS=0

sync() {
  cmd //c "gclient.bat $*"
}

prepare() {
  platform_prepare
  git config --global core.autocrlf false
  git config --global core.filemode false
  git config --global core.symlinks true
}

fetch() {
  mkdir -p "$WORK"
  cd "$WORK"
  git clone -q --depth 1 https://chromium.googlesource.com/chromium/tools/depot_tools.git
  sync config --name src/electron --unmanaged https://github.com/electron/electron
  git clone -q --depth 1 -b "$ELECTRON" https://github.com/electron/electron src/electron
  sync sync --no-history --shallow --nohooks -j 8 || sync sync --no-history --shallow --nohooks -j 4
  platform_after_checkout
  sync runhooks
  git -C src/electron apply --whitespace=nowarn "$ROOT/patches/electron.patch"
  git -C src apply --whitespace=nowarn "$ROOT/patches/chromium.patch"
  mkdir -p "$OUT"
  cp "$ROOT/args.gn" "$OUT/args.gn"
  echo "target_cpu = \"$WINDOWS_CPU\"" >>"$OUT/args.gn"
  cd "$SRC"
  cmd //c "gn.bat gen out/Lab"
  "$NINJA" -C "$OUT" -n electron electron:electron_dist_zip | tail -1
  df -h "$WORK"
}

build() {
  export DEPOT_TOOLS_UPDATE=0
  local budget stopped="$RUNNER_TEMP/stopped" ninja watchdog rc=0
  budget=$((JOB_START + ${BUILD_UNTIL_MINUTE:-300} * 60 - $(date +%s)))
  rm -f "$stopped"
  if ((budget < 600)); then
    echo status=running >>"$GITHUB_OUTPUT"
    return
  fi
  NINJA_STATUS="[%p %f/%t %e] " "$NINJA" -C "$OUT" -j "$(platform_cpus)" electron electron:electron_dist_zip &
  ninja=$!
  (
    sleep "$budget"
    kill -0 "$ninja" || exit 0
    touch "$stopped"
    kill -TERM "$ninja"
    platform_stop_build
    sleep 600
    kill -KILL "$ninja"
  ) 2>/dev/null &
  watchdog=$!
  wait "$ninja" || rc=$?
  kill "$watchdog" 2>/dev/null || true
  df -h "$WORK"
  if [ -f "$stopped" ]; then
    echo status=running >>"$GITHUB_OUTPUT"
  elif ((rc == 0)); then
    mkdir -p "$DIST"
    mv "$OUT/dist.zip" "$DIST/"
    echo status=finished >>"$GITHUB_OUTPUT"
  else
    fail "ninja failed with exit code $rc"
  fi
}

save() {
  mkdir -p "$STATE"
  tar -C "$(dirname "$WORK")" --remove-files -cf - "$(basename "$WORK")" | zstd -q -T0 -10 --long=27 -o "$STATE/tree.zst"
  split -b 1024m "$STATE/tree.zst" "$STATE/tree.zst.part-"
  rm "$STATE/tree.zst"
  du -sh "$STATE"
}

restore() {
  local part errors="$RUNNER_TEMP/errors" rc=0
  for part in "$STATE"/tree.zst.part-*; do
    cat "$part" >>"$STATE/tree.zst"
    rm "$part"
  done
  zstd -d -q --long=27 -c "$STATE/tree.zst" | tar -C "$(dirname "$WORK")" -xf - 2>"$errors" || rc=$?
  rm "$STATE/tree.zst"
  tail -20 "$errors"
  ((rc == 0)) || platform_restore_failed "$errors" "$(dirname "$WORK")" || fail "tar failed with exit code $rc"
  platform_after_checkout
}

drop() {
  gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts" --jq ".artifacts[] | select(.name == \"$1\") | .id" |
    while read -r id; do gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id"; done
}

"$@"
