import importlib
import sys

sys.argv += ["--engine", "chromium"]
raise SystemExit(importlib.import_module("agent-parity").main())
