#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
app="$here/apps/desktop/src-tauri"
kept="$app/target/.app-manifest"

use() {
  if ! cmp -s "$app/linux/Cargo.toml" "$app/Cargo.toml"; then
    mkdir -p "$kept"
    cp "$app/Cargo.toml" "$kept/Cargo.toml"
    cp "$app/Cargo.lock" "$kept/Cargo.lock"
  fi
  cp "$app/linux/Cargo.toml" "$app/Cargo.toml"
  if [ -f "$app/linux/Cargo.lock" ]; then
    cp "$app/linux/Cargo.lock" "$app/Cargo.lock"
  else
    rm -f "$app/Cargo.lock"
  fi
}

back() {
  if [ -f "$kept/Cargo.toml" ]; then
    cp "$kept/Cargo.toml" "$app/Cargo.toml"
    cp "$kept/Cargo.lock" "$app/Cargo.lock"
    rm -rf "$kept"
  fi
}

tauri_pin() {
  local pin
  pin=$(sed -n 's/^tauri = { version = "=\([^"]*\)".*/\1/p' "$app/linux/Cargo.toml" | head -1)
  [ -n "$pin" ] || { echo "no tauri pin in $app/linux/Cargo.toml" >&2; exit 1; }
  echo "$pin"
}

sums="$here/packaging/appimage/downloads.sha256"
engine="$here/packaging/engine.sha256"

pinned() {
  awk -v name="$1" '{ file = $2; sub(/.*\//, "", file) } file == name { print $1, $2 }' "$sums"
}

fetched() {
  local sum url
  read -r sum url < <(pinned "$1") || true
  [ -n "${url:-}" ] || { echo "$sums pins no $1" >&2; exit 1; }
  curl -fsSL --retry 5 --retry-all-errors --connect-timeout 20 -o "$tools/$1" "$url"
  echo "$sum  $tools/$1" | sha256sum -c --quiet - || { echo "$url is not the $1 that $sums pins" >&2; exit 1; }
  echo "$url"
}

held() {
  local sum
  read -r sum _ < <(pinned "$1") || true
  echo "$sum  $2" | sha256sum -c --quiet - || { echo "$2 is not the $1 that $sums pins" >&2; exit 1; }
  echo "$2 is the $1 that $sums pins"
}

scratch() {
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
}

laid() {
  local archive=$1 sum=$2 dir=$3 crate root made named
  crate=$(sed -n '/^name = "cef"$/{n;s/^version = ".*+\(.*\)"$/\1/p;}' "$app/linux/Cargo.lock" | head -1)
  tar -xjf "$archive" -C "$work"
  root=$(echo "$work"/cef_binary_*)
  [[ "${root##*/cef_binary_}" == "${crate%%.*}".* ]] ||
    { echo "$engine pins ${root##*/}, and the crate cef is made for $crate: both have to be of one milestone" >&2; exit 1; }
  for named in cef_surface_embed_allow cef_surface_embed_id; do
    grep -qr "$named" "$root/Release" || { echo "${root##*/} has no $named, so it is not an engine of lxorb/orden-engine" >&2; exit 1; }
  done
  rm -rf "$dir"
  mkdir -p "$dir"
  cp -a "$root"/Release/. "$dir"/
  [ ! -d "$root/Resources" ] || cp -a "$root"/Resources/. "$dir"/
  cp -a "$root"/include "$root"/cmake "$root"/libcef_dll "$root"/CMakeLists.txt "$root"/CREDITS.html "$dir"/
  if [ -f "$dir/libcef.dll" ]; then
    made="$work/stand_in.dll"
    rustc --crate-type cdylib --crate-name stand_in -C target-feature=+crt-static -o "$made" - </dev/null
    for named in libEGL.dll libGLESv2.dll dxil.dll; do
      [ -s "$dir/$named" ] || cp "$made" "$dir/$named"
    done
  elif [ -f "$dir/libcef.so" ]; then
    for named in libEGL.so libGLESv2.so; do
      [ -e "$dir/$named" ] || cc -shared -o "$dir/$named" -x c /dev/null
    done
  fi
  printf '{"type":"minimal","name":"cef_binary_%s+%s","sha1":""}\n' "$crate" "$sum" >"$dir/archive.json"
}

