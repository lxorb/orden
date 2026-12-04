import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const IDENTIFIER = 'so.orden.Orden.Electron'
const TAURI = 'so.orden.Orden'
const FORMER =
  /const FORMER: &str = "(\w+)";/.exec(
    readFileSync(
      join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri', 'crates', 'base', 'src', 'former_spaces.rs'),
      'utf8',
    ),
  )?.[1] ?? ''
const MARKER = `electron-shell-drive-${Date.now().toString(36)}`
const FAKE_MEDIA = '--use-fake-device-for-media-stream'
const FIRST_SCREEN = ['Use without an account', 'Skip', 'Continue', 'Done', 'Get started']
const { values: asked } = parseArgs({
  options: {
    shell: { type: 'string' },
    app: { type: 'string' },
    out: { type: 'string', default: join(import.meta.dirname, '..', 'dist', 'drive') },
    home: { type: 'string' },
    arg: { type: 'string', multiple: true, default: [] },
  },
})
if (!FORMER) throw new Error('former_spaces.rs no longer names the former spaces folder')
if (!asked.shell) {
  console.error(
    'usage: node test/drive.ts --shell <electron> [--app <folder>] [--out <folder>] [--home <folder>] [--arg <switch>]',
  )
  process.exit(2)
}
const shell = asked.shell
const out = asked.out
const sandbox = process.platform === 'linux' ? asked.home : undefined
const home = sandbox ?? homedir()
mkdirSync(out, { recursive: true })
const env: NodeJS.ProcessEnv = { ...process.env, ORDEN_USAGE: 'off', ORDEN_ELECTRON_TRACE: '1' }
if (sandbox)
  Object.assign(env, {
    HOME: sandbox,
    XDG_CONFIG_HOME: join(sandbox, '.config'),
    XDG_DATA_HOME: join(sandbox, '.local', 'share'),
    XDG_CACHE_HOME: join(sandbox, '.cache'),
  })
