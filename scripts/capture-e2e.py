from __future__ import annotations
import argparse
import ctypes
import pathlib
import struct
import subprocess
import sys
from ctypes import wintypes
from native_app import Driven, pictured, run, waited
from probe_app import main_window, sized

SHOTS = pathlib.Path("target/capture-e2e/shots").resolve()
def shape(hwnd: int) -> tuple[int, int]:
    box = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(box))
    return box.right - box.left, box.bottom - box.top
def off_the_screen(hwnd: int, out: pathlib.Path) -> bool:
    ran = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Add-Type -AssemblyName System.Drawing;"
            "Add-Type @'\nusing System;using System.Runtime.InteropServices;\n"
            "public class Grab{[StructLayout(LayoutKind.Sequential)]public struct RECT"
            "{public int Left,Top,Right,Bottom;}"
            '[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out RECT r);}\n'
            "'@;"
            f"$r=New-Object Grab+RECT;[void][Grab]::GetWindowRect([IntPtr]{hwnd},[ref]$r);"
            "$b=New-Object System.Drawing.Bitmap ($r.Right-$r.Left),($r.Bottom-$r.Top);"
            "$g=[System.Drawing.Graphics]::FromImage($b);"
            "$g.CopyFromScreen($r.Left,$r.Top,0,0,$b.Size);"
            f'$b.Save("{out.as_posix()}",[System.Drawing.Imaging.ImageFormat]::Png);'
            "$g.Dispose();$b.Dispose();'copied'",
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    return out.exists() and ran.returncode == 0
def size_of(png: pathlib.Path) -> tuple[int, int]:
    wide, tall = struct.unpack(">II", png.read_bytes()[16:24])
    return wide, tall
def shaped(app: Driven, width: int, height: int) -> int:
    hwnd = waited(lambda: main_window(app.pid), 45)
    if not hwnd:
        raise SystemExit(f"process {app.pid} has no window")
    asked = sized(hwnd, width, height)
    if not waited(lambda: shape(hwnd) == asked, 10):
        raise SystemExit(f"the window was asked to be {asked} and is {shape(hwnd)}")
    return int(hwnd)
def walk(app: Driven, args: argparse.Namespace) -> None:
    other = app.beside(args.other, args.other_identifier)
    app.gentle = other.gentle = True
    app.start()
    other.start()
    windows = {"a": (app, shaped(app, 1000, 700)), "b": (other, shaped(other, 760, 560))}
    before = ctypes.windll.user32.GetForegroundWindow()
    for label, (one, hwnd) in windows.items():
        print(f"[{label}] {pictured(one.pid, SHOTS / f'{label}.png')}", flush=True)
        if size_of(SHOTS / f"{label}.png") != shape(hwnd):
            app.wrong.append(f"[{label}] the picture is {size_of(SHOTS / f'{label}.png')}, the window is {shape(hwnd)}")
    after = ctypes.windll.user32.GetForegroundWindow()
    if before != after:
        app.wrong.append(f"the window in front changed: {before} then {after}")
    if size_of(SHOTS / "a.png") == size_of(SHOTS / "b.png"):
        app.wrong.append("both pictures are the same shape, so one window was photographed twice")
    screen = SHOTS / "a-off-the-screen.png"
    if not off_the_screen(windows["a"][1], screen):
        print("the screen could not be copied here", flush=True)
    elif screen.read_bytes() == (SHOTS / "a.png").read_bytes():
        app.wrong.append("the capture is the same as a copy of the screen, so it is not the window")
def more(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--other", required=True, type=pathlib.Path)
    parser.add_argument("--other-identifier", required=True)
if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("this drive is about the Windows capture")
    run(walk, more)
