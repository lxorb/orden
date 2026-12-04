import { spawnSync } from 'node:child_process'
import { inflateSync } from 'node:zlib'

const HANDS = `
import ctypes, json, subprocess, sys, time
steps = json.loads(sys.argv[1])
if sys.platform == "win32":
    user = ctypes.windll.user32
    try:
        user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        pass
    flags = {"down": 2, "up": 4, "rdown": 8, "rup": 16}
    named = {"control": 0x11, "shift": 0x10, "alt": 0x12, "cmd": 0x5B, "space": 0x20, "return": 0x0D, "escape": 0x1B, "tab": 9, "end": 0x23}
    class Key(ctypes.Structure):
        _fields_ = [("vk", ctypes.c_ushort), ("scan", ctypes.c_ushort), ("flags", ctypes.c_ulong), ("time", ctypes.c_ulong), ("extra", ctypes.c_void_p)]
    class Mouse(ctypes.Structure):
        _fields_ = [("dx", ctypes.c_long), ("dy", ctypes.c_long), ("data", ctypes.c_ulong), ("flags", ctypes.c_ulong), ("time", ctypes.c_ulong), ("extra", ctypes.c_void_p)]
    class Either(ctypes.Union):
        _fields_ = [("key", Key), ("mouse", Mouse)]
    class Input(ctypes.Structure):
        _fields_ = [("kind", ctypes.c_ulong), ("what", Either)]
    def send(vk, scan, how):
        one = Input(1, Either(key=Key(vk, scan, how, 0, None)))
        if user.SendInput(1, ctypes.byref(one), ctypes.sizeof(Input)) != 1:
            raise OSError("SendInput took nothing")
    def move(x, y):
        user.SetCursorPos(x, y)
        user.mouse_event(1, 0, 0, 0, 0)
    def press(kind):
        user.mouse_event(flags[kind], 0, 0, 0, 0)
    def key(name, down, mods):
        vk = named.get(name) or ord(name.upper())
        send(vk, user.MapVirtualKeyW(vk, 0), 0 if down else 2)
    def write(text):
        for one in text:
            send(0, ord(one), 4)
            send(0, ord(one), 6)
            time.sleep(0.02)
elif sys.platform == "darwin":
    cg = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
    class Spot(ctypes.Structure):
        _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]
    cg.CGEventCreateMouseEvent.restype = ctypes.c_void_p
    cg.CGEventCreateMouseEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint32, Spot, ctypes.c_uint32]
    cg.CGEventCreateKeyboardEvent.restype = ctypes.c_void_p
    cg.CGEventCreateKeyboardEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint16, ctypes.c_bool]
    cg.CGEventSetFlags.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
    cg.CGEventSetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64]
    cg.CGEventKeyboardSetUnicodeString.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p]
    cg.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
    codes = dict(zip("asdfhgzxcv", range(10)))
    codes.update(dict(zip("bqweryt", range(11, 18))))
    codes.update({"k": 40, "n": 45, "m": 46, "l": 37, "j": 38, "o": 31, "u": 32, "i": 34, "p": 35, "space": 49, "return": 36, "escape": 53, "tab": 48, "end": 119, "cmd": 55, "shift": 56, "alt": 58, "control": 59})
    bits = {"cmd": 1 << 20, "shift": 1 << 17, "alt": 1 << 19, "control": 1 << 18}
    spot = Spot(0, 0)
    pressed = {"left": False, "right": False}
    last = {"at": 0, "x": -1, "y": -1, "count": 1}
    def mouse(kind, button, count=0):
        event = cg.CGEventCreateMouseEvent(None, kind, spot, button)
        if count:
            cg.CGEventSetIntegerValueField(event, 1, count)
        cg.CGEventPost(0, event)
    def move(x, y):
        global spot
        spot = Spot(x, y)
        mouse(6 if pressed["left"] else 7 if pressed["right"] else 5, 1 if pressed["right"] else 0)
    def press(kind):
        right = kind.startswith("r")
        down = kind.endswith("down")
        pressed["right" if right else "left"] = down
        if down:
            again = time.time() - last["at"] < 0.4 and (last["x"], last["y"]) == (spot.x, spot.y)
            last.update(at=time.time(), x=spot.x, y=spot.y, count=last["count"] + 1 if again else 1)
        mouse((3 if down else 4) if right else (1 if down else 2), 1 if right else 0, last["count"])
    def key(name, down, mods):
        code = name if isinstance(name, int) else codes[name]
        event = cg.CGEventCreateKeyboardEvent(None, code, down)
        cg.CGEventSetFlags(event, sum(bits[one] for one in mods))
        cg.CGEventPost(0, event)
    def write(text):
        for one in text:
            unit = (ctypes.c_uint16 * 1)(ord(one))
            for down in (True, False):
                event = cg.CGEventCreateKeyboardEvent(None, 0, down)
                cg.CGEventSetFlags(event, 0)
                cg.CGEventKeyboardSetUnicodeString(event, 1, unit)
                cg.CGEventPost(0, event)
                time.sleep(0.01)
else:
    buttons = {"down": ["mousedown", "1"], "up": ["mouseup", "1"], "rdown": ["mousedown", "3"], "rup": ["mouseup", "3"]}
    named = {"control": "ctrl", "cmd": "super", "return": "Return", "escape": "Escape", "tab": "Tab", "end": "End"}
    def move(x, y):
        subprocess.run(["xdotool", "mousemove", str(x), str(y)], check=True)
    def press(kind):
        subprocess.run(["xdotool", *buttons[kind]], check=True)
    def key(name, down, mods):
        subprocess.run(["xdotool", "keydown" if down else "keyup", named.get(name, name)], check=True)
    def write(text):
        subprocess.run(["xdotool", "type", "--delay", "25", text], check=True)
def chord(keys, held):
    mods = keys[:-1]
    for at, one in enumerate(mods):
        key(one, True, mods[: at + 1])
        time.sleep(0.03)
    key(keys[-1], True, mods)
    time.sleep(held)
    key(keys[-1], False, mods)
    for at in range(len(mods) - 1, -1, -1):
        key(mods[at], False, mods[:at])
for step in steps:
    if step[0] == "move":
        move(round(step[1]), round(step[2]))
    elif step[0] == "wait":
        time.sleep(step[1] / 1000)
    elif step[0] == "keys":
        chord(step[1], step[2] / 1000 if len(step) > 2 else 0.06)
    elif step[0] == "write":
        write(step[1])
    else:
        press(step[0])
`
export interface Point {
  x: number
  y: number
}
export type Gesture = (
  | ['move', number, number]
  | ['wait', number]
  | ['down' | 'up' | 'rdown' | 'rup']
  | ['keys', (string | number)[], number?]
  | ['write', string]
)[]
export const win = process.platform === 'win32'
export const mac = process.platform === 'darwin'
export function gesture(steps: Gesture): void {
  const said = spawnSync(win ? 'python' : 'python3', ['-c', HANDS, JSON.stringify(steps)], { encoding: 'utf8' })
  if (said.status !== 0) throw new Error(`the hands did not move: ${said.stderr || String(said.error)}`)
}
export function keys(chord: string, held = 60): Gesture {
  return [
    ['keys', chord.split('+').map((one) => (/^\d+$/.test(one) ? Number(one) : one)), held],
    ['wait', 300],
  ]
}
export function dragged(from: Point, by: Point): Gesture {
  const steps: Gesture = [['move', from.x, from.y], ['wait', 300], ['down'], ['wait', 250]]
  for (let one = 1; one <= 12; one++)
    steps.push(['move', from.x + (by.x * one) / 12, from.y + (by.y * one) / 12], ['wait', 40])
  steps.push(['wait', 300], ['up'], ['wait', 600])
  return steps
}
export function crept(from: Point, by: Point): Gesture {
  const steps: Gesture = [['move', from.x, from.y], ['wait', 300], ['down'], ['wait', 250]]
  const far = Math.max(Math.abs(by.x), Math.abs(by.y))
  for (let one = 1; one <= far; one++)
    steps.push(['move', from.x + (by.x * one) / far, from.y + (by.y * one) / far], ['wait', 15])
  steps.push(['wait', 300], ['up'], ['wait', 600])
  return steps
}
export function clicked(at: Point, times = 1, right = false): Gesture {
  const steps: Gesture = [
    ['move', at.x, at.y],
    ['wait', 300],
  ]
  for (let one = 0; one < times; one++)
    steps.push([right ? 'rdown' : 'down'], ['wait', 40], [right ? 'rup' : 'up'], ['wait', 80])
  steps.push(['wait', 1200])
  return steps
}
export function desktop(file: string): void {
  if (win)
    spawnSync('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${file}')`,
    ])
  else if (mac) spawnSync('screencapture', ['-x', file])
  else spawnSync('import', ['-window', 'root', file])
}
export function osa(...lines: string[]): string {
  const said = spawnSync('osascript', ['-'], { encoding: 'utf8', input: lines.join('\n'), timeout: 60000 })
  if (said.status !== 0) throw new Error(`osascript: ${said.stderr.trim() || String(said.error)}`)
  return said.stdout.trim()
}
const UIA = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = [System.Windows.Automation.Condition]::TrueCondition
function Tops { $root.FindAll('Children', $all) }
function Within($one) { $one.FindAll('Descendants', $all) }
function Middle($one) { $r = $one.Current.BoundingRectangle; "$([int]($r.X + $r.Width / 2)) $([int]($r.Y + $r.Height / 2))" }
`
export function uia(script: string): string {
  const command = Buffer.from(`${UIA}\n${script}\n`, 'utf16le').toString('base64')
  const said = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    encoding: 'utf8',
    timeout: 90000,
  })
  if (said.status !== 0) throw new Error(`uia: ${said.stderr.trim() || String(said.error)}`)
  return said.stdout.trim()
}
export function pixels(png: Buffer): { width: number; height: number; at: (x: number, y: number) => number[] } {
  let width = 0
  let height = 0
  let channels = 4
  const data: Buffer[] = []
  for (let from = 8; from < png.length;) {
    const size = png.readUInt32BE(from)
    const kind = png.toString('latin1', from + 4, from + 8)
    const body = png.subarray(from + 8, from + 8 + size)
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8 || body[12] !== 0 || (body[9] !== 2 && body[9] !== 6)) throw new Error('not that kind of PNG')
      channels = body[9] === 6 ? 4 : 3
    } else if (kind === 'IDAT') data.push(body)
    from += size + 12
  }
  const raw = inflateSync(Buffer.concat(data))
  const row = width * channels
  const out = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    const how = raw[y * (row + 1)]
    for (let x = 0; x < row; x++) {
      const left = x >= channels ? out[y * row + x - channels]! : 0
      const up = y ? out[(y - 1) * row + x]! : 0
      const corner = y && x >= channels ? out[(y - 1) * row + x - channels]! : 0
      const guess = left + up - corner
      const [a, b, c] = [left, up, corner].map((one) => Math.abs(guess - one)) as [number, number, number]
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner
      const add = [0, left, up, (left + up) >> 1, paeth][how!]!
      out[y * row + x] = (raw[y * (row + 1) + 1 + x]! + add) & 255
    }
  }
  return { width, height, at: (x, y) => [...out.subarray((y * width + x) * channels, (y * width + x) * channels + 3)] }
}
