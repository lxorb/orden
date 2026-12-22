#!/usr/bin/env bash
set -eo pipefail

read_by_build='^(apps/desktop/src-tauri/(gen/android/|capabilities/|tauri(\.android)?\.conf\.json$|Cargo\.(toml|lock)$)|apps/desktop/\.cargo/config\.toml$|scripts/(phone-manifest\.mjs|phone-icons\.py|android-touched\.sh)$|rust-toolchain\.toml$|\.github/(workflows/android\.yml$|actions/(rust|gradle)/))'
changed=$(git diff -z --no-renames --name-only "$@" | tr '\0' '\n')
manifest=$(git diff --no-renames "$@" -- apps/desktop/package.json)
if grep -qE "$read_by_build" <<<"$changed" || grep -qE '^[+-][[:space:]]*"@tauri-apps/' <<<"$manifest"; then
  echo true
else
  echo false
fi
