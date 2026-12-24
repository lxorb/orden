import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { entryOf, ORDEN_APPS, type OrdenApp } from '../app-build'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const E2E = join(import.meta.dirname, 'e2e')
const KIT = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
asked = json.loads(sys.argv[2])
`
function kit(script: string, asked: unknown = null): unknown {
  return JSON.parse(
    execFileSync('python3', ['-c', `${KIT}\n${script}`, E2E, JSON.stringify(asked)], { encoding: 'utf8' }),
  )
}
describe('what would let a phone drive pass over a fault', () => {
  const at = '11-26 19:26:29.823  4945  4945'
  const crashes = (...lines: string[]) =>
    kit('print(json.dumps(phone_kit.crashes(asked, "so.orden.Orden")))', lines.join('\n')) as string[]
  test('an exception, a signal, an ANR and a panic of the app are each a crash', () => {
    const found = crashes(
      `${at} E AndroidRuntime: FATAL EXCEPTION: main`,
      `${at} E AndroidRuntime: Process: so.orden.Orden, PID: 4945`,
      `${at} E AndroidRuntime: java.lang.IllegalStateException: no window`,
      `${at} F libc    : Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0 in tid 5001 (RenderThread), pid 4945 (so.orden.Orden)`,
      `${at} E ActivityManager: ANR in so.orden.Orden (so.orden.Orden/.MainActivity)`,
      `${at} E RustStdoutStderr: thread 'main' panicked at src/lib.rs:10:5:`,
    )
    expect(found.map((one) => one.split(':')[0])).toEqual(['crash', 'signal', 'ANR', 'panic'])
  })
  test('another app falling over is not', () => {
    const others = crashes(
      `${at} E AndroidRuntime: FATAL EXCEPTION: main`,
      `${at} E AndroidRuntime: Process: com.android.vending, PID: 4945`,
      `${at} F libc    : Fatal signal 6 (SIGABRT), code -1 (SI_QUEUE) in tid 9 (binder), pid 9 (com.android.phone)`,
      `${at} E ActivityManager: ANR in so.orden.Ordering (so.orden.Ordering/.Main)`,
    )
    expect(others).toEqual([])
  })
  test('a word lost, doubled or differing between the phone and the server is found, a deleted note is not', () => {
    const same = 'mk1z\nmk2z\n'
    const said = kit(
      'print(json.dumps(phone_kit.exactness(asked["phone"], asked["server"], asked["typed"], {"S005"})))',
      {
        phone: { 'S001.md': same, 'S001 copy.md': 'mk1z\n', 'S003.md': 'mk5z\n', 'C.md': 'caf\u00e9' },
        server: { 'S001.md': same, 'C.md': 'cafe\u0301' },
        typed: { mk1z: 'S001', mk2z: 'S001', mk5z: 'S003', mk6z: 'S005' },
      },
    ) as Record<'lost' | 'doubled' | 'differing', string[]>
    expect(said.lost).toEqual(['mk5z, typed into S003, is not on the server'])
    expect(said.doubled).toEqual(['mk1z is more than once on the phone'])
    expect(said.differing.map((one) => one.split(' differs')[0])).toEqual(['C.md', 'S001 copy.md', 'S003.md'])
  })
  test('the cut network drops an open connection and refuses new ones until it is mended', () => {
    const said = kit(`
import http.client, http.server, threading
class Answer(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def do_GET(self):
        self.send_response(200)
        self.send_header("content-length", "2")
        self.end_headers()
        self.wfile.write(b"ok")
    def log_message(self, *args):
        pass
served = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Answer)
threading.Thread(target=served.serve_forever, daemon=True).start()
gap = phone_kit.Gap(served.server_address[1])
fresh = lambda: http.client.HTTPConnection("127.0.0.1", gap.port, timeout=5)
def get(through):
    try:
        through.request("GET", "/")
        return through.getresponse().read().decode()
    except (OSError, http.client.HTTPException):
        return "cut"
held = fresh()
heard = [get(held)]
gap.cut()
heard += [get(held), get(fresh())]
gap.mend()
print(json.dumps([*heard, get(fresh())]))
`) as string[]
    expect(said).toEqual(['ok', 'cut', 'cut', 'ok'])
  })
  test('frames, memory, wake locks and starts are read from what the phone says, and nothing said is no pass', () => {
    const said = kit(
      `
phone_kit.adb = lambda *args, check=True: asked["memory"] if args[1] == "dumpsys" else asked["rollup"]
def refused():
    try:
        return phone_kit.launched("Warning: Activity not started")
    except SystemExit:
        return "stopped"
