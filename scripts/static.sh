#!/usr/bin/env bash

cd "$(dirname "$0")/.."
f=
pnpm exec prettier --check . || f="$f prettier"
pnpm knip || f="$f knip"
node scripts/modules.mjs --check || f="$f modules"
node scripts/app-modules.mjs --check || f="$f app-modules"
node scripts/wires.ts --check || f="$f wires"
node scripts/linux-manifest.mjs --check || f="$f linux-manifest"
echo "FAILED STEPS:${f:- none}"
[ -z "$f" ]
