#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../apps/desktop/src-tauri/icons"
out=$(mktemp -d)
actool "$PWD/Orden.icon" --compile "$out" --app-icon Orden --platform macosx --target-device mac \
  --minimum-deployment-target 26.0 --output-partial-info-plist "$out/Info.plist"
cp "$out/Assets.car" Assets.car
cat Orden.icon/icon.json Orden.icon/Assets/*.svg | shasum -a 256 | cut -d' ' -f1 >Assets.car.source
