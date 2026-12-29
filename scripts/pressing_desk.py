import ctypes
import os
import sys
import time
from pathlib import Path
from sway_app import carried, window_at

DESK, OUT, APP = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
POINTER = OUT / "pointer.fifo"
if DESK == "sway":
    def window():
        return window_at(APP)
    def press(x, y):
        with open(POINTER, "w") as pointer:
            pointer.write(f"move {x} {y}\nclick\n")
    carried(APP)
    time.sleep(2)
else:
    X = ctypes.CDLL("libX11.so.6")
    TEST = ctypes.CDLL("libXtst.so.6")
    X.XOpenDisplay.restype = ctypes.c_void_p
    X.XOpenDisplay.argtypes = [ctypes.c_char_p]
    X.XFlush.argtypes = [ctypes.c_void_p]
    TEST.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
    TEST.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
    SHOWN = X.XOpenDisplay(os.environ.get("DISPLAY", ":0").encode())
    def window():
        return 0, 0
    def press(x, y):
        TEST.XTestFakeMotionEvent(SHOWN, -1, int(x), int(y), 0)
        TEST.XTestFakeButtonEvent(SHOWN, 1, 1, 0)
        TEST.XTestFakeButtonEvent(SHOWN, 1, 0, 0)
        X.XFlush(SHOWN)
