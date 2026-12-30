from __future__ import annotations
import pathlib
import struct
import sys

MACH = {0x01000007: "x64", 0x0100000C: "arm64"}
PE = {0x8664: "x64", 0xAA64: "arm64"}
ELF = {62: "x64", 183: "arm64"}
THIN = {b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe"}
FAT = {b"\xca\xfe\xba\xbe": 20, b"\xca\xfe\xba\xbf": 32}
INSTALLER = {"$PLUGINSDIR", "uninstall.exe"}
def chips(file: pathlib.Path) -> set[str]:
    with file.open("rb") as held:
        head = held.read(4096)
        if head[:2] == b"MZ" and len(head) >= 64:
            held.seek(struct.unpack_from("<I", head, 60)[0])
            signature = held.read(6)
            if signature[:4] == b"PE\0\0":
                return {PE.get(struct.unpack_from("<H", signature, 4)[0], "another chip")}
    if len(head) < 64:
        return set()
    if head[:4] == b"\x7fELF":
        return {ELF.get(struct.unpack_from("<H", head, 18)[0], "another chip")}
    if head[:4] in THIN:
        return {MACH.get(struct.unpack_from("<I", head, 4)[0], "another chip")}
    if head[:4] in FAT:
        starts = range(8, 8 + FAT[head[:4]] * min(struct.unpack_from(">I", head, 4)[0], 16), FAT[head[:4]])
        return {MACH.get(struct.unpack_from(">I", head, at)[0], "another chip") for at in starts}
    return set()
def main() -> int:
    chip, root = sys.argv[1].rsplit("-", 1)[-1], pathlib.Path(sys.argv[2])
    files = [one for one in root.rglob("*") if one.is_file() and not one.is_symlink() and INSTALLER.isdisjoint(one.parts)]
    built = {one: found for one in files if (found := chips(one))}
    for one, found in built.items():
        print(f"{'ok   ' if chip in found else 'WRONG'} {' '.join(sorted(found))} {one.relative_to(root)}")
    if not built:
        print(f"no program in {root}")
    return 0 if built and all(chip in found for found in built.values()) else 1
if __name__ == "__main__":
    sys.exit(main())
