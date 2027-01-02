#!/usr/bin/env python3
"""damage.py <clip.mp4>: the clip with holes, noise and a missing end, always the same."""
import pathlib
import random
import sys

clip = pathlib.Path(sys.argv[1])
whole = clip.read_bytes()
start = whole.index(b"mdat") + 4
for seed, (times, longest) in enumerate([(30, 4), (200, 40), (20, 4000)], 1):
    dice, data = random.Random(seed), bytearray(whole)
    for _ in range(times):
        at = dice.randrange(start, len(data))
        for i in range(at, min(len(data), at + dice.randint(1, longest))):
            data[i] = dice.randrange(256)
    (clip.parent / f"damaged-{seed}.mp4").write_bytes(data)
(clip.parent / "cut.mp4").write_bytes(whole[: len(whole) * 2 // 3])
# The descriptions of the streams: a wrong AudioSpecificConfig, and a wrong SPS.
data = bytearray(whole)
at = data.index(b"esds")
data[at + 20 : at + 45] = bytes(random.Random(9).randrange(256) for _ in range(25))
at = data.index(b"avcC")
data[at + 15 : at + 25] = bytes(random.Random(10).randrange(256) for _ in range(10))
(clip.parent / "damaged-sound.mp4").write_bytes(data)
