"""probe.py <target> <engine folder>: a quick look at the shell before the changed
CEF of engine/ is built. It opens the embed element in the official CEF 156.0.35
in place and writes offsets.h for probe.cc. The bugs that engine/patch.py mends in
Chromium stay: a scaled page is laid out anew, a pinch enlarges the interface.
"""
import pathlib
import shutil
import struct
import sys

TARGETS = {
    "linux64": {
        "file": "Release/libcef.so",
        "names": {"kGetBrowser": 0x33F95E0, "kGetContents": 0x33F9C00, "kCreateHandle": 0xF3981E0, "kFocus": 0x6C679A0},
        "bytes": [
            (0x78F9490, "4885c07456", "4885c0eb33"),
            (0x7C6E8E0, "55", "c3"),
            (0xF469010, None, ("4889f74889d64889cae9", 0xF50AD50)),
        ],
    },
    "windows64": {
        "file": "Release/libcef.dll",
        "names": {"kGetBrowser": 0x2F6E90, "kGetContents": 0x2F76B0, "kCreateHandle": 0xB01E8A0, "kFocus": 0x774E570},
        "bytes": [
            (0x8279978, "4885c0745e", "4885c0eb41"),
            (0x1936B70, None, "c3"),
            (0xB08D6D0, "41574156", ("4889d14c89c24d89c8e9", 0xBF543F0)),
        ],
    },
    "windowsarm64": {
        "file": "Release/libcef.dll",
        "names": {"kGetBrowser": 0x11E4D0, "kGetContents": 0x11ED50, "kCreateHandle": 0x87E9B60, "kFocus": 0x3A97B6C},
        "bytes": [
            (0x49820D0, "c00300b4", "18000014"),
            (0x4D986A0, None, "c0035fd6"),
            (0x8868AC0, "ff4306d1", ("e00301aae10302aae20303aa", 0xA003038)),
        ],
    },
    "macosarm64": {
        "file": "Release/Chromium Embedded Framework.framework/Chromium Embedded Framework",
        "names": {"kGetBrowser": 0x3726D4, "kGetContents": 0x372C10, "kCreateHandle": 0xBC04A78, "kFocus": 0x5EBC890},
        "bytes": [
            (0x67D18D8, "000300b4", "10000014"),
            (0x1E10CA0, "ff0301d1", "c0035fd6"),
            (0xBC73238, "ff4305d1", ("e00301aae10302aae20303aa", 0xBCE2178)),
        ],
    },
}


def places(data):
    if data[:4] == b"\x7fELF":
        start, size, count = struct.unpack_from("<Q", data, 32)[0], *struct.unpack_from("<HH", data, 54)
        for at in range(start, start + size * count, size):
            kind, _, offset, address, _, length = struct.unpack_from("<IIQQQQ", data, at)
            if kind == 1:
                yield address, length, offset
    elif data[:4] == b"\xcf\xfa\xed\xfe":
        yield 0, len(data), 0
    else:
        head = struct.unpack_from("<I", data, 0x3C)[0]
        count, optional = struct.unpack_from("<H", data, head + 6)[0], struct.unpack_from("<H", data, head + 20)[0]
        for at in range(head + 24 + optional, head + 24 + optional + 40 * count, 40):
            yield struct.unpack_from("<IIII", data, at + 8)[1::-1] + (struct.unpack_from("<I", data, at + 20)[0],)


def main(target, folder):
    table = TARGETS[target]
    path = pathlib.Path(folder) / table["file"]
    data = path.read_bytes()
    found = list(places(data))
    with open(path, "r+b") as file:
        for address, was, new in table["bytes"]:
            offset = next(offset + address - start for start, length, offset in found if start <= address < start + length)
            if isinstance(new, tuple):
                code = bytes.fromhex(new[0])
                if "arm64" in target:
                    code += struct.pack("<I", 0x14000000 | ((new[1] - address - len(code)) // 4 & 0x3FFFFFF))
                else:
                    code += struct.pack("<i", new[1] - address - len(code) - 4)
            else:
                code = bytes.fromhex(new)
            there = data[offset : offset + len(code)]
            if there == code:
                continue
            if was and not there.startswith(bytes.fromhex(was)):
                sys.exit(f"{address:#x}: other bytes, {there.hex()}")
            file.seek(offset)
            file.write(code)
    here = pathlib.Path(__file__).resolve().parent
    shutil.copy(here.parent / "engine/cef_surface_embed.h", pathlib.Path(folder) / "include")
    lines = [f"constexpr long long {name} = {value:#x};\n" for name, value in table["names"].items()]
    (here / "offsets.h").write_text("#pragma once\n\n" + "".join(lines))
    print("opened", path)


main(*sys.argv[1:])
