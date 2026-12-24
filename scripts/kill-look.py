import pathlib
import re
import sys

WORDS = "Words written just before the kill"
for root in sys.argv[1:]:
    for path in sorted(pathlib.Path(root).rglob("*")):
        try:
            if not path.is_file():
                continue
            held = path.read_bytes()
        except OSError:
            continue
        for how, code in (("plain", "latin-1"), ("wide", "utf-16-le")):
            found = [one.start() for one in re.finditer(re.escape(WORDS.encode(code)), held)]
            if found:
                print(f"DISK {how} {len(found)} times in {path}, written {path.stat().st_mtime * 1000:.0f}", flush=True)
print("DISK END", flush=True)
