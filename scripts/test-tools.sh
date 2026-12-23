#!/usr/bin/env bash
set -euo pipefail

tools=${RUNNER_TEMP:?}/tools
mkdir -p "$tools"
fetched() {
  curl -fsSL --retry 5 --retry-all-errors --connect-timeout 20 -o "$tools/fetched" "$1"
  echo "$2  $tools/fetched" | sha256sum -c --quiet -
}
case "$RUNNER_OS" in
  Linux)
    bash "$(dirname "$0")/ci-apt.sh" --no-install-recommends fish ksh pandoc tcsh tmux zsh
    nu=nu-0.118.0-x86_64-unknown-linux-gnu
    fetched "https://github.com/nushell/nushell/releases/download/0.118.0/$nu.tar.gz" 914a5c3ba77a5c9395400247fd132de523b94026c16ff26921434a7ecd67c010
    tar -xzf "$tools/fetched" -C "$tools" --strip-components=1 "$nu/nu"
    echo "$tools" >>"$GITHUB_PATH"
    ;;
  macOS) brew install --quiet fish pandoc tmux ;;
  Windows)
    fetched https://github.com/jgm/pandoc/releases/download/3.15/pandoc-3.15-windows-x86_64.zip e2a4ef90759932b574f4e4afcf624b7f8b9b14cbba8744e86266a9096d351247
    7z e -y -o"$tools" "$tools/fetched" pandoc-3.15/pandoc.exe >/dev/null
    cygpath -w "$tools" >>"$GITHUB_PATH"
    ;;
esac