print(json.dumps({
  "frames": phone_kit.frames(asked["frames"]),
  "drawn": phone_kit.fully_drawn(asked["log"], "so.orden.Orden"),
  "ranked": [phone_kit.ranked(list(range(1, 21)), one) for one in (50, 95)],
  "weights": [phone_kit.pss(["5619"]), phone_kit.private(["5619"])],
  "awake": len(phone_kit.held_awake(asked["power"], "so.orden.Orden", "10192")),
  "refused": refused(),
}))
`,
      {
        frames: [
          '---PROFILEDATA---',
          'Flags,IntendedVsync,FrameDeadline,FrameCompleted,',
          '0,1000000000,1018000000,1017500000,',
          '1,2000000000,2018000000,2900000000,',
          '0,3000000000,3018000000,3040000000,',
          '---PROFILEDATA---',
        ].join('\n'),
        log: [
          'I ActivityTaskManager: Fully drawn so.orden.Orden/.MainActivity: +1s234ms',
          'I ActivityTaskManager: Fully drawn so.orden.Ordering/.Main: +2s1ms',
          'I ActivityTaskManager: Fully drawn so.orden.Orden/.MainActivity: +870ms',
        ].join('\n'),
        memory:
          'Total PSS by process:\n    153,600K: so.orden.Orden (pid 5619 / activities)\n    20,480K: com.android.systemui (pid 900)\n',
        rollup: 'Private_Clean:  40960 kB\nPrivate_Dirty:  61440 kB\nSwapPss:  1024 kB\n',
        power:
          "Wake Locks: size=2\n  PARTIAL_WAKE_LOCK 'sync' (uid=10192 pid=5619)\n  PARTIAL_WAKE_LOCK 'job' (uid=1000 pid=520)\n\n  PARTIAL_WAKE_LOCK 'later' (uid=10192)",
      },
    ) as Record<string, unknown>
    expect(said).toEqual({
      frames: [
        [17.5, true],
        [40, false],
      ],
      drawn: [1234, 870],
      ranked: [10, 19],
      weights: [150, 61],
      awake: 1,
      refused: 'stopped',
    })
  })
  test('sync at night is judged by budgets of 0', () => {
    const budgets = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'phone-budgets.json'), 'utf8')) as Record<
      string,
      Record<string, unknown>
    >
    for (const gate of ['syncLost', 'syncDoubled', 'syncDiffering'])
      expect(budgets.notes?.[gate], gate).toEqual({ most: 0, target: 0 })
  })
})
describe('the phone apps CI builds and drives (#2286)', () => {
  const apps = JSON.parse(
    execFileSync('node', [join(ROOT, 'scripts', 'phone-apps.mjs'), '--table'], { encoding: 'utf8' }),
  ) as { app: string; id: string; built: boolean; driven: boolean }[]
  test('each say when their first screen can be used, or a release build of them cannot be timed', () => {
    for (const one of apps.filter((app) => app.built)) {
      const page = readFileSync(join(ROOT, 'apps', 'desktop', entryOf(one.app as OrdenApp)), 'utf8')
      const scripts = [...page.matchAll(/<script type="module" src="\/src\/(?:open\/)?([\w-]+)\.ts">/g)].map(
        (found) => `src/${found[1]}.ts`,
      )
      const marking = scripts.filter((script) =>
        /markPainted\('shell painted'\)|await startPhoneApp\(/.test(
          readFileSync(join(ROOT, 'apps', 'desktop', script), 'utf8'),
        ),
      )
      expect(marking, one.app).toHaveLength(1)
    }
  })
  test('are the rows of the one Gradle table, built once they have an overlay and driven once they have a drive', () => {
    expect(apps.map((one) => one.app).sort()).toEqual([...ORDEN_APPS].filter((app) => app !== 'orden').sort())
    const ids = kit('print(json.dumps(phone_kit.packages()))') as Record<string, string>
    for (const one of apps) {
      expect(ids[one.app], one.app).toBe(one.id)
      const overlay = existsSync(join(ROOT, 'apps', 'desktop', 'src-tauri', `tauri.${one.app}.conf.json`))
      expect(one.built, one.app).toBe(overlay)
      expect(one.driven, one.app).toBe(overlay && existsSync(join(E2E, `${one.app}-phone.py`)))
    }
  })
  test('hand the page a message sent while the phone tells the app of itself in the same turn, not the next', () => {
    const tao = join(ROOT, 'apps', 'desktop', 'src-tauri', 'patches', 'tao')
    const loop = readFileSync(join(tao, 'src', 'platform_impl', 'android', 'mod.rs'), 'utf8')
    const turn = loop.slice(loop.indexOf("'event_loop: loop {"), loop.indexOf('event::Event::MainEventsCleared'))
    expect(turn).toContain('while let Ok(event) = self.receiver.try_recv() {')
    expect(turn.match(/self\.receiver\.try_recv\(\)/g)).toHaveLength(1)
  })
})
