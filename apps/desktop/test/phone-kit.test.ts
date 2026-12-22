import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, test } from 'vitest'
import { entryOf, ORDEN_APPS, type OrdenApp } from '../app-build'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const E2E = join(import.meta.dirname, 'e2e')
const ASKING = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
print(json.dumps({"crashes": phone_kit.crashes(sys.argv[2], sys.argv[3]), "packages": phone_kit.packages()}))
`
function asked(log: string, id: string): { crashes: string[]; packages: Record<string, string> } {
  return JSON.parse(execFileSync('python3', ['-c', ASKING, E2E, log, id], { encoding: 'utf8' })) as {
    crashes: string[]
    packages: Record<string, string>
  }
}
interface PhoneApp {
  app: string
  id: string
  built: boolean
  driven: boolean
}
function phoneApps(): PhoneApp[] {
  const said = execFileSync('node', [join(ROOT, 'scripts', 'phone-apps.mjs'), '--table'], { encoding: 'utf8' })
  return JSON.parse(said) as PhoneApp[]
}
const at = '11-26 19:26:29.823  4945  4945'
const JAVA = [
  `${at} E AndroidRuntime: FATAL EXCEPTION: main`,
  `${at} E AndroidRuntime: Process: so.orden.Orden, PID: 4945`,
  `${at} E AndroidRuntime: java.lang.IllegalStateException: no window`,
].join('\n')
const OTHERS = [
  `${at} E AndroidRuntime: FATAL EXCEPTION: main`,
  `${at} E AndroidRuntime: Process: com.android.vending, PID: 4945`,
  `${at} F libc    : Fatal signal 6 (SIGABRT), code -1 (SI_QUEUE) in tid 9 (binder), pid 9 (com.android.phone)`,
  `${at} E ActivityManager: ANR in com.google.android.gms`,
  `${at} E ActivityManager: ANR in so.orden.Ordering (so.orden.Ordering/.Main)`,
  `${at} I ActivityManager: Killing 4945:so.orden.Orden/u0a192 (adj 0): depends on provider com.google.android.gms/.fonts.provider.FontsProvider in dying proc com.google.android.gms.persistent (adj -10000)`,
].join('\n')
describe('what a phone drive calls a crash (#2286)', () => {
  test('an exception, a signal, an ANR and a panic of the app are each one', () => {
    const signal = `${at} F libc    : Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0 in tid 5001 (RenderThread), pid 4945 (so.orden.Orden)`
    const anr = `${at} E ActivityManager: ANR in so.orden.Orden (so.orden.Orden/.MainActivity)`
    const panic = `${at} E RustStdoutStderr: thread 'main' panicked at src/lib.rs:10:5:`
    const found = asked([JAVA, signal, anr, panic].join('\n'), 'so.orden.Orden').crashes
    expect(found.map((one) => one.split(':')[0])).toEqual(['crash', 'signal', 'ANR', 'panic'])
    expect(found[0]).toContain('IllegalStateException')
  })
  test('another app falling over, and the phone killing the app with Play services, are not', () => {
    expect(asked(OTHERS, 'so.orden.Orden').crashes).toEqual([])
  })
  test('an abort is one whatever library it came from, that of the phone included', () => {
    const signal = `${at} F libc    : Fatal signal 6 (SIGABRT), code -1 (SI_QUEUE) in tid 5680 (Thread-3), pid 4945 (so.orden.Orden)`
    const dump = '11-27 11:25:07.350  6474  6474 F DEBUG   :'
    const exiting = [
      signal,
      `${dump} Abort message: 'FORTIFY: pthread_mutex_lock called on a destroyed mutex (0x7f7fd6d39018)'`,
      `${dump}       #08 pc 000000000000ae4b  /vendor/lib64/egl/libEGL_emulation.so (eglDisplay::~eglDisplay()+11)`,
      `${dump}       #10 pc 00000000000c334e  /apex/com.android.runtime/lib64/bionic/libc.so (exit+14)`,
    ]
    expect(asked(exiting.join('\n'), 'so.orden.Orden').crashes).toHaveLength(1)
  })
  test('Back on the first screen is checked to keep the app and its page, by the drive of every app', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const out = kit.slice(kit.indexOf('    def steps_out('), kit.indexOf('    def again('))
    expect(out).toContain('ended the app instead of keeping it in the background')
    expect(out).toContain('coming back after Back started the page again')
    expect(out).toContain('coming back after Back lost state')
    expect(kit).not.toContain('libEGL_emulation')
  })
  test('a page whose render process is killed is drawn again by the app, which stays, as the drive of Track checks (#2598)', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const dies = kit.slice(kit.indexOf('    def outlives_its_page('), kit.indexOf('    def lives_hidden('))
    expect(dies).toContain('adb("shell", "kill", "-9", *drawing)')
    expect(dies).toContain('the app ended when the render process of its page was killed')
    expect(dies).toContain('the render process that was killed still runs')
    expect(readFileSync(join(E2E, 'track-phone.py'), 'utf8')).toMatch(
      /PHONE\.outlives_its_page\(\)\n {4}now\(\)\n {4}running\("Walk", "the timer still running/,
    )
    const hook = readFileSync(join(ROOT, 'apps', 'desktop', '.cargo', 'config.toml'), 'utf8')
    const handed = /^WRY_RUSTWEBVIEWCLIENT_CLASS_EXTENSION = "(.*)"$/m.exec(hook)?.[1] ?? ''
    expect(handed).toContain('override fun onRenderProcessGone(')
    expect(handed).toContain('RenderGone.gone(view)')
    expect(readFileSync(join(ROOT, '.github', 'workflows', 'android.yml'), 'utf8')).toContain(`grep -q '${handed}'`)
  })
  test('the drive of Track presses its tile and its widget on the phone and holds the page and both of them to it', () => {
    const drive = readFileSync(join(E2E, 'track-phone.py'), 'utf8')
    expect(drive).toMatch(/ {4}reaches\(worker\)\n {4}tile\(\)\n {4}widgets\(\)\n/)
    expect(drive).toContain('adb("shell", "cmd", "statusbar", "click-tile", component, check=False)')
    expect(drive).toContain('tiled("Reading", "2", "1-running")')
    expect(drive).toContain('adb("shell", "input", "draganddrop", *centre(preview)')
    expect(drive).toContain('wrong(f"the widget does not name the running activity: {title!r}")')
    expect(drive).toContain('running(None, "Stop in the widget stopping the timer on the page")')
  })
  test('text that wraps is compared line by line, so a heading under its own mark is not text on text', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    expect(kit).toContain('.filter((rect) => rect.width > 0 && rect.height > 0)')
    expect(kit).toContain('if (wide > 2 && tall > 2 && crossing(one, other)) overlapping.push(')
  })
  test('a line scrolled out of its scroller under a header is not text on text, as chat-app.py checks in a browser (lxorb/orden-issues#1995)', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    expect(kit).toContain(
      'const shown = shownPart(el, { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity })',
    )
    expect(readFileSync(join(E2E, 'chat-app.py'), 'utf8')).toContain('def overlaps_seen(')
  })
  test('the scan runs at the end of every drive, whatever its steps did', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const ending = kit.slice(kit.indexOf('        finally:'))
    expect(ending).toContain('for one in crashes(log, self.package):')
    expect(ending).toContain('self.wrong(one)')
  })
})
const MEASURING = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
asked = json.loads(sys.argv[2])
print(json.dumps({
  "frames": phone_kit.frames(asked["stats"]),
  "janky": phone_kit.janky(asked["stats"]),
  "drawn": phone_kit.fully_drawn(asked["log"], "so.orden.Orden"),
  "ranked": [phone_kit.ranked(asked["values"], one) for one in asked["percents"]],
  "launched": phone_kit.launched(asked["start"]),
  "over": phone_kit.over([600, 1300, 900], [200, 500, 300]),
}))
`
function measured(asked: { stats: string; values: number[]; percents: number[]; start: string; log: string }) {
  const said = execFileSync('python3', ['-c', MEASURING, E2E, JSON.stringify(asked)], { encoding: 'utf8' })
  return JSON.parse(said) as {
    frames: [number, boolean][]
    janky: number | null
    drawn: number[]
    ranked: number[]
    launched: number
    over: number[]
  }
}
describe('what a phone drive measures (#2286)', () => {
  const columns =
    'Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,InputEventId,HandleInputStart,AnimationStart,' +
    'PerformTraversalsStart,DrawStart,FrameDeadline,FrameInterval,FrameStartTime,SyncQueued,SyncStart,' +
    'IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,GpuCompleted,'
  const frame = (flags: number, began: number, ended: number) =>
    `${flags},7,${began},${began},0,1,1,1,1,${began + 18_000_000},16666666,1,1,1,1,1,${ended},1,1,1,`
  const old = 'Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,FrameCompleted,'
  const asked = {
    stats: [
      'Stats since: 1ns',
      'Janky frames: 40 (33.33%)',
      '---PROFILEDATA---',
      columns,
      frame(0, 1_000_000_000, 1_017_500_000),
      frame(1, 2_000_000_000, 2_900_000_000),
      frame(0, 3_000_000_000, 3_040_000_000),
      frame(0, 4_000_000_000, 0),
      '---PROFILEDATA---',
      old,
      '0,5000000000,5000000000,0,0,1,5008000000,',
      '---PROFILEDATA---',
    ].join('\n'),
    values: [...Array(20).keys()].map((one) => one + 1),
    percents: [50, 95, 100],
    start: 'Status: ok\nLaunchState: COLD\nTotalTime: 812\nWaitTime: 820',
    log: [
      '11-27 10:00:01.000   520   544 I ActivityTaskManager: Displayed so.orden.Orden/.MainActivity: +540ms',
      '11-27 10:00:02.000   520   544 I ActivityTaskManager: Fully drawn so.orden.Orden/.MainActivity: +1s234ms',
      '11-27 10:00:03.000   520   544 I ActivityTaskManager: Fully drawn so.orden.Ordering/.Main: +2s1ms',
      '11-27 10:00:04.000   520   544 I ActivityTaskManager: Fully drawn so.orden.Orden/.MainActivity: +870ms',
      '11-27 10:00:05.000   520   544 I ActivityTaskManager: Fully drawn so.orden.Orden/.MainActivity: +1m2s3ms',
    ].join('\n'),
  }
  test('a frame is in time when it ends by its deadline, not by a fixed 16.7 ms', () => {
    expect(measured(asked).frames).toEqual([
      [17.5, true],
      [40, false],
      [8, true],
    ])
  })
  test('without a deadline column, the deadline is one vsync after the intended one', () => {
    const late = { ...asked, stats: asked.stats.replace('5008000000', '5017000000') }
    expect(measured(late).frames.at(-1)?.[1]).toBe(false)
  })
  test('the count the phone itself keeps of janky frames is read beside it', () => {
    expect(measured(asked).janky).toBe(33.33)
    expect(measured({ ...asked, stats: '' }).janky).toBe(null)
  })
  test('a cold start ends when the phone says the app is fully drawn, read from its own log line', () => {
    expect(measured(asked).drawn).toEqual([1234, 870, 62_003])
  })
  test('the median and the 95th of twenty starts are the tenth and the nineteenth', () => {
    expect(measured(asked).ranked).toEqual([10, 19, 20])
    expect(measured(asked).launched).toBe(812)
  })
  test('a cold start is gated as how many times its own first frame the app takes to be usable, start by start', () => {
    expect(measured(asked).over).toEqual([3, 2.6, 3])
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const timed = kit.slice(kit.indexOf('    def released('), kit.indexOf('    def shot('))
    expect(timed).toContain('self.gates["coldStartOverShownP50"] = round(ranked(over(drawn, shown), 50), 2)')
    expect(timed).toContain('self.notes["coldStartOverShownP95"] = round(ranked(over(drawn, shown), 95), 2)')
    expect(timed).not.toContain('self.gates["coldStartOverShownP95"]')
    expect(timed).toContain('self.notes["coldStartP50"] = ranked(drawn, 50)')
    expect(timed).toContain('beside.append(launched(adb("shell", "am", "start", "-W", "-n", REFERENCE)))')
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'phone.yml'), 'utf8')
    expect(workflow).toContain('"--watch=apps/desktop/test/e2e/shots/$APP-phone/measured.json"')
  })
  test('a link from outside the app says, when it is not followed, whether its page heard it', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const linked = kit.slice(kit.indexOf('    def linked('), kit.indexOf('    def steps_out('))
    expect(linked).toContain('listening = self.page.evaluate(HEARD)')
    expect(linked).toContain('the app is {listening} for links and {front}, its page says {told}')
    expect(kit).toContain("tauri.invoke('plugin:event|listen', { event: 'orden://open-url'")
    expect(readFileSync(join(E2E, 'todo-phone.py'), 'utf8')).toContain(
      '    if PHONE.linked("orden-todo://board", "!!document.querySelector(\'[data-todo-app=board]\')", "the board"):\n        PHONE.back()',
    )
  })
  test('a message for the page sent while the phone tells the app of itself is handed over in the same turn, not the next', () => {
    const tao = join(ROOT, 'apps', 'desktop', 'src-tauri', 'patches', 'tao')
    const loop = readFileSync(join(tao, 'src', 'platform_impl', 'android', 'mod.rs'), 'utf8')
    const turn = loop.slice(loop.indexOf("'event_loop: loop {"), loop.indexOf('event::Event::MainEventsCleared'))
    expect(turn).toMatch(
      / {8}Some\(EventSource::User\) \| None => \{\}\n {6}\}\n\n {6}while let Ok\(event\) = self\.receiver\.try_recv\(\) \{/,
    )
    expect(turn.match(/self\.receiver\.try_recv\(\)/g)).toHaveLength(1)
    expect(readFileSync(join(ROOT, 'apps', 'desktop', 'src-tauri', 'Cargo.toml'), 'utf8')).toContain(
      'tao = { path = "patches/tao" }',
    )
  })
  test('the phone going dark is waited for on the page, not slept through', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const night = kit.slice(kit.indexOf('    def night('), kit.indexOf('    def resumed('))
    expect(night).toContain('if self.page.evaluate(DARK) == on:')
    expect(night).not.toContain('time.sleep(3)')
  })
})
const NIGHTLY = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
asked = json.loads(sys.argv[2])
phone_kit.adb = lambda *args, check=True: asked["memory"] if args[1] == "dumpsys" else asked["rollups"].get(args[-1], "")
print(json.dumps({
  "pss": [phone_kit.pss(one) for one in asked["pids"]],
  "private": [phone_kit.private(one) for one in asked["pids"]],
  "ticks": [phone_kit.ticks(one) for one in asked["stats"]],
  "awake": phone_kit.held_awake(asked["power"], "so.orden.Orden", "10192"),
}))
`
const WEIGHING = `
import json, sys, time, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
calls = []
weights = iter([] if sys.argv[2] == "smaps_rollup" else [150, 60, 160, 40, 155, 50])
def adb(*args, check=True):
    calls.append(" ".join(args))
    if args[:2] == ("shell", "cat"):
        return f"Private_Dirty:  {next(weights, 0) * 1024} kB\\n"
    if args[:2] == ("shell", "pidof"):
        return "5619\\n"
    if args[:2] == ("shell", "ps"):
        return "PID NAME\\n5700 com.google.android.webview:sandboxed_process0\\n"
    return ""
class Page:
    def send(self, method, params=None):
        calls.append(" ".join([method, *(params or {}).values()]))
        if method == sys.argv[2]:
            raise RuntimeError("refused")
        return {}
phone_kit.adb = adb
time.sleep = lambda seconds: calls.append(f"sleep {seconds}")
phone_kit.harness.say = phone_kit.say = lambda words: None
phone = phone_kit.Phone.__new__(phone_kit.Phone)
phone.package, phone.page = "so.orden.Orden", Page()
try:
    weighed = phone.weighs(phone_kit.private)
    print(json.dumps({"calls": [one for one in calls if not one.startswith("shell pidof") and not one.startswith("shell ps")], "weighed": [round(one) for one in weighed]}))
except SystemExit as stopped:
    print(json.dumps({"stopped": str(stopped)}))
`
function weighing(refused = ''): { calls: string[]; weighed: number[]; stopped?: string } {
  return JSON.parse(execFileSync('python3', ['-c', WEIGHING, E2E, refused], { encoding: 'utf8' })) as {
    calls: string[]
    weighed: number[]
    stopped?: string
  }
}
const REMEMBERING = `
import json, sys, time, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
time.sleep = lambda seconds: None
phone_kit.say = lambda words: None
phone = phone_kit.Phone.__new__(phone_kit.Phone)
phone.gates, phone.notes = {}, {}
opened, asked = [0], []
weights = iter([(140.0, 45.0), (64.0, 47.0), (65.0, 48.0)])
def weighs(weight):
    asked.append([weight.__name__, opened[0]])
    return next(weights)
phone.weighs = weighs
phone.memory(lambda: opened.__setitem__(0, opened[0] + 1))
print(json.dumps({"asked": asked, "gates": phone.gates, "notes": phone.notes}))
`
function remembering(): {
  asked: [string, number][]
  gates: Record<string, number>
  notes: Record<string, number>
} {
  return JSON.parse(execFileSync('python3', ['-c', REMEMBERING, E2E], { encoding: 'utf8' })) as {
    asked: [string, number][]
    gates: Record<string, number>
    notes: Record<string, number>
  }
}
const NAMING = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
on = set()
class Page(phone_kit.Page):
    def send(self, method, params=None):
        domain, asked = method.split(".")
        (on.discard if asked == "disable" else on.add)(domain)
        if method == sys.argv[2]:
            raise RuntimeError("refused")
        return {"nodes": [{"role": {"value": "button"}}, {"role": {"value": "button"}, "name": {"value": "Close"}}]}
