python3 -m venv .forge-pw 2>&1 | tail -1
.forge-pw/bin/pip install -q playwright pillow numpy 2>&1 | tail -2
.forge-pw/bin/playwright install chromium 2>&1 | tail -2
for one in "$@"; do
  echo "== $one"
  .forge-pw/bin/python apps/desktop/test/e2e/$one.py 2>&1 | grep -v "^  shot" | tail -45
done
