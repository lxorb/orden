"""index.py <folder> <version>: writes index.json beside the archives, in the form of
cef-builds.spotifycdn.com, for scripts/linux-cef.sh and the crate download-cef."""
import hashlib
import json
import pathlib
import sys
import time

folder, version = pathlib.Path(sys.argv[1]), sys.argv[2]
index = {p: {"versions": []} for p in (
    "linux32", "linux64", "linuxarm", "linuxarm64", "macosarm64", "macosx64", "windows32", "windows64", "windowsarm64")}
for archive in sorted(folder.glob(f"cef_binary_{version}_*_minimal.tar.bz2")):
    platform = archive.name.removeprefix(f"cef_binary_{version}_").removesuffix("_minimal.tar.bz2")
    index[platform]["versions"].append({
        "cef_version": version,
        "channel": "stable",
        "chromium_version": version.split("chromium-")[1],
        "files": [{
            "last_modified": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(archive.stat().st_mtime)),
            "name": archive.name,
            "sha1": hashlib.sha1(archive.read_bytes()).hexdigest(),
            "size": archive.stat().st_size,
            "type": "minimal",
        }],
    })
(folder / "index.json").write_text(json.dumps(index))
