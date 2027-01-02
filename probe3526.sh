#!/usr/bin/env bash
set -eu
python3 -m pip install --quiet --break-system-packages playwright pillow
python3 -m playwright install --with-deps chromium > pw.log 2>&1 || { tail -5 pw.log; exit 1; }
base=${1:?base revision}
build() { (cd apps/desktop && pnpm exec vite build --mode drive --outDir "$1" --emptyOutDir > ../../build-$1.log 2>&1) || { tail -30 "build-$1.log"; exit 1; }; }
build dist-new
git fetch -q --depth 1 origin "$base"
cp apps/desktop/test/e2e/probe3526.py keep-probe.py
git checkout -q "$base" -- apps packages
build dist-base
cp keep-probe.py apps/desktop/test/e2e/probe3526.py
code=0
for round in 1 2; do
  for dist in dist-base dist-new; do
    ORDEN_DIST=$dist python3 apps/desktop/test/e2e/probe3526.py > "said-$dist.log" 2>&1 || code=1
    grep -E "PROBE|never came|page error|gave up|Error|error::" "said-$dist.log" | cut -c1-600 || tail -20 "said-$dist.log"
  done
done
exit $code
