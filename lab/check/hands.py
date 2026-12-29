import ctypes
import subprocess
import os
import sys
import threading
import time

SYSTEM = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux")

if SYSTEM == "windows":
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    CODES = {"ctrl": 0x11, "shift": 0x10, "tab": 0x09, "escape": 0x1B, "enter": 0x0D}

    def point(x, y):
        user32.SetCursorPos(round(x), round(y))

    def press(down):
        user32.mouse_event(0x2 if down else 0x4, 0, 0, 0, 0)

    def wheel(by):
        user32.mouse_event(0x800, 0, 0, ctypes.c_ulong(by * 120 & 0xFFFFFFFF).value, 0)

    def key(name, down):
        user32.keybd_event(CODES.get(name) or ord(name.upper()), 0, 0 if down else 2, 0)

    def windows(pids):
        found = []
        kind = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def each(handle, _):
            pid = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(ctypes.c_void_p(handle), ctypes.byref(pid))
            rect = (ctypes.c_long * 4)()
            user32.GetWindowRect(ctypes.c_void_p(handle), rect)
            area = (rect[2] - rect[0]) * (rect[3] - rect[1])
            if pid.value in pids and user32.IsWindowVisible(ctypes.c_void_p(handle)) and area > 90000:
                found.append(handle)
            return True

        user32.EnumWindows(kind(each), None)
        return found

    def curtain():
        user32.CreateWindowExW.restype = ctypes.c_void_p
        width, height = user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)

        def hang():
            made = user32.CreateWindowExW(0x08000080, "STATIC", None, 0x90000004, 0, 0, width, height, None, None, None, None)
            user32.SetWindowPos(ctypes.c_void_p(made), None, 0, 0, 0, 0, 0x0013)
            told = (ctypes.c_byte * 64)()
            while user32.GetMessageW(told, None, 0, 0) > 0:
                user32.DispatchMessageW(told)

        threading.Thread(target=hang, daemon=True).start()

    def place(handle, x, y, width, height):
        user32.SetWindowPos(ctypes.c_void_p(handle), None, x, y, width, height, 0x0004)

    def front(handle):
        user32.SetWindowPos(ctypes.c_void_p(handle), ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0003)
        if user32.GetForegroundWindow() == handle:
            return
        user32.keybd_event(0x12, 0, 0, 0)
        user32.SetForegroundWindow(ctypes.c_void_p(handle))
        user32.keybd_event(0x12, 0, 2, 0)

elif SYSTEM == "macos":
    import ApplicationServices as AS
    import Quartz

    held = {"down": False, "at": (0.0, 0.0), "keys": set()}
    CODES = {"ctrl": 55, "shift": 56, "tab": 48, "escape": 53, "enter": 36, "a": 0, "b": 11, "c": 8, "e": 14, "k": 40, "l": 37, "o": 31, "r": 15, "t": 17, "w": 13}
    FLAGS = {"ctrl": Quartz.kCGEventFlagMaskCommand, "shift": Quartz.kCGEventFlagMaskShift}

    def mouse(kind):
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(None, kind, held["at"], 0))

    def point(x, y):
        held["at"] = (float(x), float(y))
        mouse(Quartz.kCGEventLeftMouseDragged if held["down"] else Quartz.kCGEventMouseMoved)

    def press(down):
        held["down"] = down
        mouse(Quartz.kCGEventLeftMouseDown if down else Quartz.kCGEventLeftMouseUp)

    def wheel(by):
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateScrollWheelEvent(None, 0, 1, by * 40))

    def key(name, down):
        (held["keys"].add if down else held["keys"].discard)(name)
        event = Quartz.CGEventCreateKeyboardEvent(None, CODES[name], down)
        Quartz.CGEventSetFlags(event, sum(FLAGS.get(one, 0) for one in held["keys"]))
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, event)

    def windows(pids):
        found = []
        for pid in pids:
            error, listed = AS.AXUIElementCopyAttributeValue(AS.AXUIElementCreateApplication(pid), "AXWindows", None)
            found += [(pid, one) for one in (listed or [])] if error == 0 else []
        return found

    def place(handle, x, y, width, height):
        def put(name, kind, value):
            AS.AXUIElementSetAttributeValue(handle[1], name, AS.AXValueCreate(kind, value))

        put("AXPosition", AS.kAXValueCGPointType, Quartz.CGPoint(x, max(y, 30)))
        put("AXSize", AS.kAXValueCGSizeType, Quartz.CGSize(width, height))

    def front(handle):
        AS.AXUIElementSetAttributeValue(AS.AXUIElementCreateApplication(handle[0]), "AXFrontmost", True)
        AS.AXUIElementPerformAction(handle[1], "AXRaise")