delete env.ORDEN_SPACES_DIR
const places = ((): { config: string; data: string } => {
  if (process.platform === 'win32')
    return {
      config: process.env.APPDATA ?? join(home, 'AppData', 'Roaming'),
      data: process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'),
    }
  if (process.platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support')
    return { config: support, data: support }
  }
  return { config: join(home, '.config'), data: join(home, '.local', 'share') }
})()
const ownConfig = join(places.config, IDENTIFIER)
const crashFolder = join(
  process.platform === 'darwin' ? join(home, 'Library', 'Logs', IDENTIFIER) : join(places.data, IDENTIFIER, 'logs'),
  'crash-reports',
)
const CORE = /^"?[^"]*?[\\/]orden(?:-core)?(?:\.exe)?"?(?:\s|$)/
const tauriPlaces = [join(places.config, TAURI), join(places.data, TAURI), join(home, 'Documents', FORMER)]
function samePath(one: string, other: string): boolean {
  const plain = (path: string): string => {
    const short = resolve(path.replace(/^\\\\\?\\/, ''))
    return process.platform === 'win32' ? short.toLowerCase() : short
  }
  return plain(one) === plain(other)
}
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
async function until<Found>(what: string, patience: number, look: () => Promise<Found | null | false | undefined>) {
  const end = Date.now() + patience
  for (;;) {
    const found = await look()
    if (found) return found
    if (Date.now() > end) throw new Error(`waited ${patience} ms for ${what}`)
    await sleep(200)
  }
}
function walked(dir: string, found: string[] = []): string[] {
  if (!existsSync(dir)) return found
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = join(dir, entry.name)
    if (entry.isDirectory()) walked(at, found)
    else if (entry.isFile()) found.push(at)
  }
  return found
}
function snapshot(): string {
  const seen = tauriPlaces.flatMap((place) =>
    existsSync(place)
      ? walked(place).map(
          (file) => `${file} ${statSync(file).mtimeMs} ${createHash('sha1').update(readFileSync(file)).digest('hex')}`,
        )
      : [`${place} absent`],
  )
  return seen.sort().join('\n')
}
interface Running {
  pid: number
  parent: number
  command: string
}
function processes(): Running[] {
  if (process.platform === 'win32') {
    const said = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress',
      ],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    )
    const all = JSON.parse(said.stdout) as { ProcessId: number; ParentProcessId: number; CommandLine: string | null }[]
    return all.map((one) => ({ pid: one.ProcessId, parent: one.ParentProcessId, command: one.CommandLine ?? '' }))
  }
  const said = spawnSync('ps', ['-axo', 'pid=,ppid=,stat=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 })
  return said.stdout
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null && !match[3]!.startsWith('Z'))
    .map((match) => ({ pid: Number(match![1]), parent: Number(match![2]), command: match![4]! }))
}
function family(root: number): Running[] {
  const all = processes()
  const found: Running[] = []
  const walk = (parent: number): void => {
    for (const one of all.filter((each) => each.parent === parent)) {
      found.push(one)
      walk(one.pid)
    }
  }
  walk(root)
  return found
}
function alive(pids: number[]): Running[] {
  return processes().filter((one) => pids.includes(one.pid))
}
function coresOf(shellPid: number): Running[] {
  return processes().filter((one) => one.parent === shellPid && CORE.test(one.command))
}
function endpointPid(): number {
  try {
    return Number((JSON.parse(readFileSync(join(ownConfig, 'automation.json'), 'utf8')) as { pid?: unknown }).pid) || 0
  } catch {
    return 0
  }
}
class Cdp {
  readonly #socket: WebSocket
  readonly #waiting = new Map<number, { done: (value: any) => void; failed: (error: Error) => void }>()
  #last = 0
  private constructor(socket: WebSocket) {
    this.#socket = socket
    socket.addEventListener('message', (event) => {
      const said = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } }
      const waiting = said.id === undefined ? undefined : this.#waiting.get(said.id)
      if (!waiting || said.id === undefined) return
      this.#waiting.delete(said.id)
      if (said.error) waiting.failed(new Error(said.error.message))
      else waiting.done(said.result)
    })
    socket.addEventListener('close', () => {
      for (const waiting of this.#waiting.values()) waiting.failed(new Error('the shell hung up'))
      this.#waiting.clear()
    })
  }
  static open(url: string): Promise<Cdp> {
    return new Promise((done, failed) => {
      const socket = new WebSocket(url)
      socket.addEventListener('open', () => {
        done(new Cdp(socket))
      })
      socket.addEventListener('error', () => {
        failed(new Error(`no DevTools at ${url}`))
      })
    })
  }
  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = ++this.#last
    return new Promise((done, failed) => {
      this.#waiting.set(id, { done, failed })
      this.#socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  }
  close(): void {
    this.#socket.close()
  }
}
interface Launched {
  child: ChildProcess | null
  pid: number
  cdp: Cdp
  session: string
  log: string[]
  exit: Promise<number | null>
  page: <Value>(code: string) => Promise<Value>
  shot: (name: string) => Promise<void>
}
function started(
  name: string,
  extra: string[] = [],
): { child: ChildProcess; log: string[]; exit: Promise<number | null> } {
  const child = spawn(
    shell,
    [...(asked.app ? [asked.app] : []), '--remote-debugging-port=0', FAKE_MEDIA, ...asked.arg, ...extra],
    {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const log: string[] = []
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk: Buffer) => {
      log.push(chunk.toString())
      writeFileSync(join(out, `${name}.log`), log.join(''))
    })
  const exit = new Promise<number | null>((done) => child.on('exit', (code) => done(code)))
  return { child, log, exit }
}
async function launch(name: string, extra: string[] = []): Promise<Launched> {
  const { child, log, exit } = started(name, extra)
  const pid = child.pid
  if (pid === undefined) throw new Error(`${shell} did not start`)
  const address = await until(
    'the DevTools address',
    30000,
    async () => /DevTools listening on (ws:\S+)/.exec(log.join(''))?.[1],
  )
  return attached(address, { child, pid, log, exit })
}
async function attached(address: string, run: Pick<Launched, 'child' | 'pid' | 'log' | 'exit'>): Promise<Launched> {
  const cdp = await Cdp.open(address)
  const target = await until('the page', 60000, async () => {
    const { targetInfos } = (await cdp.send('Target.getTargets')) as {
      targetInfos: { targetId: string; type: string; url: string }[]
    }
    return targetInfos.find((one) => one.type === 'page' && one.url.startsWith('tauri://localhost'))
  })
  const { sessionId: session } = (await cdp.send('Target.attachToTarget', {
    targetId: target.targetId,
    flatten: true,
  })) as { sessionId: string }
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, session)
  const page = async <Value>(code: string): Promise<Value> => {
    const said = await cdp.send(
      'Runtime.evaluate',
      { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true },
      session,
    )
    if (said.exceptionDetails)
      throw new Error(said.exceptionDetails.exception?.description ?? said.exceptionDetails.text)
    return said.result.value as Value
  }
  const shot = async (file: string): Promise<void> => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, session)
    writeFileSync(join(out, file), Buffer.from(data, 'base64'))
  }
  return { ...run, cdp, session, page, shot }
}
async function editorReady(run: Launched): Promise<string[]> {
  const clicked: string[] = []
  let quiet = 0
  await until('the editor', 120000, async () => {
    const one = await run.page<string | null>(`
      const buttons = [...document.querySelectorAll('button,a,[role=button]')].filter((one) => !one.disabled)
      for (const label of ${JSON.stringify(FIRST_SCREEN)}) {
        const found = buttons.find((one) => (one.innerText ?? '').trim() === label)
        if (found) { found.click(); return label }
      }
      return null`)
    if (one) {
      clicked.push(one)
      quiet = 0
      await sleep(600)
      return false
    }
    quiet = (await run.page<boolean>(`return !!document.querySelector('.cm-content')`)) ? quiet + 1 : 0
    return quiet > 12
  })
  return clicked
}
async function gone(what: string, pids: number[], patience: number): Promise<void> {
  await until(what, patience, async () => alive(pids).length === 0).catch(() => {
    throw new Error(
      `${what}: still running: ${alive(pids)
        .map((one) => `${one.pid} ${one.command.slice(0, 120)}`)
        .join(' | ')}`,
    )
  })
}
const results: Record<string, unknown> = {
  platform: process.platform,
  arch: process.arch,
  sandbox: sandbox ?? null,
  marker: MARKER,
}
const failed: string[] = []
const runs: { first?: Launched; again?: Launched; back?: Launched } = {}
function save(): void {
  writeFileSync(join(out, 'results.json'), JSON.stringify({ ...results, failed, pass: failed.length === 0 }, null, 1))
}
async function step(name: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    results[name] = (await run()) ?? true
    console.error(`[drive] ${name}: ${JSON.stringify(results[name]).slice(0, 600)}`)
    save()
    return true
  } catch (error) {
    results[name] = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) }
    failed.push(name)
    const latest = runs.back ?? runs.again ?? runs.first
    await Promise.race([latest?.shot(`failed-${failed.length}.png`).catch(() => null), sleep(5000)])
    console.error(`[drive] ${name} FAILED: ${JSON.stringify(results[name])}`)
    save()
    return false
  }
}
if (sandbox) {
  for (const [file, text] of [
    [join(places.config, TAURI, 'spaces-folder'), join(places.data, TAURI, 'Spaces')],
    [join(places.data, TAURI, 'Spaces', 'Notes', 'Kept.md'), '# A note of the Tauri app\n'],
    [join(home, 'Documents', FORMER, 'Old', 'Note.md'), '# A note from before the rename\n'],
  ] as const) {
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
  }
}
const before = snapshot()
let pids: number[] = []
let spacesRoot = ''
const ARGV = `${MARKER}-argv`
const SECOND = `${MARKER}-second`
const linked = (name: string, words: string): string =>
  `orden://new?name=${encodeURIComponent(name)}&content=${encodeURIComponent(words)}`