phone = phone_kit.Phone.__new__(phone_kit.Phone)
phone.page = Page()
try:
    found = phone.unnamed()
except RuntimeError:
    found = None
print(json.dumps({"found": found, "on": sorted(on), "feels": phone_kit.FEELS}))
`
function naming(refused = ''): { found: string[] | null; on: string[]; feels: string } {
  return JSON.parse(execFileSync('python3', ['-c', NAMING, E2E, refused], { encoding: 'utf8' })) as {
    found: string[] | null
    on: string[]
    feels: string
  }
}
describe('what a phone drive leaves behind in the page it looks at (lxorb/orden-issues#2346)', () => {
  test('looking for controls without a name leaves the accessibility tree off, also when the page refuses it', () => {
    expect(naming()).toMatchObject({ found: ['button'], on: [] })
    expect(naming('Accessibility.getFullAXTree')).toMatchObject({ found: null, on: [] })
  })
  test('the accessibility tree is asked for in one place, which turns it off again', () => {
    const drives = ['phone_kit', 'notes-phone', 'chat-phone', 'todo-phone', 'track-phone']
    const text = drives.map((one) => readFileSync(join(E2E, `${one}.py`), 'utf8')).join('\n')
    expect(text.match(/"\w+\.enable"/g)).toEqual(['"Accessibility.enable"'])
    expect(text.match(/Accessibility\.getFullAXTree/g)).toHaveLength(1)
  })
  test('a hundred touches listen with the same one function', () => {
    const heard = new Set<unknown>()
    const page = createContext({ addEventListener: (_kind: string, hear: unknown) => heard.add(hear) })
    runInContext('var window = globalThis', page)
    const { feels } = naming()
    for (let at = 0; at < 100; at++) runInContext(feels, page)
    expect(heard.size).toBe(1)
  })
})
describe('what a phone drive measures at night (#2286)', () => {
  const asked = {
    memory: [
      'Total RSS by process:',
      '    999,999K: so.orden.Orden (pid 5619 / activities)',
      '',
      'Total PSS by process:',
      '    153,600K: so.orden.Orden (pid 5619 / activities)',
      '     51,200K: com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0 (pid 5700)',
      '     20,480K: com.android.systemui (pid 900)',
      '',
      'Total PSS by OOM adjustment:',
      '    204,800K: Foreground',
      '        153,600K: so.orden.Orden (pid 5619 / activities)',
    ].join('\n'),
    rollups: {
      '/proc/5619/smaps_rollup':
        '00400000-7ffd1000 ---p 00000000 00:00 0  [rollup]\nPss:  153600 kB\nPrivate_Clean:  40960 kB\nPrivate_Dirty:  61440 kB\nSwap:  18432 kB\nSwapPss:  1024 kB\n',
      '/proc/5700/smaps_rollup': 'Pss:  51200 kB\nShared_Dirty:  9216 kB\nPrivate_Dirty:  30720 kB\nSwapPss:  0 kB\n',
    },
    pids: [['5619', '5700'], ['5619'], ['1']],
    stats: [
      '5619 (so.orden.Orden) S 345 345 0 0 -1 1077952832 1 2 3 4 150 50 0 0 20 0 60 0 100',
      '5700 (a (odd) name) S 345 345 0 0 -1 1077952832 1 2 3 4 7 3 0 0 20 0 60 0 100',
      '',
    ],
    power: [
      'Wake Locks: size=3',
      "  PARTIAL_WAKE_LOCK              'sync' ACQ=-2s (uid=10192 pid=5619)",
      "  PARTIAL_WAKE_LOCK              'job' ACQ=-9s (uid=1000 pid=520)",
      "  PARTIAL_WAKE_LOCK              'push' ACQ=-1s (uid=10050 pid=9 pkg=so.orden.Orden)",
      '',
      "  PARTIAL_WAKE_LOCK              'later' (uid=10192)",
    ].join('\n'),
  }
  const said = JSON.parse(
    execFileSync('python3', ['-c', NIGHTLY, E2E, JSON.stringify(asked)], { encoding: 'utf8' }),
  ) as {
    pss: number[]
    private: number[]
    ticks: (number | null)[]
    awake: string[]
  }
  test('the memory an app holds is the total the phone sums up, in megabytes, of the app and its page', () => {
    expect(said.pss).toEqual([200, 150, 0])
  })
  test('what grows is only the memory no other process shares, so an app that ends elsewhere on the phone adds nothing', () => {
    expect(said.private).toEqual([91, 61, 0])
  })
  test('each of its three readings follows a collection of the app and its page, and the middle one is kept', () => {
    const { calls, weighed } = weighing()
    expect(weighed).toEqual([155, 50])
    const reads = calls.flatMap((one, at) => (one === 'shell cat /proc/5619/smaps_rollup' ? [at] : []))
    expect(reads).toHaveLength(3)
    let from = 0
    for (const read of reads) {
      expect(calls.slice(from, read)).toEqual([
        'HeapProfiler.collectGarbage',
        'HeapProfiler.collectGarbage',
        'HeapProfiler.collectGarbage',
        'shell run-as so.orden.Orden kill -10 5619',
        'sleep 1',
        'shell run-as so.orden.Orden kill -10 5619',
        'sleep 1',
        'sleep 2',
      ])
      expect(calls[read + 1]).toBe('shell cat /proc/5700/smaps_rollup')
      from = read + 2
    }
  })
  test('a phone that will not say what a process holds stops the drive', () => {
    expect(weighing('smaps_rollup').stopped).toContain('would not say how much memory the app and its page hold')
  })
  test('a page that will not collect its garbage stops the drive before it is weighed', () => {
    expect(weighing('HeapProfiler.collectGarbage').stopped).toContain(
      'would not collect its garbage before it is weighed',
    )
  })
  test('growth is counted once the engine has compiled what the opens and closes run, and the total from before them', () => {
    const { asked, gates, notes } = remembering()
    expect(asked).toEqual([
      ['pss', 0],
      ['private', 160],
      ['private', 210],
    ])
    expect(gates).toEqual({ memoryPss: 185, memoryGrowth: 2 })
    expect(notes).toEqual({
      memoryAppPss: 140,
      memoryPagePss: 45,
      memoryAppGrowth: 1,
      memoryPageGrowth: 1,
    })
  })
  test('the processor time it took is its user and system ticks, whatever its name holds', () => {
    expect(said.ticks).toEqual([200, 10, null])
  })
  test('a wake lock belongs to the app when it names the app or its user id, and only inside the list', () => {
    expect(said.awake).toHaveLength(2)
    expect(said.awake[0]).toContain("'sync'")
    expect(said.awake[1]).toContain("'push'")
  })
  test('the nightly measures run only when the run says it is that of the night', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    expect(kit).toContain('NIGHT = os.environ.get("ORDEN_PHONE_NIGHT") == "true"')
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'phone.yml'), 'utf8')
    expect(workflow).toContain('script: ORDEN_PHONE_NIGHT=${{ inputs.night }} python3')
    for (const app of ['notes', 'track']) {
      const drive = readFileSync(join(E2E, `${app}-phone.py`), 'utf8')
      expect(drive, app).toMatch(
        /if phone_kit\.NIGHT:\n(?: {8}.*\n)*? {8}PHONE\.memory\(opens_and_closes\)\n {8}PHONE\.background\(PHONE\.asked\)/,
      )
    }
  })
})
describe('the phone apps CI builds and drives (#2286)', () => {
  test('each say when their first screen can be used, or a release build of them cannot be timed', () => {
    for (const one of phoneApps().filter((app) => app.built)) {
      const page = readFileSync(join(ROOT, 'apps', 'desktop', entryOf(one.app as OrdenApp)), 'utf8')
      const scripts = [...page.matchAll(/<script type="module" src="\/(src\/[\w-]+\.ts)">/g)].map(
        (found) => found[1] ?? '',
      )
      const marking = scripts.filter((script) =>
        readFileSync(join(ROOT, 'apps', 'desktop', script), 'utf8').includes("markPainted('shell painted')"),
      )
      expect(marking, `${one.app}: ${scripts.join(', ')}`).toHaveLength(1)
    }
  })
  test('are the rows of the one Gradle table, each with the id the drive starts', () => {
    const apps = phoneApps()
    expect(apps.map((one) => one.app).sort()).toEqual([...ORDEN_APPS].filter((app) => app !== 'orden').sort())
    const ids = asked('', 'so.orden.Orden').packages
    for (const one of apps) expect(ids[one.app], one.app).toBe(one.id)
  })
  test('are built once they have an overlay and driven once they have a drive too', () => {
    for (const one of phoneApps()) {
      const overlay = existsSync(join(ROOT, 'apps', 'desktop', 'src-tauri', `tauri.${one.app}.conf.json`))
      const drive = existsSync(join(E2E, `${one.app}-phone.py`))
      expect(one.built, one.app).toBe(overlay)
      expect(one.driven, one.app).toBe(overlay && drive)
    }
    expect(phoneApps().find((one) => one.app === 'notes')).toMatchObject({ built: true, driven: true })
  })
  test('phone.yml and its matrix come from that table, and a drive is run by its app name', () => {
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'phone.yml'), 'utf8')
    expect(workflow).toContain('node scripts/phone-apps.mjs --driven')
    expect(workflow).toContain('app: ${{ fromJson(needs.apps.outputs.apps) }}')
    expect(workflow).toContain('apps/desktop/test/e2e/${{ matrix.app }}-phone.py')
    expect(workflow).toContain('branches: [unstable]')
    expect(workflow).toContain(
      'node scripts/phone-budget.mjs "$APP" "--from=apps/desktop/test/e2e/shots/$APP-phone/gates.json"',
    )
    expect(workflow).toContain('cp "$android/app/build/outputs/apk/universal/release/app-universal-release.apk"')
    expect(workflow.match(/secrets\.\w+/g)).toEqual(['secrets.GOOGLE_SERVICES_JSON'])
  })
  test('a build that fails is tried again twice, since Maven Central refuses a download at times', () => {
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'phone.yml'), 'utf8')
    expect(workflow.match(/for attempt in 1 2 3; do/g)).toHaveLength(2)
    expect(workflow.match(/\[ "\$attempt" -lt 3 \] \|\| exit 1/g)).toHaveLength(2)
  })
  test('the app as it ships is built and timed only at night, in the run that builds the edge APKs', () => {
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'phone.yml'), 'utf8')
    const built = /- name: Build the app as it ships, to time its cold start\n([\s\S]*?)(?=\n {6}- )/.exec(
      workflow,
    )?.[1]
    expect(built).toContain('if: inputs.night')
    expect(built).toContain('VITE_ORDEN_API: http://127.0.0.1:8799')
    expect(built).toContain("-dname 'CN=Orden measure'")
    expect(workflow).toMatch(/workflow_call:\n {4}inputs:\n {6}app:/)
    const nightly = readFileSync(join(ROOT, '.github', 'workflows', 'publish-mobile.yml'), 'utf8')
    const gates = /\n {2}gates:\n([\s\S]*?)(?=\n {2}[\w-]+:\n)/.exec(nightly)?.[1] ?? ''
    expect(gates).toContain('uses: ./.github/workflows/phone.yml')
    expect(gates).toContain('night: true')
    expect(gates).toContain("inputs.platforms == 'all' && inputs.apps == 'all'")
    expect(readFileSync(join(E2E, 'phone_kit.py'), 'utf8')).toContain(
      'the cold start of a release build is not measured',
    )
    expect(workflow).toContain('git diff --name-only "$BEFORE" "$GITHUB_SHA" | grep -qE "$NATIVE" || go=false')
    expect(workflow).not.toContain('apps/desktop/src-tauri/src/**')
  })
})
const EXACT = `
import json, socket, sys, threading, types, http.server, http.client

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
asked = json.loads(sys.argv[2])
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
def get(through):
    try:
        through.request("GET", "/")
        return through.getresponse().read().decode()
    except (OSError, http.client.HTTPException):
        return "cut"
