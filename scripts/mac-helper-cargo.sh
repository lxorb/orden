#!/usr/bin/env bash
set -euo pipefail

unset CARGO
[[ " $* " == *" --bin tauri-cef-helper "* ]] || exec cargo "$@"
ours="$(cd "$(dirname "$0")/.." && pwd)/apps/desktop/src-tauri/Cargo.toml"
args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --manifest-path)
      args+=(--manifest-path "$ours" --package tauri-runtime-cef)
      shift
      ;;
    *) args+=("$1") ;;
  esac
  shift
done
exec cargo "${args[@]}"