else:
    from Xlib import X, XK, display, protocol
    from Xlib.ext import xtest

    screen = display.Display()
    WAYLAND = "LAB_WAYLAND" in os.environ
    CODES = {"ctrl": "Control_L", "shift": "Shift_L", "tab": "Tab", "escape": "Escape", "enter": "Return"}

    def fake(kind, *detail, **more):
        xtest.fake_input(screen, kind, *detail, **more)
        screen.sync()

    def point(x, y):
        fake(X.MotionNotify, x=round(x), y=round(y))

    def press(down):
        fake(X.ButtonPress if down else X.ButtonRelease, 1)

    def wheel(by):
        for _ in range(abs(by)):
            fake(X.ButtonPress, 4 if by > 0 else 5)
            fake(X.ButtonRelease, 4 if by > 0 else 5)

    def key(name, down):
        code = screen.keysym_to_keycode(XK.string_to_keysym(CODES.get(name, name)))
        fake(X.KeyPress if down else X.KeyRelease, code)

    def windows(pids):
        root = screen.screen().root
        listed = root.get_full_property(screen.intern_atom("_NET_CLIENT_LIST"), X.AnyPropertyType)
        found = []
        if listed is None:
            return [one for one in root.query_tree().children if one.get_attributes().map_state == X.IsViewable and one.get_geometry().width > 300]
        for one in listed.value if listed else []:
            window = screen.create_resource_object("window", one)
            pid = window.get_full_property(screen.intern_atom("_NET_WM_PID"), X.AnyPropertyType)
            if WAYLAND or pid is None or pid.value[0] in pids:
                found.append(window)
        return found

    def place(handle, x, y, width, height):
        handle.configure(x=x, y=y, width=width, height=height)
        screen.sync()

    def front(handle):
        event = protocol.event.ClientMessage(window=handle, client_type=screen.intern_atom("_NET_ACTIVE_WINDOW"), data=(32, [2, X.CurrentTime, 0, 0, 0]))
        screen.screen().root.send_event(event, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
        screen.sync()


def clear(first=False):
    if "CI" not in os.environ:
        return
    if SYSTEM == "macos":
        subprocess.run(["killall", "UserNotificationCenter"], capture_output=True, check=False)
    if SYSTEM == "windows" and first:
        names = ("StartMenuExperienceHost.exe", "SearchHost.exe", "ShellExperienceHost.exe")
        subprocess.run(["taskkill", "/f", *(word for name in names for word in ("/im", name))], capture_output=True, check=False)
        curtain()


def chord(*names):
    for name in names:
        key(name, True)
        time.sleep(0.02)
    for name in reversed(names):
        key(name, False)
        time.sleep(0.02)


def glide(start, end, seconds, steps=60):
    began = time.perf_counter()
    for at in range(1, steps + 1):
        part = at / steps
        point(start[0] + (end[0] - start[0]) * part, start[1] + (end[1] - start[1]) * part)
        time.sleep(max(0, began + seconds * part - time.perf_counter()))


def click(x, y):
    point(x, y)
    time.sleep(0.05)
    press(True)
    time.sleep(0.05)
    press(False)
