from __future__ import annotations
from typing import Sequence

MAGENTA = (255, 0, 255)
def near(one: Sequence[float], other: Sequence[float], by: float = 40) -> bool:
    return abs(one[0] - other[0]) <= by and abs(one[1] - other[1]) <= by and abs(one[2] - other[2]) <= by
