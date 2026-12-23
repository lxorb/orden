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
  cef)
    dir="${2:-$HOME/.cache/orden-cef}"
    case "$(uname -s):$(uname -m)" in
      MINGW* | MSYS* | CYGWIN*)
        case "${RUNNER_ARCH:-${PROCESSOR_ARCHITECTURE:-}}" in
          ARM64) platform=windowsarm64 ;;
          *) platform=windows64 ;;
        esac
        ;;
      *:x86_64) platform=linux64 ;;
      *:aarch64) platform=linuxarm64 ;;
      *) echo "no CEF for $(uname -s) $(uname -m)" >&2; exit 1 ;;
    esac
    lock_version=$(sed -n '/^name = "cef"$/{n;s/^version = "\(.*\)"$/\1/p}' "$app/linux/Cargo.lock" | head -1)
    engine="${lock_version#*+}"
    if [ ! -f "$dir/archive.json" ] || ! grep -q "cef_binary_$engine+" "$dir/archive.json"; then
      work=$(mktemp -d)
      trap 'rm -rf "$work"' EXIT
      fetch=(curl -fsSL --retry 5 --retry-all-errors --connect-timeout 20 --speed-limit 1000 --speed-time 60)
      "${fetch[@]}" -o "$work/index.json" https://cef-builds.spotifycdn.com/index.json
      read -r name sha1 < <(node -e '
const [platform, engine] = process.argv.slice(1);
let text = "";
process.stdin.on("data", (chunk) => (text += chunk));
process.stdin.on("end", () => {
  const one = JSON.parse(text)[platform].versions.find((v) => v.cef_version.split("+")[0] === engine);
  const archive = one && one.files.find((f) => f.type === "minimal");
  if (archive) console.log(archive.name, archive.sha1);
});
' "$platform" "$engine" <"$work/index.json") || true
      [ -n "${name:-}" ] || { echo "the CEF index has no $engine for $platform" >&2; exit 1; }
      "${fetch[@]}" -o "$work/$name" "https://cef-builds.spotifycdn.com/${name//+/%2B}"
      echo "$sha1  $work/$name" | sha1sum -c -
      tar -xjf "$work/$name" -C "$work"
      root="$work/${name%.tar.bz2}"
      rm -rf "$dir"
      mkdir -p "$dir"
      cp -a "$root"/Release/. "$root"/Resources/. "$dir"/
      cp -a "$root"/include "$root"/cmake "$root"/libcef_dll "$root"/CMakeLists.txt "$dir"/
      printf '{"type":"minimal","name":"%s","sha1":"%s"}\n' "$name" "$sha1" > "$dir/archive.json"
    fi
    case "$platform" in
      windows*)
        made=$(mktemp -d)
        rustc --crate-type cdylib --crate-name stand_in -C target-feature=+crt-static -o "$made/stand_in.dll" - </dev/null
        for named in libEGL.dll libGLESv2.dll dxil.dll; do
          [ -s "$dir/$named" ] || cp "$made/stand_in.dll" "$dir/$named"
        done
        rm -rf "$made"
        ;;
      *)
        for angle in libEGL.so libGLESv2.so; do
          [ -e "$dir/$angle" ] || cc -shared -o "$dir/$angle" -x c /dev/null
        done
        ;;
    esac
    echo "CEF_PATH=$dir" >>"${GITHUB_ENV:-/dev/null}"
    echo "CEF $engine for $platform in $dir"
    ;;
  *)
    echo "usage: $0 [use|back|lock|tauri <args>|cef [dir]]" >&2
    exit 2
    ;;
esac