const shown = (run: Launched, words: string): Promise<string> =>
  until(`${words} in the editor`, 45000, async () =>
    run.page<string | null>(`
      const found = [...document.querySelectorAll('.cm-content')].find((one) => one.innerText.includes(${JSON.stringify(words)}))
      return found ? found.innerText.slice(0, 200) : null`),
  )
const mac = process.platform === 'darwin'
const bundle = resolve(shell, '..', '..', '..')
async function handed(link: string): Promise<number | null> {
  if (mac) return spawnSync('open', ['-a', bundle, link]).status
  const second = started('second', [link])
  const code = await Promise.race([second.exit, sleep(20000).then(() => 'still running' as const)])
  if (code === 'still running') second.child.kill('SIGKILL')
  if (code !== 0) throw new Error(`the second launch ended with ${String(code)}: ${second.log.join('').slice(-400)}`)
  return code
}
async function pagesOf(run: Launched): Promise<number> {
  const { targetInfos } = (await run.cdp.send('Target.getTargets')) as { targetInfos: { type: string; url: string }[] }
  return targetInfos.filter((one) => one.type === 'page' && one.url.startsWith('tauri://localhost')).length
}
function oneCore(run: Launched): Running {
  const cores = coresOf(run.pid)
  if (cores.length !== 1) throw new Error(`${cores.length} cores run under the shell ${run.pid}`)
  return cores[0]!
}
const GESTURE = `
import ctypes, json, subprocess, sys, time
steps = json.loads(sys.argv[1])
if sys.platform == "win32":
    user = ctypes.windll.user32
    try:
        user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        pass
    flags = {"down": 2, "up": 4, "rdown": 8, "rup": 16}
    def move(x, y):
        user.SetCursorPos(x, y)
        user.mouse_event(1, 0, 0, 0, 0)
    def press(kind):
        user.mouse_event(flags[kind], 0, 0, 0, 0)
else:
    buttons = {"down": ["mousedown", "1"], "up": ["mouseup", "1"], "rdown": ["mousedown", "3"], "rup": ["mouseup", "3"]}
    def move(x, y):
        subprocess.run(["xdotool", "mousemove", str(x), str(y)], check=True)
    def press(kind):
        subprocess.run(["xdotool", *buttons[kind]], check=True)
for step in steps:
    if step[0] == "move":
        move(round(step[1]), round(step[2]))
    elif step[0] == "wait":
        time.sleep(step[1] / 1000)
    else:
        press(step[0])
`
interface Point {
  x: number
  y: number
}
type Gesture = (['move', number, number] | ['wait', number] | ['down' | 'up' | 'rdown' | 'rup'])[]
interface Placed extends Point {
  width: number
  height: number
  maximized: boolean
  scale: number
  screen: Point & { width: number; height: number }
}
const handsOn = process.platform === 'linux' || process.platform === 'win32'
function gesture(steps: Gesture): void {
  const said = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', GESTURE, JSON.stringify(steps)], {
    encoding: 'utf8',
  })
  if (said.status !== 0) throw new Error(`the pointer did not move: ${said.stderr || String(said.error)}`)
}
function dragged(from: Point, by: Point): Gesture {
  const steps: Gesture = [['move', from.x, from.y], ['wait', 300], ['down'], ['wait', 250]]
  for (let one = 1; one <= 12; one++)
    steps.push(['move', from.x + (by.x * one) / 12, from.y + (by.y * one) / 12], ['wait', 40])
  steps.push(['wait', 300], ['up'], ['wait', 1000])
  return steps
}
function crept(from: Point, by: Point): Gesture {
  const steps: Gesture = [['move', from.x, from.y], ['wait', 300], ['down'], ['wait', 250]]
  const far = Math.max(Math.abs(by.x), Math.abs(by.y))
  for (let one = 1; one <= far; one++)
    steps.push(['move', from.x + (by.x * one) / far, from.y + (by.y * one) / far], ['wait', 15])
  steps.push(['wait', 300], ['up'], ['wait', 1000])
  return steps
}
function clicked(at: Point, times = 1, right = false): Gesture {
  const steps: Gesture = [
    ['move', at.x, at.y],
    ['wait', 300],
  ]
  for (let one = 0; one < times; one++)
    steps.push([right ? 'rdown' : 'down'], ['wait', 40], [right ? 'rup' : 'up'], ['wait', 80])
  steps.push(['wait', 1200])
  return steps
}
function desktop(name: string): void {
  const file = join(out, name)
  if (process.platform === 'linux') spawnSync('import', ['-window', 'root', file])
  else if (process.platform === 'win32')
    spawnSync('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${file}')`,
    ])
  else spawnSync('screencapture', ['-x', file])
}
const placed = (run: Launched): Promise<Placed> =>
  run.page<Placed>(`
    const invoke = window.__TAURI_INTERNALS__.invoke
    const [at, size, maximized] = await Promise.all(
      ['outer_position', 'outer_size', 'is_maximized'].map((one) => invoke('plugin:window|' + one, { label: 'main' })),
    )
    const scale = devicePixelRatio
    return {
      x: at.x, y: at.y, width: size.width, height: size.height, maximized, scale,
      screen: {
        x: (screen.availLeft ?? 0) * scale, y: (screen.availTop ?? 0) * scale,
        width: screen.availWidth * scale, height: screen.availHeight * scale,
      },
    }`)
const onScreen = async (run: Launched, client: Point): Promise<Point> => {
  const at = await placed(run)
  return { x: at.x + client.x * at.scale, y: at.y + client.y * at.scale }
}
const strip = (run: Launched): Promise<Point & { region: string }> =>
  until('a free spot of a drag region', 10000, async () =>
    run.page<(Point & { region: string }) | null>(`
      const regions = [...document.querySelectorAll('[data-tauri-drag-region]')].filter((one) => one.getAttribute('data-tauri-drag-region') !== 'false')
      for (const one of regions) {
        const box = one.getBoundingClientRect()
        if (box.width < 20 || box.height < 8) continue
        const y = box.y + box.height / 2
        for (let x = box.x + box.width - 20; x > box.x + 8; x -= 6)
          if ([x - 18, x, x + 18].every((spot) => document.elementFromPoint(spot, y) === one)) {
            const style = getComputedStyle(one)
            return { x, y, region: style.getPropertyValue('app-region') || style.getPropertyValue('-webkit-app-region') }
          }
      }
      return null`),
  )
const gap = (run: Launched): Promise<Point & { wide: number }> =>
  until('a narrow free spot of the tab strip', 10000, async () =>
    run.page<(Point & { wide: number }) | null>(`
      const strip = document.querySelector('[data-strip][data-tauri-drag-region]')
      const box = strip.getBoundingClientRect()
      const y = box.y + box.height / 2
      let from = null
      for (let x = Math.ceil(box.x); x <= box.right; x++) {
        const free = document.elementFromPoint(x, y) === strip
        if (free && from === null) from = x
        if (!free && from !== null) {
          if (x - from >= 6 && x - from <= 14) return { x: (from + x - 1) / 2, y, wide: x - from }
          from = null
        }
      }
      return null`),
  )
const heard = (run: Launched): Promise<string[]> =>
  run.page<string[]>(`
    const heard = window.__heard ?? []
    window.__heard = []
    return heard`)
const listen = (run: Launched): Promise<boolean> =>
  run.page<boolean>(`
    window.__heard = []
    for (const kind of ['mousedown', 'mouseup', 'dblclick', 'contextmenu'])
      window.addEventListener(kind, (event) => window.__heard.push(kind + ' ' + (event.target.className || event.target.tagName)), true)
    return true`)
await step('starts', async () => {
  const first = await launch('first')
  runs.first = first
  const clicked = await editorReady(first)
  const facts = await first.page<{ spacesRoot: string }>(`
    const internals = window.__TAURI_INTERNALS__
    return {
      url: location.href,
      label: internals.metadata.currentWebview.label,
      post: typeof window.ipc?.postMessage,
      title: document.title,
      agent: navigator.userAgent,
      spacesRoot: await internals.invoke('spaces_root'),
    }`)
  spacesRoot = facts.spacesRoot
  await first.shot('started.png')
  return { clicked, ...facts }
})
if (runs.first) {
  const run = runs.first
  await step('a note is opened and edited', async () => {
    const { title, ...spot } = await run.page<Point & { title: string }>(`
      const line = [...document.querySelectorAll('.cm-line')].find((one) => one.innerText.startsWith('Your notes'))
      const box = line.getBoundingClientRect()
      return { title: document.title, x: box.x + 40, y: box.y + box.height / 2 }`)
    for (const type of ['mousePressed', 'mouseReleased'])
      await run.cdp.send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 }, run.session)
    await sleep(500)
    await run.cdp.send('Input.insertText', { text: ` ${MARKER} typed in the Electron shell ` }, run.session)
    const file = await until('the note on disk', 30000, async () =>
      walked(spacesRoot).find((one) => one.endsWith('.md') && readFileSync(one, 'utf8').includes(MARKER)),
    )
    await sleep(1500)
    await run.shot('edited.png')
    const asset = await run.page<{ status: number; bytes: number }>(`
      const answer = await fetch(window.__TAURI_INTERNALS__.convertFileSrc(${JSON.stringify(file)}))
      return { status: answer.status, bytes: (await answer.arrayBuffer()).byteLength }`)
    if (asset.status !== 200 && asset.status !== 403) throw new Error(`the asset scheme answered ${asset.status}`)
    return { title, file, text: readFileSync(file, 'utf8').slice(0, 120), asset }
  })
  await step('the automation endpoint names the shell', async () => {
    const pid = await until('automation.json', 30000, async () => endpointPid())
    if (pid !== run.pid) throw new Error(`automation.json names ${pid}, the shell is ${run.pid}`)
    return { pid, core: oneCore(run).pid }
  })
  if (handsOn) {
    await step(
      'the window moves by its tab bar and resizes by its corner under the pointer of the system',
      async () => {
        await listen(run)
        let at = await placed(run)
        if (at.maximized) {
          await run.page(
            `await window.__TAURI_INTERNALS__.invoke('plugin:window|toggle_maximize', { label: 'main' }); return true`,
          )
          await sleep(1500)
          at = await placed(run)
        }
        const done: Record<string, unknown> = { start: at }
        const room = (one: Placed): Point => ({
          x: one.screen.x + one.screen.width - (one.x + one.width),
          y: one.screen.y + one.screen.height - (one.y + one.height),
        })
        if (room(at).x < 0 || room(at).y < 0) {
          const from = await onScreen(run, await strip(run))
          gesture(dragged(from, { x: at.screen.x + 10 - at.x, y: at.screen.y + 10 - at.y }))
          at = await placed(run)
          done.placed = at
          if (room(at).x < 0 || room(at).y < 0)
            throw new Error(`the window does not fit the screen: ${JSON.stringify(at)}`)
        }
        const win = process.platform === 'win32'
        if (win && (room(at).x < 40 || room(at).y < 40)) {
          const left = { x: -120, y: 0 }
          gesture(dragged(await onScreen(run, await strip(run)), left))
          const aside = await placed(run)
          gesture(dragged({ x: aside.x + aside.width / 2, y: aside.y + 2 }, { x: 0, y: 160 }))
          const lower = await placed(run)
          gesture(dragged(await onScreen(run, await strip(run)), { x: 0, y: -90 }))
          done.roomMade = { from: at, aside, lower, heard: await heard(run) }
          at = await placed(run)
          if (aside.x > -80 || lower.height > aside.height - 100 || room(at).x < 40 || room(at).y < 40)
            throw new Error(`the window did not follow its tab bar or its top edge: ${JSON.stringify({ ...done, at })}`)
        }
        const least = { x: 520 * at.scale + 20, y: 400 * at.scale + 20 }
        const shrink = {
          x: win ? -160 : -Math.min(Math.max(200, at.width - at.screen.width * 0.75), at.width - least.x),
          y: -Math.min(Math.max(120, at.height - at.screen.height * 0.6), at.height - least.y),
        }
        const corner = (one: Placed): Point => ({
          x: one.x + one.width + (win ? 3 : -3),
          y: one.y + one.height + (win ? 3 : -3),
        })
        gesture(dragged(corner(at), shrink))
        const shrunk = await placed(run)
        done.shrunk = { by: shrink, now: shrunk, heard: await heard(run) }
        if (at.width - shrunk.width < -shrink.x * 0.6 || at.height - shrunk.height < -shrink.y * 0.6)
          throw new Error(`the corner did not shrink the window: ${JSON.stringify(done)}`)
        desktop('drag-shrunk.png')
        const free = room(shrunk)
        const by = {
          x: free.x > 160 ? 140 : -Math.min(140, shrunk.x - shrunk.screen.x),
          y: free.y > 100 ? 80 : -Math.min(80, shrunk.y - shrunk.screen.y),
        }
        const grip = await strip(run)
        gesture(dragged(await onScreen(run, grip), by))
        const moved = await placed(run)
        done.moved = { grip, by, now: moved, heard: await heard(run) }
        if (Math.abs(moved.x - shrunk.x - by.x) > 20 || Math.abs(moved.y - shrunk.y - by.y) > 20)
          throw new Error(`the window did not follow its tab bar: ${JSON.stringify(done)}`)
        desktop('drag-moved.png')
        const space = room(moved)
        const grow = { x: Math.min(120, space.x - 10), y: Math.min(80, space.y - 10) }
        if (grow.x < 40 || grow.y < 30) throw new Error(`no room to grow the window: ${JSON.stringify(done)}`)
        gesture(dragged(corner(moved), grow))
        const grown = await placed(run)
        done.grown = { by: grow, now: grown, heard: await heard(run) }
        if (grown.width - moved.width < grow.x * 0.6 || grown.height - moved.height < grow.y * 0.6)
          throw new Error(`the corner did not grow the window: ${JSON.stringify(done)}`)
        desktop('drag-grown.png')
        const slim = { x: -(grown.width - 620 * grown.scale), y: 0 }
        gesture(dragged(corner(grown), slim))
        const slimmed = await placed(run)
        const tight = await gap(run)
        gesture(crept(await onScreen(run, tight), { x: 60, y: 30 }))
        const crawled = await placed(run)
        done.narrow = { slimmed, tight, crawled, heard: await heard(run) }
        const off = Math.max(Math.abs(crawled.x - slimmed.x - 60), Math.abs(crawled.y - slimmed.y - 30))
        if (slimmed.width > 660 * slimmed.scale || off > 20)
          throw new Error(`a narrow window did not follow the gap beside its tab: ${JSON.stringify(done)}`)
        desktop('drag-narrow.png')
        gesture(dragged(corner(crawled), { x: Math.min(-slim.x, room(crawled).x - 12), y: 0 }))
        await run.shot('drag-grown-page.png')
        return done
      },
    )
    await step('a double click on the tab bar fills the screen and a second one gives the window back', async () => {
      const before = await placed(run)
      gesture(clicked(await onScreen(run, await strip(run)), 2))
      const full = await until('the window to fill the screen', 8000, async () => {
        const now = await placed(run)
        return now.maximized && now
      })
      const first = await heard(run)
      desktop('drag-maximized.png')
      gesture(clicked(await onScreen(run, await strip(run)), 2))
      const back = await until('the window to come back', 8000, async () => {
        const now = await placed(run)
        return !now.maximized && now
      })
      if (Math.abs(back.width - before.width) > 20 || Math.abs(back.height - before.height) > 20)
        throw new Error(`the window came back at another size: ${JSON.stringify({ before, back })}`)
      return { before, full, back, heard: { first, second: await heard(run) } }
    })
    await step('a button in the tab bar takes a click', async () => {
      const target = await run.page<(Point & { label: string }) | null>(`
        const buttons = [...document.querySelectorAll('[data-tauri-drag-region] button')]
        for (const one of buttons.sort((a, b) => (b.getAttribute('aria-label') === 'New tab') - (a.getAttribute('aria-label') === 'New tab'))) {
          const box = one.getBoundingClientRect()
          const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
          if (box.width < 6 || box.height < 6 || !one.contains(document.elementFromPoint(at.x, at.y))) continue
          window.__pressed = []
          one.addEventListener('click', (event) => {
            window.__pressed.push(event.isTrusted)
            event.preventDefault()
            event.stopImmediatePropagation()
          }, { capture: true, once: true })
          return { ...at, label: one.getAttribute('aria-label') ?? one.innerText }
        }
        return null`)
      if (!target) throw new Error('no button in a drag region')
      gesture(clicked(await onScreen(run, target)))
      const pressed = await run.page<boolean[]>(`return window.__pressed`)
      if (!pressed.includes(true))
        throw new Error(`${target.label} did not hear the click: ${JSON.stringify(await heard(run))}`)
      return { target, pressed, heard: await heard(run) }
    })
    await step('a right click on the tab bar reaches the page', async () => {
      gesture(clicked(await onScreen(run, await strip(run)), 1, true))
      const said = await heard(run)
      await run.page(
        `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true`,
      )
      if (!said.some((one) => one.startsWith('contextmenu'))) throw new Error(`the page heard ${JSON.stringify(said)}`)
      return said
    })
  }
  if (mac)
    await step("the traffic lights sit in Orden's bar", async () => {
      const at = await placed(run)
      const facts = await run.page<{ outer: number; inner: number; regions: number }>(`
        return { outer: outerHeight, inner: innerHeight, regions: document.querySelectorAll('[data-tauri-drag-region]').length }`)
      const points = [at.x, at.y, at.width, 160 * at.scale].map((one) => Math.round(one / at.scale))
      const shot = spawnSync('screencapture', ['-x', `-R${points.join(',')}`, join(out, 'titlebar.png')], {
        encoding: 'utf8',
      })
      desktop('titlebar-screen.png')
      if (facts.outer - facts.inner > 4)
        throw new Error(`a title bar of the system sits above the page: ${JSON.stringify(facts)}`)
      return { ...facts, at, captured: shot.status, said: shot.stderr }
    })
  await step('a page is refused its location and given the microphone', async () => {
    const said = await run.page<Record<string, string>>(`
      const location = await new Promise((done) =>
        navigator.geolocation.getCurrentPosition(
          () => done('given'),
          (error) => done('refused ' + error.code),
          { timeout: 15000 },
        ),
      )
      let microphone
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        microphone = 'given ' + stream.getAudioTracks().length
        for (const track of stream.getTracks()) track.stop()
      } catch (error) {
        microphone = 'refused ' + error.name
      }
      return {
        location,
        locationState: (await navigator.permissions.query({ name: 'geolocation' })).state,
        microphone,
        microphoneState: (await navigator.permissions.query({ name: 'microphone' })).state,
      }`)
    if (said.location !== 'refused 1' || said.locationState !== 'denied')
      throw new Error(`the location was not refused: ${JSON.stringify(said)}`)
    if (!said.microphone?.startsWith('given') || said.microphoneState !== 'granted')
      throw new Error(`the microphone was not given: ${JSON.stringify(said)}`)
    if (mac) {
      const plist = join(bundle, 'Contents', 'Info.plist')
      const asked = spawnSync('plutil', ['-extract', 'NSMicrophoneUsageDescription', 'raw', plist], {
        encoding: 'utf8',
      })
      if (!asked.stdout.trim()) throw new Error(`${plist} does not say why Orden asks for the microphone`)
      return { ...said, plist: asked.stdout.trim() }
    }
    return said
  })
  await step('what the shell cannot do yet is refused without a crash', async () => {
    const tried = await run.page<Record<string, unknown>>(`
      const invoke = window.__TAURI_INTERNALS__.invoke
      const calls = {
        drag: () => invoke('plugin:window|start_dragging', { label: 'main' }),
        web: () => invoke('web_open', {
          tab: 'drive-probe',
          url: 'https://example.com/',
          pane: { x: 300, y: 60, width: 600, height: 400 },
          ground: null,
          revived: { place: null, trail: [], at: 0 },
          profile: { store: null, private: true, pass: false },
        }),
      }
      const tried = {}
      for (const [name, call] of Object.entries(calls)) {
        try {
          tried[name] = { answered: (await call()) ?? null }
        } catch (error) {
          tried[name] = { refused: String(error) }
        }
      }
      return tried`)
    await sleep(1500)
    if (coresOf(run.pid).length !== 1) throw new Error(`the core is gone after ${JSON.stringify(tried)}`)
    if (!(await run.page<boolean>(`return !!document.querySelector('.cm-content')`)))
      throw new Error('the page is gone')
    await run.shot('refused.png')
    return tried
  })
  await step('a second launch hands its note to the first window', async () => {
    const code = await handed(linked('Second', SECOND))
    const text = await shown(run, SECOND)
    const pages = await pagesOf(run)
    if (pages !== 1) throw new Error(`${pages} windows after the second launch`)
    oneCore(run)
    await run.shot('second.png')
    return { code, text, pages }
  })
  await step('closing the window ends the shell and the core', async () => {
    const running = family(run.pid)
    pids = [run.pid, ...running.map((one) => one.pid)]
    oneCore(run)
    const began = Date.now()
    void run.cdp
      .send(
        'Runtime.evaluate',
        { expression: `window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' })` },
        run.session,
      )
      .catch(() => null)
    let stays = false
    if (process.platform === 'darwin') {
      await until('the window to close', 20000, async () => {
        const { targetInfos } = (await run.cdp.send('Target.getTargets')) as { targetInfos: { type: string }[] }
        return !targetInfos.some((one) => one.type === 'page')
      })
      await sleep(1000)
      stays = run.child?.exitCode === null
      if (!stays) throw new Error('on a Mac the app stays when its last window closes, and this one left')
      run.child?.kill('SIGTERM')
    }
    const code = await Promise.race([run.exit, sleep(30000).then(() => 'still running' as const)])
    if (code !== 0) throw new Error(`the shell ended with ${String(code)}`)
    await gone('the processes of the first run', pids, 15000)
    return { code, stays, processes: pids.length, ms: Date.now() - began }
  })
}
await step('a note named on the command line opens at launch', async () => {
  const run = await launch('again', mac ? [] : [linked('Argv', ARGV)])
  runs.again = run
  await editorReady(run)
  if (mac && spawnSync('open', ['-a', bundle, linked('Argv', ARGV)]).status !== 0)
    throw new Error(`${bundle} was not handed the link`)
  const text = await shown(run, ARGV)
  await sleep(1000)
  await run.shot('restarted.png')
  const file = walked(spacesRoot).find((one) => one.endsWith('.md') && readFileSync(one, 'utf8').includes(MARKER))
  if (!file) throw new Error('the note is no longer on disk')
  const reports = await run.page<unknown[]>(`return await window.__TAURI_INTERNALS__.invoke('crash_reports_waiting')`)
  if (reports.length) throw new Error(`the closed run left crash reports: ${JSON.stringify(reports).slice(0, 400)}`)
  return { title: await run.page<string>(`return document.title`), text, file }
})
if (runs.again) {
  const run = runs.again
  await step('a restart from the app comes back', async () => {
    const portFile = join(ownConfig, 'shell', 'DevToolsActivePort')
    const old = existsSync(portFile) ? readFileSync(portFile, 'utf8') : ''
    const core = oneCore(run).pid
    void run.page(`window.__TAURI_INTERNALS__.invoke('plugin:process|restart'); return true`).catch(() => null)
    const code = await Promise.race([run.exit, sleep(30000).then(() => 'still running' as const)])
    if (code !== 0) throw new Error(`the restarted shell ended with ${String(code)}`)
    await gone('the core before the restart', [core], 15000)
    const pid = await until('the shell after the restart in automation.json', 60000, async () => {
      const said = endpointPid()
      return said && said !== run.pid && alive([said]).length > 0 ? said : null
    })
    const address = await until('the DevTools of the shell after the restart', 30000, async () => {
      const said = existsSync(portFile) ? readFileSync(portFile, 'utf8') : ''
      const [port, path] = said.split(/\r?\n/)
      return said !== old && port && path ? `ws://127.0.0.1:${port}${path}` : null
    })
    const back = await attached(address, { child: null, pid, log: [], exit: new Promise(() => undefined) })
    runs.back = back
    await editorReady(back)
    const text = await shown(back, ARGV)
    oneCore(back)
    const reports = await back.page<unknown[]>(
      `return await window.__TAURI_INTERNALS__.invoke('crash_reports_waiting')`,
    )
    if (reports.length) throw new Error(`the restart left crash reports: ${JSON.stringify(reports).slice(0, 400)}`)
    await back.shot('relaunched.png')
    return { before: run.pid, after: pid, text }
  })
}
const last = runs.back ?? runs.again
if (last) {
  const run = last
  await step('a killed renderer is reported', async () => {
    const before = new Set(walked(crashFolder))
    void run.cdp.send('Page.crash', {}, run.session).catch(() => null)
    const began = Date.now()
    const report = await until('the report of the ended page', 30000, async () =>
      walked(crashFolder)
        .filter((one) => !before.has(one) && one.endsWith('.json') && !one.endsWith('.ongoing.json'))
        .map((one) => JSON.parse(readFileSync(one, 'utf8')) as Record<string, unknown>)
        .find((one) => one.process === 'renderer'),
    )
    const engine = String((report.system as { engine?: unknown } | undefined)?.engine)
    if (!engine.startsWith('Electron')) throw new Error(`the report names the engine ${engine}`)
    await sleep(1000)
    const core = oneCore(run).pid
    return { kind: report.kind, title: report.title, reason: report.reason, engine, core, ms: Date.now() - began }
  })
  await step('a killed shell takes the core with it', async () => {
    const running = family(run.pid)
    oneCore(run)
    const began = Date.now()
    process.kill(run.pid, 'SIGKILL')
    await gone('the processes of the killed shell', [run.pid, ...running.map((one) => one.pid)], 20000)
    return { processes: running.length, ms: Date.now() - began }
  })
}
await step('the Tauri app is left alone', async () => {
  const userData = join(places.config, IDENTIFIER, 'shell')
  const own = join(places.data, IDENTIFIER, 'Spaces')
  if (!existsSync(userData) || readdirSync(userData).length === 0)
    throw new Error(`the shell keeps nothing in ${userData}`)
  if (!samePath(spacesRoot, own)) throw new Error(`the spaces are in ${spacesRoot}, not in ${own}`)
  if (snapshot() !== before) throw new Error(`a folder of the Tauri app changed:\n${before}\n---\n${snapshot()}`)
  return {
    userData,
    spacesRoot,
    untouched: tauriPlaces.map((place) => `${place}: ${existsSync(place) ? 'as it was' : 'absent'}`),
    seeded: !!sandbox,
  }
})
for (const run of [runs.first, runs.again, runs.back]) {
  run?.cdp.close()
  if (run && alive([run.pid]).length) process.kill(run.pid, 'SIGKILL')
}
save()
console.error(failed.length ? `RESULT: FAIL (${failed.join(', ')})` : 'RESULT: PASS')
process.exit(failed.length ? 1 : 0)