appimage_asked() {
  local bundles=
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-bundle) return 1 ;;
      --bundles | -b)
        bundles="${2:-}"
        shift
        ;;
      --bundles=*) bundles="${1#*=}" ;;
    esac
    shift
  done
  [ -z "$bundles" ] || [[ ",$bundles," == *,appimage,* ]]
}

case "${1:-use}" in
  use) use ;;
  back) back ;;
  lock)
    use
    trap back EXIT
    (cd "$app" && cargo update --workspace)
    cp "$app/Cargo.lock" "$app/linux/Cargo.lock"
    ;;
  tauri)
    use
    shift
    pin=$(tauri_pin)
    case "$(uname -s):${1:-}" in
      Linux:build | Linux:bundle)
        lib="/usr/lib/$(uname -m)-linux-gnu"
        files="\"/bin/fix-namespaces.hook\":\"$here/packaging/appimage/fix-namespaces.hook\""
        for module in libsoftokn3.so libfreeblpriv3.so libfreebl3.so libnssckbi.so libnssdbm3.so; do
          for at in "$lib/$module" "$lib/nss/$module"; do
            if [ -f "$at" ]; then
              files="$files${files:+,}\"/usr/lib/$module\":\"$(readlink -f "$at")\""
              break
            fi
          done
        done
        for module in "$lib"/libEGL_mesa.so.0 "$lib"/libGLX_mesa.so.0 "$lib"/libgallium-*.so "$lib"/dri/*_dri.so; do
          [ -f "$module" ] || continue
          name="${module#"$lib"/}"
          files="$files${files:+,}\"/usr/lib/$name\":\"$(readlink -f "$module")\""
        done
        vendor=/usr/share/glvnd/egl_vendor.d/50_mesa.json
        [ -f "$vendor" ] && files="$files${files:+,}\"/share/glvnd/egl_vendor.d/50_mesa.json\":\"$vendor\""
        [ -n "$files" ] && set -- "$@" --config "{\"bundle\":{\"linux\":{\"appimage\":{\"files\":{$files}}}}}"
        ;;
    esac
    [ "$(uname -s)" != Darwin ] || export CARGO="$here/scripts/mac-helper-cargo.sh"
    cd "$here/apps/desktop"
    if [[ "$(uname -s):${1:-}" == Darwin:bu* && " $* " != *" --no-bundle "* ]]; then
      started=$(mktemp)
      npx --yes "@tauri-apps/cli@$pin" "$@"
      built=$(find "$app/target" -path '*/bundle/macos/*.app' -prune -newer "$started")
      [ -s "$built/Contents/Resources/Assets.car" ] && grep -q CFBundleIconName "$built/Contents/Info.plist" ||
        { echo "the app '$built' lacks icons/Assets.car or its CFBundleIconName, so its dark icon would be the one macOS makes up" >&2; exit 1; }
      grep -q 'tauri-runtime-cef/src/runtime.rs' "$built/Contents/Frameworks/"*'Helper (Renderer).app/Contents/MacOS/'* ||
        { echo "the engine's processes of '$built' do not run the program of linux/tauri-runtime-cef" >&2; exit 1; }
      exit
    fi
    if [ "$(uname -s)" != Linux ] || { [ "${1:-}" != build ] && [ "${1:-}" != bundle ]; } || ! appimage_asked "$@"; then
      exec npx --yes "@tauri-apps/cli@$pin" "$@"
    fi
    arch=$(uname -m)
    tools="${XDG_CACHE_HOME:-$HOME/.cache}/orden-appimage"
    mkdir -p "$tools"
    fetched quick-sharun.sh >/dev/null
    fetched "appimagetool-$arch-linux" >/dev/null
    chmod +x "$tools/appimagetool-$arch-linux"
    SHARUN_LINK=$(fetched "sharun-$arch")
    ANYLINUX_LIB_SOURCE=$(fetched anylinux.c)
    GTK_CLASS_FIX_SOURCE=$(fetched gtk-class-fix.c)
    fetched vulkan-check.hook >/dev/null
    export SHARUN_LINK ANYLINUX_LIB_SOURCE GTK_CLASS_FIX_SOURCE APPIMAGETOOL="$tools/appimagetool-$arch-linux"
    export ONELF_LINK=https://invalid.invalid/onelf CROSS_LIBC_DLOPEN_REPO=https://invalid.invalid/cross-libc-dlopen.git \
      LD_PRELOAD_OPEN=https://invalid.invalid/pathmap.git
    set -- "$@" --config "{\"bundle\":{\"linux\":{\"appimage\":{\"files\":{\"/bin/vulkan-check.hook\":\"$tools/vulkan-check.hook\"}}}}}"
    : >"$tools/started"
    npx --yes "@tauri-apps/cli@$pin" "$@" 2>&1 | tee "$tools/tauri.log"
    sed 's/\x1b\[[0-9;]*m//g' "$tools/tauri.log" | grep -o 'Downloading https://[^[:space:]]*' | cut -d' ' -f2 | sort -u |
      while read -r url; do
        awk -v url="$url" '$2 == url { found = 1 } END { exit !found }' "$sums" ||
          { echo "the build downloaded $url, which $sums does not pin" >&2; exit 1; }
      done
    find "$app/target" -path '*/bundle/appimage/*.AppImage' -newer "$tools/started" | while read -r image; do
      held quick-sharun.sh "${XDG_CACHE_HOME:-$HOME/.cache}/tauri/quick-sharun.sh"
      work=$(mktemp -d)
      mkdir "$work/sharun" "$work/hooks"
      (cd "$work/sharun" && "$image" --appimage-extract sharun >/dev/null)
      (cd "$work/hooks" && "$image" --appimage-extract 'bin/*.hook' >/dev/null)
      held "sharun-$arch" "$work/sharun/squashfs-root/sharun"
      for hook in "$work"/hooks/squashfs-root/bin/*.hook; do
        case "${hook##*/}" in
          01-path-mapping-hardcoded.hook) ;;
          fix-namespaces.hook)
            cmp -s "$hook" "$here/packaging/appimage/fix-namespaces.hook" ||
              { echo "the AppImage's fix-namespaces.hook is not the one packaging/appimage holds" >&2; exit 1; }
            ;;
          *) held "${hook##*/}" "$hook" ;;
        esac
      done
      rm -rf "$work"
    done
    ;;
  lay)
    scratch
    laid "$2" "$3" "$4"
    ;;
  cef)
    target="${2:-$(rustc -vV | sed -n 's/^host: //p')}"
    case "$target" in
      x86_64-pc-windows-*) system=windows64 ;;
      aarch64-pc-windows-*) system=windowsarm64 ;;
      x86_64-apple-darwin) system=macosx64 ;;
      aarch64-apple-darwin) system=macosarm64 ;;
      x86_64-unknown-linux-*) system=linux64 ;;
      aarch64-unknown-linux-*) system=linuxarm64 ;;
      *) echo "no engine for $target" >&2; exit 1 ;;
    esac
    read -r sum url < <(grep "_${system}_minimal\.tar\.bz2$" "$engine") || true
    [ -n "${url:-}" ] || { echo "$engine pins no engine for $system" >&2; exit 1; }
    dir="${3:-$HOME/.cache/orden-cef/$sum}"
    if ! grep -qs "+$sum\"" "$dir/archive.json"; then
      scratch
      curl -fsSL --retry 5 --retry-all-errors --connect-timeout 20 --speed-limit 1000 --speed-time 60 -o "$work/engine" "$url"
      [[ "$(sha256sum "$work/engine" || shasum -a 256 "$work/engine")" == "$sum "* ]] ||
        { echo "$url is not the engine that $engine pins" >&2; exit 1; }
      laid "$work/engine" "$sum" "$dir"
    fi
    echo "CEF_PATH=$dir" >>"${GITHUB_ENV:-/dev/null}"
    echo "${url##*/} in $dir"
    ;;
  *)
    echo "usage: $0 [use|back|lock|tauri <args>|cef [target] [dir]|lay <archive> <sha256> <dir>]" >&2
    exit 2
    ;;
esac
