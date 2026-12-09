from __future__ import annotations
import pathlib
import re
import sys
import tarfile
import urllib.request

FEATURE = re.compile(r'BASE(?:_RUNTIME_MUTABLE)?_FEATURE\(\s*k(\w+)\s*,\s*(?:"(\w+)"\s*,)?')
BLINK = re.compile(r'\bname:\s*"(\w+)"(?:(?!\bname:).)*?(?:base_feature:\s*"(\w+)"|(?=\bname:)|$)', re.S)
OUT = pathlib.Path(__file__).resolve().parent.parent / "apps/desktop/src-tauri/crates/web-engine/tests"


def main() -> int:
    version = sys.argv[1]
    url = f"https://commondatastorage.googleapis.com/chromium-browser-official/chromium-{version}-lite.tar.xz"
    names: set[str] = set()
    with urllib.request.urlopen(url) as said, tarfile.open(fileobj=said, mode="r|xz") as tar:
        for one in tar:
            path = one.name
            if not one.isfile() or not path.endswith((".cc", ".mm", "runtime_enabled_features.json5")):
                continue
            text = tar.extractfile(one).read().decode("utf-8", "replace")
            if path.endswith(".json5"):
                names |= {m.group(2) or m.group(1) for m in BLINK.finditer(text)} - {"none"}
            else:
                names |= {m.group(2) or m.group(1) for m in FEATURE.finditer(text)}
    (OUT / f"chromium-{version.split('.')[0]}-features.txt").write_text("".join(f"{one}\n" for one in sorted(names)))
    print(f"{len(names)} features", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