held = http.client.HTTPConnection("127.0.0.1", gap.port, timeout=5)
heard = [get(held)]
gap.cut()
heard += [get(held), get(http.client.HTTPConnection("127.0.0.1", gap.port, timeout=5))]
gap.mend()
heard.append(get(http.client.HTTPConnection("127.0.0.1", gap.port, timeout=5)))
gap.cut_soon(0.1)
gap.mend()
threading.Event().wait(0.3)
heard.append("down" if gap.down else "up")
gap.close()
found = phone_kit.exactness(asked["phone"], asked["server"], asked["typed"], set(asked["retired"]))
print(json.dumps({"heard": heard, "cuts": gap.cuts, **found}))
`
function exactness(asked: {
  phone: Record<string, string>
  server: Record<string, string>
  typed: Record<string, [string, string]>
  retired: string[]
}) {
  const said = execFileSync('python3', ['-c', EXACT, E2E, JSON.stringify(asked)], { encoding: 'utf8' })
  return JSON.parse(said) as { heard: string[]; cuts: number; lost: string[]; doubled: string[]; differing: string[] }
}
describe('the nightly gate that sync is exact (#2286)', () => {
  const same = '# S001\n\nmk1z\nanchor\nmk2z\n'
  const said = exactness({
    phone: { 'S001.md': same, 'S001 copy.md': 'mk1z\n', 'S002 r3.md': 'mk4z\nmk4z\n', 'S003.md': 'mk5z\n' },
    server: { 'S001.md': same, 'S002 r3.md': 'mk4z\n', 'S004.md': '# S004\n' },
    typed: {
      mk1z: ['S001', 'the phone'],
      mk2z: ['S001', 'the server'],
      mk4z: ['S002', 'the phone'],
      mk5z: ['S003', 'the server'],
      mk6z: ['S005', 'the phone'],
      mk7z: ['S006', 'the server'],
    },
    retired: ['S005'],
  })
  test('a word on one side only, or on neither, is lost, unless its note was deleted', () => {
    expect(said.lost).toEqual([
      'mk5z, typed into S003 on the server, is not on the server',
      'mk7z, typed into S006 on the server, is not on the phone nor the server',
    ])
  })
  test('a word twice in a note, or in a note and its copy, is doubled, and the files are named', () => {
    expect(said.doubled).toEqual([
      'mk1z is more than once on the phone in S001 copy.md, S001.md',
      'mk4z is more than once on the phone in S002 r3.md, S002 r3.md',
    ])
  })
  test('a file on one side only, or with other bytes, differs, by its name', () => {
    expect(said.differing).toEqual([
      'S001 copy.md is only on the phone',
      'S002 r3.md differs: 10 bytes on the phone, 5 on the server',
      'S003.md is only on the phone',
      'S004.md is only on the server',
    ])
  })
  test('the same bytes in a different form of Unicode differ', () => {
    const one = exactness({ phone: { 'C.md': 'café' }, server: { 'C.md': 'café' }, typed: {}, retired: [] })
    expect(one.differing).toEqual(['C.md differs: 5 bytes on the phone, 6 on the server'])
  })
  test('the cut drops a connection that is open and refuses new ones until it is mended', () => {
    expect(said.heard).toEqual(['ok', 'cut', 'cut', 'ok', 'up'])
    expect(said.cuts).toBe(1)
  })
  test('runs at night in the Notes drive after the main path, with a seed it prints, and is judged by budgets of 0 (#2620)', () => {
    const drive = readFileSync(join(E2E, 'notes-phone.py'), 'utf8')
    expect(drive).toMatch(/ {8}PHONE\.background\(PHONE\.asked\)\n {8}exact\(worker\)\n {4}PHONE\.released\(\)/)
    expect(drive).toContain('EDITS = 200')
    expect(drive).toContain('worker.sql(f"update users set sync_version = 2 where email')
    expect(drive).toContain('run again with ORDEN_SYNC_SEED={SYNC_SEED}')
    const budgets = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'phone-budgets.json'), 'utf8')) as Record<
      string,
      Record<string, { most?: number; target: number }>
    >
    for (const gate of ['syncLost', 'syncDoubled', 'syncDiffering']) {
      expect(budgets.notes?.[gate], gate).toEqual({ most: 0, target: 0 })
      expect(drive, gate).toContain(`PHONE.gates["${gate}"]`)
    }
  })
})
const WARM = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
print(json.dumps([phone_kit.timed(one) for one in json.loads(sys.argv[2])]))
`
describe('a warm start the phone did not time (#2286)', () => {
  const front = [
    'Starting: Intent { cmp=so.orden.Orden/.MainActivity }',
    'Warning: Activity not started, its current task has been brought to the front',
    'Status: ok',
    'LaunchState: UNKNOWN (0)',
    'Activity: so.orden.Orden/.MainActivity',
    'WaitTime: 71',
    'Complete',
  ].join('\n')
  test('has no time, where a start the phone timed has its own', () => {
    const asked = JSON.stringify([front, 'LaunchState: WARM\nTotalTime: 58'])
    const said = execFileSync('python3', ['-c', WARM, E2E, asked], { encoding: 'utf8' })
    expect(JSON.parse(said)).toEqual([null, 58])
  })
  test('is started again once the app has left the front, and only after three tries ends the drive', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    const warm = kit.slice(kit.indexOf('    def warm_start('), kit.indexOf('    def drawing('))
    expect(warm).toContain('for round in range(1, 4):')
    expect(warm).toContain('while self.resumed() and time.monotonic() < until:')
    expect(warm).toContain('return launched(said)')
    expect(kit).toContain('warm.append(self.warm_start(component))')
  })
})
const FORGIVING = `
import json, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import phone_kit
asked = json.loads(sys.argv[2])
source = open(sys.argv[1] + "/notes-phone.py").read()
held = {}
exec(source[source.index("KNOWN"):source.index("PHONE = ")], held)
print(json.dumps({
  "broad": phone_kit.broad(dict.fromkeys(asked["keys"], "#1")),
  "notes": phone_kit.broad(held["KNOWN"]),
  "forgiven": [any(words in one for words in held["KNOWN"]) for one in asked["found"]],
}))
`
describe('a fault a phone drive already knows (#2286)', () => {
  const asked = (keys: string[], found: string[]) =>
    JSON.parse(
      execFileSync('python3', ['-c', FORGIVING, E2E, JSON.stringify({ keys, found })], { encoding: 'utf8' }),
    ) as {
      broad: string[]
      notes: string[]
      forgiven: boolean[]
    }
  test('names its control, so a new fault on the same screen still fails the drive', () => {
    const said = asked(
      [
        'small target at note',
        'faint text at note',
        'small target at note: button "Bold" is 28 by 44',
        'touch targets on each other at note: button "Bold" over button "Italic"',
        'the note written on the phone never reached the server',
      ],
      [],
    )
    expect(said.broad).toEqual(['small target at note', 'faint text at note'])
    expect(said.notes).toEqual([])
  })
  test('of the Notes drive is none: the phone bar is whole since #2581, so a small button there fails again', () => {
    const said = asked(
      [],
      [
        'small target at note: button "Bold" is 28 by 44',
        'small target at note: button.swatch.bare "No colour" is 28 by 44',
        'small target at note dark: button "Bold" is 28 by 44',
        'small target at note: button "Handwriting" is 28 by 44',
        'small target at note: button.act "Share" is 81 by 28',
        'small target at note: button.act.icon "More" is 28 by 28',
        'small target at note: button.icon "Add icon" is 57 by 24',
        'small target at note: div.title "Title" is 272 by 44',
        'small target at note: button "Bold" is 20 by 44',
        'small target at note: button.orden-fold-hinge "Fold" is 18 by 48',
        'small target at note dark: button.act "Share" is 81 by 28',
      ],
    )
    expect(said.forgiven).toEqual(Array(11).fill(false))
    expect(readFileSync(join(E2E, 'notes-phone.py'), 'utf8')).toContain('KNOWN: dict[str, str] = {}')
  })
  test('is named without the class Svelte gives a component, which changes with its styles', () => {
    const kit = readFileSync(join(E2E, 'phone_kit.py'), 'utf8')
    expect(kit).toContain(".filter((one) => one && !one.startsWith('svelte-'))")
    expect(kit).toContain('if broad(known or {}):')
  })
})
