import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { IDENTIFIER, X11 } from '../src/names.ts'
import { clicked, crept, desktop, dragged, gesture, keys, mac, osa, pixels, uia, win } from './system.ts'
import type { Gesture, Point } from './system.ts'

const TAURI = 'so.orden.Orden'
const FORMER =
  /const FORMER: &str = "(\w+)";/.exec(
    readFileSync(
      join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri', 'crates', 'base', 'src', 'former_spaces.rs'),
      'utf8',
    ),
  )?.[1] ?? ''
const DRIVE_BORN = Date.now() - 1000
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
const DOWNLOADS = join(out, 'downloads')
const env: NodeJS.ProcessEnv = {
  ...process.env,
  ORDEN_USAGE: 'off',
  ORDEN_ELECTRON_TRACE: '1',
  ORDEN_DOWNLOADS_DIR: DOWNLOADS,
}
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
        "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine,@{n='Born';e={[DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()}} | ConvertTo-Json -Compress",
      ],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    )
    const all = JSON.parse(said.stdout) as {
      ProcessId: number
      ParentProcessId: number
      CommandLine: string | null
      Born: number | null
    }[]
    return all
      .filter((one) => (one.Born ?? 0) >= DRIVE_BORN)
      .map((one) => ({ pid: one.ProcessId, parent: one.ParentProcessId, command: one.CommandLine ?? '' }))
  }
  const said = spawnSync('ps', ['-axo', 'pid=,ppid=,stat=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 })
  return said.stdout
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null && !match[3]!.startsWith('Z'))
    .map((match) => ({ pid: Number(match![1]), parent: Number(match![2]), command: match![4]! }))
}
function x11Asked(pid: number): void {
  if (process.platform !== 'linux') return
  const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(/[\0\s]+/)
  if (!argv.includes(X11)) throw new Error(`the shell ${pid} runs without ${X11}: ${argv.join(' ')}`)
}
function family(root: number): Running[] {
  const all = processes()
  const found: Running[] = []
  const seen = new Set([root])
  const walk = (parent: number): void => {
    for (const one of all.filter((each) => each.parent === parent && !seen.has(each.pid))) {
      seen.add(one.pid)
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
const documentPage = (url: string): boolean => url.startsWith('tauri://localhost') && !url.includes('quick-add')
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
    return targetInfos.find((one) => one.type === 'page' && documentPage(one.url))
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
async function late(): Promise<never> {
  await sleep(300000)
  throw new Error('the step took more than five minutes')
}
async function step(name: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    results[name] = (await Promise.race([run(), late()])) ?? true
    console.error(`[drive] ${name}: ${JSON.stringify(results[name]).slice(0, 600)}`)
    save()
    return true
  } catch (error) {
    results[name] = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) }
    failed.push(name)
    const latest = runs.back ?? runs.again ?? runs.first
    await Promise.race([latest?.shot(`failed-${failed.length}.png`).catch(() => null), sleep(5000)])
    desktop(join(out, `failed-${failed.length}-desktop.png`))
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
const WEB_TITLE = 'A page in an element'
const DOWNLOADED = 'Words fetched by a web page.'
const PARTS_TITLE = 'Parts of a page'
let siteAt: string | null = null
async function sited(): Promise<string> {
  if (siteAt) return siteAt
  const site = createServer((asked, answer) => {
    if (asked.url === '/file.txt') {
      answer.setHeader('content-type', 'text/plain')
      answer.setHeader('content-disposition', 'attachment; filename="fetched words.txt"')
      answer.end(DOWNLOADED)
      return
    }
    const login = `<form action="/in" method="post"><input name="username" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>Sign in</button></form>`
    if (asked.url === '/inner') {
      answer.setHeader('content-type', 'text/html')
      answer.end(`<!doctype html><title>Inner</title>${login}`)
      return
    }
    if (asked.url === '/parts') {
      const { port } = site.address() as AddressInfo
      answer.setHeader('content-type', 'text/html')
      answer.end(
        `<!doctype html><title>${PARTS_TITLE}</title><body style="margin:0;height:200vh">${login}<select id="pick" style="margin:40px;font-size:20px"><option value="one">One</option><option value="two">Two</option><option value="three">Three</option></select><iframe src="http://localhost:${port}/inner" style="width:400px;height:160px"></iframe><p><a id="out" href="https://example.com/dragged" style="font-size:28px">A link to drag out</a></p>`,
      )
      return
    }
    if (asked.url === '/cookie') answer.setHeader('set-cookie', 'kept=1; Max-Age=86400; Path=/')
    answer.setHeader('content-type', 'text/html')
    answer.end(
      `<!doctype html><title>${WEB_TITLE}</title><body style="background:#1e1e1e;color:#eee"><script>window.born = performance.timeOrigin</script>${asked.url ?? ''}<p>lodestar one</p><p>lodestar two</p><p>lodestar three</p>`,
    )
  })
  await new Promise<void>((ready) => site.listen(0, '127.0.0.1', ready))
  site.unref()
  siteAt = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
  return siteAt
}
const linked = (name: string, words: string): string =>
  `orden://new?name=${encodeURIComponent(name)}&content=${encodeURIComponent(words)}`
const shown = (run: Launched, words: string): Promise<string> =>
  until(`${words} in the editor`, 45000, async () =>
    run.page<string | null>(`
      const found = [...document.querySelectorAll('.cm-content')].find((one) => one.innerText.includes(${JSON.stringify(words)}))
      return found ? found.innerText.slice(0, 200) : null`),
  )
async function proceeds(run: Launched, address: string): Promise<string> {
  const was = await inApp<string | null>(`return orden.workspace.active?.id ?? null`)
  const tab = await inApp<string>(`return orden.workspace.openPage(${JSON.stringify(address)})`)
  try {
    await until("the page saying the site can't prove who it is", 30000, async () =>
      run.page<boolean>(
        `return [...document.querySelectorAll('.card button')].some((one) => one.innerText.trim() === 'Continue')`,
      ),
    )
    await run.shot('certificate-failed.png')
    await run.page(
      `[...document.querySelectorAll('.card button')].find((one) => one.innerText.trim() === 'Continue').click(); return true`,
    )
    return await until('the site after Continue', 30000, async () =>
      run.page<string | null>(`
        const one = document.querySelector('webview[data-web-tab="${tab}"]')
        try {
          if (!one || one.isLoading()) return null
        } catch {
          return null
        }
        const said = await one.executeJavaScript('document.body.innerText').catch(() => '')
        return said === 'secure' ? said : null`),
    )
  } finally {
    await inApp(
      `orden.workspace.close(${JSON.stringify(tab)}); if (${JSON.stringify(was)}) orden.workspace.activate(${JSON.stringify(was)}); return true`,
    ).catch(() => undefined)
  }
}
const bundle = resolve(shell, '..', '..', '..')
async function handed(link?: string): Promise<number | null> {
  if (mac) return spawnSync('open', ['-a', bundle, ...(link ? [link] : [])]).status
  const second = started('second', link ? [link] : [])
  const code = await Promise.race([second.exit, sleep(20000).then(() => 'still running' as const)])
  if (code === 'still running') second.child.kill('SIGKILL')
  if (code !== 0) throw new Error(`the second launch ended with ${String(code)}: ${second.log.join('').slice(-400)}`)
  return code
}
async function pagesOf(run: Launched): Promise<number> {
  const { targetInfos } = (await run.cdp.send('Target.getTargets')) as { targetInfos: { type: string; url: string }[] }
  return targetInfos.filter((one) => one.type === 'page' && documentPage(one.url)).length
}
function oneCore(run: Launched): Running {
  const cores = coresOf(run.pid)
  if (cores.length !== 1) throw new Error(`${cores.length} cores run under the shell ${run.pid}`)
  return cores[0]!
}
interface Placed extends Point {
  width: number
  height: number
  maximized: boolean
  scale: number
  screen: Point & { width: number; height: number }
}
const placedNow = (run: Launched): Promise<Placed> =>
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
async function placed(run: Launched): Promise<Placed> {
  let still = 0
  let last = await placedNow(run)
  return until('the window to come to rest', 15000, async () => {
    const now = await placedNow(run)
    still = JSON.stringify(now) === JSON.stringify(last) ? still + 1 : 0
    last = now
    return still >= 3 && now
  })
}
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
interface Answer {
  value?: unknown
  error?: string
}
let questions = 0
async function asking(run: Launched, command: string, payload: object): Promise<() => Promise<Answer | null>> {
  const name = `answer${++questions}`
  await run.page(`
    window.__answers ??= {}
    window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(payload)}).then(
      (value) => (window.__answers.${name} = { value: value ?? null }),
      (error) => (window.__answers.${name} = { error: String(error) }),
    )
    return true`)
  return () => run.page<Answer | null>(`return window.__answers.${name} ?? null`)
}
async function answerOf(run: Launched, command: string, payload: object): Promise<Answer> {
  return until(`an answer to ${command}`, 30000, await asking(run, command, payload))
}
function within(run: Launched): string[] {
  return ['tell application "System Events"', `tell (first process whose unix id is ${run.pid})`]
}
function activate(pid: number): void {
  osa(
    'tell application "System Events"',
    `set frontmost of (first process whose unix id is ${pid}) to true`,
    'end tell',
  )
}
function dialogUp(run: Launched, title: string): boolean {
  if (mac)
    return (
      osa(
        ...within(run),
        'try',
        'return count of sheets of window 1',
        'on error',
        'return 0',
        'end try',
        'end tell',
        'end tell',
      ) !== '0'
    )
  if (win)
    return (
      uia(
        `[bool](Within $root.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, ${run.pid})))` +
          ` | Where-Object { $_.Current.ClassName -eq '#32770' -and $_.Current.Name -eq '${title}' })`,
      ) === 'True'
    )
  return spawnSync('xdotool', ['search', '--onlyvisible', '--name', title]).status === 0
}
async function ownFocus<Done>(run: Launched, work: () => Promise<Done>): Promise<Done> {
  const emulated = (enabled: boolean): Promise<unknown> =>
    run.cdp.send('Emulation.setFocusEmulationEnabled', { enabled }, run.session)
  await emulated(false)
  try {
    return await work()
  } finally {
    await emulated(true)
  }
}
async function dialog(
  run: Launched,
  command: 'save' | 'open',
  options: { title: string; [option: string]: unknown },
  hands: Gesture,
  name: string,
  accept = true,
): Promise<Answer> {
  const answer = await asking(run, `plugin:dialog|${command}`, { options })
  await until(`the dialog ${options.title}`, 30000, async () => {
    const early = await answer()
    if (early) throw new Error(`the dialog ${options.title} answered ${JSON.stringify(early)} before it was seen`)
    return dialogUp(run, options.title)
  })
  await sleep(mac ? 3500 : 1500)
  if (hands.length) gesture(hands)
  desktop(join(out, `dialog-${name}.png`))
  for (let tries = 0; accept && tries < 3 && !(await answer()); tries++) {
    gesture(keys('return'))
    await sleep(1500)
  }
  return until(`the answer of the dialog ${options.title}`, 10000, answer).catch((error: unknown) => {
    desktop(join(out, `dialog-${name}-stuck.png`))
    throw error
  })
}
async function elsewhere(): Promise<ChildProcess | null> {
  if (mac) spawnSync('open', ['-a', 'TextEdit'])
  else if (win) gesture(keys('cmd+d'))
  else {
    const other = spawn('xmessage', ['-center', 'Another app'], { stdio: 'ignore' })
    await sleep(1500)
    spawnSync('xdotool', ['search', '--onlyvisible', '--class', 'xmessage', 'windowactivate'])
    return other
  }
  return null
}
function front(): string {
  if (mac) return osa('tell application "System Events" to get name of first process whose frontmost is true')
  if (win)
    return uia(
      `Add-Type 'using System;using System.Runtime.InteropServices;using System.Text;public class Front{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);}'; $s = New-Object System.Text.StringBuilder 200; [void][Front]::GetClassName([Front]::GetForegroundWindow(), $s, 200); "$s"`,
    )
  return spawnSync('xdotool', ['getactivewindow', 'getwindowname'], { encoding: 'utf8' }).stdout.trim()
}
const LAYOUT = `
import Carbon
let wanted = CommandLine.arguments[1]
func named(_ one: TISInputSource) -> String { Unmanaged<CFString>.fromOpaque(TISGetInputSourceProperty(one, kTISPropertyInputSourceID)).takeUnretainedValue() as String }
let all = TISCreateInputSourceList(nil, true).takeRetainedValue() as! [TISInputSource]
let found = all.first { named($0) == wanted }!
print(TISEnableInputSource(found), TISSelectInputSource(found))
RunLoop.current.run(until: Date(timeIntervalSinceNow: 1))
print(named(TISCopyCurrentASCIICapableKeyboardLayoutInputSource().takeRetainedValue()))
`
function layout(id: string): string {
  const source = join(out, 'layout.swift')
  writeFileSync(source, LAYOUT)
  const said = spawnSync('swift', [source, id], { encoding: 'utf8' })
  if (said.status !== 0) throw new Error(`the layout was not chosen: ${said.stderr}`)
  return said.stdout.trim()
}
function trayIcon(run: Launched): Point | null {
  const spot = (said: string): Point | null => {
    const [x, y] = said.split(/[ ,]+/).map(Number)
    return x !== undefined && y !== undefined && said ? { x, y } : null
  }
  if (mac) {
    if (osa(...within(run), 'get (count of menu bars)', 'end tell', 'end tell') === '1') return null
    const said = osa(
      ...within(run),
      'set {x, y} to position of menu bar item 1 of menu bar 2',
      'set {w, h} to size of menu bar item 1 of menu bar 2',
      'return ((x + w div 2) as text) & " " & ((y + h div 2) as text)',
      'end tell',
      'end tell',
    )
    return spot(said)
  }
  const shown = (name: string): Point | null => {
    const said = uia(`
      $trays = Tops | Where-Object { $_.Current.ClassName -in 'Shell_TrayWnd', 'TopLevelWindowForOverflowXamlIsland' } | ForEach-Object { Within $_ } | Where-Object { $_.Current.ClassName -like 'SystemTray*' }
      $one = $trays | Where-Object { ($_.Current.Name -replace '[^A-Za-z ]', '').Trim() -eq '${name}' } | Select-Object -First 1
      if ($one) { Middle $one } else { "none: $(($trays | ForEach-Object { $_.Current.Name }) -join ' / ')" }
    `)
    traysSeen = said
    return said.startsWith('none') ? null : spot(said)
  }
  promoted = uia(`
    Get-ChildItem 'HKCU:\\Control Panel\\NotifyIconSettings' -ErrorAction SilentlyContinue | ForEach-Object {
      $said = Get-ItemProperty $_.PSPath
      if ($said.ExecutablePath -like '*electron.exe') { Set-ItemProperty $_.PSPath -Name IsPromoted -Value 1 -Type DWord; 'promoted' }
    }
  `)
  const icon = shown('Orden')
  if (icon) return icon
  const more = shown('Show Hidden Icons')
  if (!more) return null
  gesture(clicked(more))
  const hidden = shown('Orden')
  if (!hidden) gesture(keys('escape'))
  return hidden
}
let traysSeen = ''
let promoted = ''
function trayRows(run: Launched): (Point & { text: string })[] {
  const said = mac
    ? osa(
        ...within(run),
        'set told to ""',
        'repeat with one in menu items of menu 1 of menu bar item 1 of menu bar 2',
        'set {x, y} to position of one',
        'set {w, h} to size of one',
        'set told to told & ((x + w div 2) as text) & " " & ((y + h div 2) as text) & " " & (name of one as text) & linefeed',
        'end repeat',
        'return told',
        'end tell',
        'end tell',
      )
    : uia(`
        $items = $root.FindAll('Descendants', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem)))
        foreach ($one in $items) { "$(Middle $one) $($one.Current.Name)" }
      `)
  return said
    .split(/\r?\n/)
    .map((line) => /^(-?\d+) (-?\d+) (.*)$/.exec(line.trim()))
    .filter((match) => match !== null)
    .map((match) => ({ x: Number(match[1]), y: Number(match[2]), text: match[3]! }))
}
const NOTICE_GROUP = 'orden.notices'
const toastsOf = (): string[] =>
  uia(`
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
    foreach ($one in [Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory('${IDENTIFIER}')) { $one.Group + ' ' + $one.Tag }
  `)
    .split(/\r?\n/)
    .filter(Boolean)
function centre(words = '', act: '' | 'choice' | 'group' = ''): string {
  return osa(
    'tell application "System Events"',
    'tell process "NotificationCenter"',
    'set told to ""',
    'set holder to missing value',
    'repeat with shown in windows',
    'set everything to entire contents of shown',
    'repeat with k from 1 to count of everything',
    'set one to item k of everything',
    'set {r, n, a} to {"", "", ""}',
    'try',
    'set r to (role of one) as text',
    'end try',
    'try',
    'set n to (name of one) as text',
    'end try',
    'try',
    'set a to (name of actions of one) as text',
    'end try',
    'if a contains "AXPress" and r is "AXGroup" then set holder to one',
    `if "${act}" is "choice" and a contains ("Name:${words}" & linefeed) then`,
    'repeat with each in (actions of one)',
    'set chosen to (name of each as text)',
    `if chosen starts with ("Name:${words}" & linefeed) then`,
    'perform each',
    'return "did " & chosen',
    'end if',
    'end repeat',
    'end if',
    `if "${act}" is "group" and n contains "${words}" and holder is not missing value then`,
    'perform action "AXPress" of holder',
    'return "did press " & n',
    'end if',
    'set told to told & r & " | " & n & " | " & a & linefeed',
    'end repeat',
    'end repeat',
    'return told',
    'end tell',
    'end tell',
  )
}
async function centreUp(): Promise<boolean> {
  if (spawnSync('pgrep', ['-x', 'NotificationCenter']).status === 0) return false
  const user = `gui/${process.getuid?.() ?? 501}`
  spawnSync('launchctl', ['enable', `${user}/com.apple.notificationcenterui.agent`])
  spawnSync('launchctl', ['bootstrap', user, '/System/Library/LaunchAgents/com.apple.notificationcenterui.plist'])
  await until(
    'the Notification Center of the system',
    20000,
    async () => spawnSync('pgrep', ['-x', 'NotificationCenter']).status === 0,
  )
  return true
}
function noticeInSystem(title: string): string | null {
  if (win) {
    const listed = toastsOf()
    return listed.some((one) => one.startsWith(NOTICE_GROUP)) ? listed.join(' / ') : null
  }
  if (mac) {
    return (
      centre()
        .split('\n')
        .find((one) => one.includes(title)) ?? null
    )
  }
  const said = spawnSync('dunstctl', ['history'], { encoding: 'utf8' })
  const history = JSON.parse(said.stdout || '{"data":[[]]}') as {
    data: { summary: { data: string }; appname: { data: string } }[][]
  }
  const found = history.data[0]?.find((one) => one.summary.data === title)
  return found ? `${found.appname.data}: ${found.summary.data}` : null
}
async function trayStep(
  run: Launched,
  visible: () => Promise<boolean>,
  hide: () => Promise<void>,
  done: Record<string, unknown>,
): Promise<unknown> {
  done.absent = trayIcon(run)
  await answerOf(run, 'tray_keep', { on: true, words: { show: 'Open the drive', quit: 'Quit the drive' } })
  await sleep(2000)
  await hide()
  const icon = await until('the tray icon', 30000, async () => trayIcon(run)).catch((error: unknown) => {
    throw new Error(`${String(error)}: ${traysSeen} (${promoted})`)
  })
  desktop(join(out, 'tray.png'))
  gesture(clicked(icon))
  await until('the window after a click on the tray icon', 10000, visible)
  await hide()
  const again = await until('the tray icon', 20000, async () => trayIcon(run))
  gesture(clicked(again, 1, true))
  await sleep(1000)
  desktop(join(out, 'tray-menu.png'))
  done.rows = trayRows(run)
  const row = (done.rows as (Point & { text: string })[]).find((one) => one.text === 'Open the drive')
  if (!row) throw new Error(`the tray menu shows ${JSON.stringify(done)}`)
  gesture(clicked(row))
  await until('the window after a row of the tray menu', 10000, visible)
  await answerOf(run, 'tray_keep', { on: false, words: { show: 'Open', quit: 'Quit' } })
  await sleep(2000)
  done.gone = trayIcon(run)
  if (done.absent || done.gone) throw new Error(`a tray icon nobody asked for: ${JSON.stringify(done)}`)
  return { ...done, icon }
}
const EVAL_SECRET = createHash('sha256').update(MARKER).digest('hex')
mkdirSync(ownConfig, { recursive: true })
writeFileSync(join(ownConfig, 'automation.json'), JSON.stringify({ port: 0, secret: EVAL_SECRET, eval: true, pid: 0 }))
async function inApp<Value>(code: string): Promise<Value> {
  const { port } = JSON.parse(readFileSync(join(ownConfig, 'automation.json'), 'utf8')) as { port: number }
  const answer = await fetch(`http://127.0.0.1:${port}/`, {
    method: 'POST',
    headers: { authorization: `Bearer ${EVAL_SECRET}`, 'content-type': 'application/json' },
    body: JSON.stringify({ verb: 'eval', args: { code, yes: true }, rest: [] }),
  })
  const said = (await answer.json()) as { ok?: boolean; value?: Value; error?: string }
  if (!said.ok) throw new Error(`the app's eval said ${JSON.stringify(said).slice(0, 300)}`)
  return said.value as Value
}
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
    x11Asked(pid)
    return { pid, core: oneCore(run).pid }
  })
  await step('the window moves by its tab bar and resizes by its corner under the pointer of the system', async () => {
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
      if (room(at).x < 0 || room(at).y < 0) throw new Error(`the window does not fit the screen: ${JSON.stringify(at)}`)
    }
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
    let shrunk = await placed(run)
    done.shrunk = { by: shrink, now: shrunk, heard: await heard(run) }
    if (at.width - shrunk.width < -shrink.x * 0.6 || at.height - shrunk.height < -shrink.y * 0.6)
      throw new Error(`the corner did not shrink the window: ${JSON.stringify(done)}`)
    desktop(join(out, 'drag-shrunk.png'))
    if (mac) {
      gesture(dragged(await onScreen(run, await strip(run)), { x: 140, y: 60 }))
      const from = shrunk
      shrunk = await placed(run)
      done.offTheEdge = { from, now: shrunk }
    }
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
    desktop(join(out, 'drag-moved.png'))
    const space = room(moved)
    const grow = { x: Math.min(120, space.x - 10), y: Math.min(80, space.y - 10) }
    if (grow.x < 40 || grow.y < 30) throw new Error(`no room to grow the window: ${JSON.stringify(done)}`)
    gesture(dragged(corner(moved), grow))
    const grown = await placed(run)
    done.grown = { by: grow, now: grown, heard: await heard(run) }
    if (grown.width - moved.width < grow.x * 0.6 || grown.height - moved.height < grow.y * 0.6)
      throw new Error(`the corner did not grow the window: ${JSON.stringify(done)}`)
    desktop(join(out, 'drag-grown.png'))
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
    desktop(join(out, 'drag-narrow.png'))
    const widen = Math.min(-slim.x, room(crawled).x - 12)
    gesture(dragged(corner(crawled), { x: widen, y: 0 }))
    const widened = await placed(run)
    done.widened = { by: widen, now: widened }
    if (widened.width - crawled.width < widen * 0.6)
      throw new Error(`the corner did not widen the narrow window: ${JSON.stringify(done)}`)
    await run.shot('drag-grown-page.png')
    return done
  })
  await step('a double click on the tab bar fills the screen and a second one gives the window back', async () => {
    const before = await placed(run)
    gesture(clicked(await onScreen(run, await strip(run)), 2))
    const full = await until('the window to fill the screen', 8000, async () => {
      const now = await placed(run)
      return now.maximized && now
    })
    const first = await heard(run)
    desktop(join(out, 'drag-maximized.png'))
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
  if (mac)
    await step("the traffic lights sit in Orden's bar", async () => {
      const at = await placed(run)
      const facts = await run.page<{ outer: number; inner: number; regions: number }>(`
        return { outer: outerHeight, inner: innerHeight, regions: document.querySelectorAll('[data-tauri-drag-region]').length }`)
      const points = [at.x, at.y, at.width, 160 * at.scale].map((one) => Math.round(one / at.scale))
      const shot = spawnSync('screencapture', ['-x', `-R${points.join(',')}`, join(out, 'titlebar.png')], {
        encoding: 'utf8',
      })
      desktop(join(out, 'titlebar-screen.png'))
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
  await step('dialogs of the system save a file, open one, choose a folder and are cancelled', () =>
    ownFocus(run, async () => {
      const folder = join(out, 'picked')
      const chosen = join(out, 'chosen')
      for (const one of [folder, chosen]) {
        rmSync(one, { recursive: true, force: true })
        mkdirSync(one, { recursive: true })
      }
      const name = `${MARKER}-saved.md`
      const file = join(folder, name)
      const other = join(chosen, 'Inside.md')
      const opened = join(folder, 'Open me.md')
      writeFileSync(opened, '# Open me\n')
      const write = (path: string): Promise<Answer> => answerOf(run, 'write_note', { path, content: 'saved words' })
      const done: Record<string, unknown> = { before: await write(file) }
      if (!('error' in (done.before as Answer)))
        throw new Error(`a file nobody chose was written: ${JSON.stringify(done)}`)
      const all = mac ? 'cmd+a' : 'control+a'
      done.saved = await dialog(
        run,
        'save',
        {
          title: 'Drive saves',
          defaultPath: join(folder, 'Named.md'),
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        },
        [...keys(all), ['wait', 800], ['write', mac ? name : file], ['wait', 800]],
        'saved',
      )
      if (!samePath(String((done.saved as Answer).value), file)) throw new Error(`saved as ${JSON.stringify(done)}`)
      done.after = await write(file)
      if (readFileSync(file, 'utf8') !== 'saved words')
        throw new Error(`the chosen file was not written: ${JSON.stringify(done)}`)
      done.cancelled = await dialog(
        run,
        'save',
        { title: 'Drive cancels', defaultPath: other },
        keys('escape'),
        'cancelled',
        false,
      )
      if ((done.cancelled as Answer).value !== null) throw new Error(`a cancelled dialog said ${JSON.stringify(done)}`)
      done.opened = await dialog(
        run,
        'open',
        { title: 'Drive opens', defaultPath: folder, filters: [{ name: 'Markdown', extensions: ['md'] }] },
        mac
          ? [
              ...keys('cmd+shift+g'),
              ['wait', 1500],
              ['write', opened],
              ['wait', 800],
              ...keys('return'),
              ['wait', 1500],
            ]
          : [...(win ? keys(all) : []), ['write', opened], ['wait', 500]],
        'opened',
      )
      if (!samePath(String((done.opened as Answer).value), opened)) throw new Error(`opened ${JSON.stringify(done)}`)
      done.outside = await write(other)
      if (!('error' in (done.outside as Answer)))
        throw new Error(`a file in a folder nobody chose was written: ${JSON.stringify(done)}`)
      done.folder = await dialog(
        run,
        'open',
        { title: 'Drive chooses', directory: true, defaultPath: chosen },
        [],
        'folder',
      )
      if (!samePath(String((done.folder as Answer).value), chosen)) throw new Error(`chose ${JSON.stringify(done)}`)
      done.inside = await write(other)
      if (readFileSync(other, 'utf8') !== 'saved words')
        throw new Error(`the chosen folder cannot be written: ${JSON.stringify(done)}`)
      return done
    }),
  )
  await step('a hotkey brings up quick add from another app, and no longer once it is let go', async () => {
    const done: Record<string, unknown> = {}
    const held = (key: string | null): Promise<Answer> => answerOf(run, 'quick_add_key', { key })
    const up = (): Promise<boolean> =>
      run.page<boolean>(
        `return await window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'orden-quick-add' }).catch(() => false)`,
      )
    const away = async (): Promise<void> => {
      if (!(await up())) return
      gesture(keys('escape'))
      await until('quick add to go', 10000, async () => !(await up()))
    }
    done.held = await held('Control+Alt+K')
    if ((done.held as Answer).value !== 'Control+Alt+K')
      throw new Error(`the key was not held: ${JSON.stringify(done)}`)
    done.before = front()
    const other = await elsewhere()
    await sleep(2500)
    done.front =
      process.platform === 'linux' &&
      (await answerOf(run, 'plugin:window|is_minimized', { label: 'main' })).value === true
        ? 'minimized'
        : front()
    gesture(keys('control+alt+k'))
    await until('quick add', 20000, up)
    await sleep(1500)
    desktop(join(out, 'quick-add.png'))
    const { targetInfos } = (await run.cdp.send('Target.getTargets')) as {
      targetInfos: { url: string; targetId: string }[]
    }
    const quick = targetInfos.filter((one) => one.url.includes('quick-add'))
    done.pages = quick.map((one) => one.url)
    await away()
    if (mac) {
      await held('Control+Alt+Y')
      done.layout = layout('com.apple.keylayout.German')
      await sleep(2000)
      gesture(keys('control+alt+16'))
      await sleep(1500)
      done.american = await up()
      gesture(keys('control+alt+6'))
      done.german = await until('quick add under a German layout', 10000, up).catch(String)
      await away()
      done.back = layout('com.apple.keylayout.US')
      await sleep(1500)
    }
    done.gone = await held(null)
    gesture(keys('control+alt+k'))
    await sleep(2000)
    done.after = await up()
    other?.kill()
    for (const one of quick) await run.cdp.send('Target.closeTarget', { targetId: one.targetId })
    if (mac) activate(run.pid)
    else await answerOf(run, 'raise_window', { label: 'main' })
    if (done.front === done.before) throw new Error(`Orden was not left for another app: ${JSON.stringify(done)}`)
    if (done.after) throw new Error(`the key still brings it up: ${JSON.stringify(done)}`)
    if (mac && (done.german !== true || done.american))
      throw new Error(`the key did not follow the layout: ${JSON.stringify(done)}`)
    return done
  })
  if (win || mac)
    await step('a hidden window comes back by its tray icon and by a row of its menu', async () => {
      const done: Record<string, unknown> = {}
      const visible = (): Promise<boolean> =>
        run.page<boolean>(
          `return await window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })`,
        )
      const hide = async (): Promise<void> => {
        const said = await answerOf(run, 'agents_hold', { hide: true })
        if (said.value !== true || (await visible()))
          throw new Error(`the window was not hidden: ${JSON.stringify(said)}`)
      }
      try {
        return await trayStep(run, visible, hide, done)
      } finally {
        if (!(await visible().catch(() => true))) await handed()
      }
    })
  if (mac)
    await step('the menu bar is the one of the app and its rows and keys work', () =>
      ownFocus(run, async () => {
        const done: Record<string, unknown> = {}
        activate(run.pid)
        await sleep(1000)
        const bar = (): string =>
          osa(...within(run), 'get name of every menu bar item of menu bar 1', 'end tell', 'end tell')
        done.bar = await until('the menu bar of the app', 15000, async () => {
          const said = bar()
          return said.includes('Paragraph') && said
        })
        const row = (menu: string, text: string, what: string): string =>
          osa(
            ...within(run),
            `${what} menu item "${text}" of menu 1 of menu bar item "${menu}" of menu bar 1`,
            'end tell',
            'end tell',
          )
        const mark = (): string =>
          osa(
            ...within(run),
            `get value of attribute "AXMenuItemMarkChar" of menu item "Source Mode" of menu 1 of menu bar item "View" of menu bar 1`,
            'end tell',
            'end tell',
          )
        done.app = osa(
          ...within(run),
          'get name of every menu item of menu 1 of menu bar item 2 of menu bar 1',
          'end tell',
          'end tell',
        )
        done.view = osa(
          ...within(run),
          'get name of every menu item of menu 1 of menu bar item "View" of menu bar 1',
          'end tell',
          'end tell',
        )
        desktop(join(out, 'menu-bar.png'))
        done.before = mark()
        row('View', 'Source Mode', 'click')
        done.ticked = await until('the tick of Source Mode', 10000, async () => mark() !== done.before && mark())
        row('View', 'Source Mode', 'click')
        await until('the tick of Source Mode to go', 10000, async () => mark() === done.before)
        await run.page(`document.querySelector('.cm-content').focus(); return true`)
        const selection = (): Promise<string> => run.page<string>(`return String(getSelection())`)
        const empty = await selection()
        gesture(keys('cmd+a'))
        await sleep(800)
        done.selected = { empty, all: await selection() }
        gesture(keys('cmd+q'))
        await sleep(2500)
        done.afterTap = { alive: alive([run.pid]).length, page: await pagesOf(run) }
        if (done.afterTap === null || alive([run.pid]).length !== 1)
          throw new Error(`a tap of Cmd+Q quit the app: ${JSON.stringify(done)}`)
        if (String(done.view).includes('Enter Full Screen'))
          throw new Error(`a row of the system is in the View menu: ${JSON.stringify(done.view)}`)
        if (!(String(done.app).includes('Quit Orden') && (done.selected as { all: string }).all.length > 50))
          throw new Error(`the rows or the keys are missing: ${JSON.stringify(done)}`)
        return done
      }),
    )
  await step('misspelt words are underlined, in the languages chosen', async () => {
    const done: Record<string, unknown> = {}
    const write = async (words: string): Promise<void> => {
      await run.page(`
        document.querySelector('#drive-words')?.remove()
        const field = document.createElement('textarea')
        field.id = 'drive-words'
        field.spellcheck = true
        field.style.cssText = 'position:fixed;left:20px;top:120px;width:560px;height:60px;z-index:99999;font:24px sans-serif;background:white;color:black'
        document.body.append(field)
        field.focus()
        return true`)
      await run.cdp.send('Input.insertText', { text: words }, run.session)
    }
    const underlined = async (): Promise<number> => {
      const { data } = await run.cdp.send(
        'Page.captureScreenshot',
        { format: 'png', clip: { x: 20, y: 120, width: 560, height: 60, scale: 1 } },
        run.session,
      )
      const shot = pixels(Buffer.from(data, 'base64'))
      let red = 0
      for (let y = 0; y < shot.height; y++)
        for (let x = 0; x < shot.width; x++) {
          const [r, g, b] = shot.at(x, y) as [number, number, number]
          if (r > 150 && g < 120 && b < 120) red++
        }
      return red
    }
    const seen = async (words: string, wrong: boolean): Promise<number> => {
      let red = 0
      await until(`${words} ${wrong ? 'underlined' : 'left plain'}`, 60000, async () => {
        await write(`${words} `)
        await sleep(2000)
        red = await underlined()
        return wrong === red > 20
      }).catch((error: unknown) => {
        throw new Error(`${String(error)}: ${red} red pixels, ${JSON.stringify(done)}`)
      })
      return red
    }
    try {
      done.wrong = await seen('mispeltt', true)
      await run.shot('spelling-wrong.png')
      done.right = await seen('window', false)
      if (process.platform === 'linux') {
        done.germanInEnglish = await seen('Zusammenfassung', true)
        done.told = await answerOf(run, 'spell_languages', { languages: ['de-DE'] })
        done.germanInGerman = await seen('Zusammenfassung', false)
        done.wrongInGerman = await seen('Zusamenfasung', true)
        done.both = await answerOf(run, 'spell_languages', { languages: ['de-DE', 'en-US'] })
        done.englishAndGerman = await seen('Zusammenfassung window', false)
      }
      return done
    } finally {
      await run.page(`document.querySelector('#drive-words')?.remove(); return true`)
    }
  })
  await step('a notice reaches the system, and on macOS a click on it or on a reminder reaches the page', async () => {
    const title = `${MARKER} notice`
    const done: Record<string, unknown> = {}
    await run.page(`
      window.__heard = { notice: [], reminder: [] }
      const internals = window.__TAURI_INTERNALS__
      for (const kind of ['notice', 'reminder'])
        await internals.invoke('plugin:event|listen', {
          event: 'orden://' + kind,
          target: { kind: 'Any' },
          handler: internals.transformCallback((said) => window.__heard[kind].push(said.payload ?? null)),
        })
      return true`)
    if (mac) done.centreStarted = await centreUp()
    const show = async (id: string): Promise<void> => {
      const shown = await answerOf(run, 'notice_show', {
        notice: { id, tag: 'drive-notice', title, body: 'A notice of the drive', from: '', silent: true, reply: null },
      })
      if (shown.error) throw new Error(`notice_show: ${shown.error}`)
    }
    let id = '00ff00ff00ff0d01'
    await show(id)
    if (mac) {
      const asked = await until('the notice or the question whether it may be shown', 30000, async () => {
        const told = centre()
        return told.includes(title) ? 'none' : told.includes('Name:Allow') && told
      })
      if (asked !== 'none') {
        done.asked = asked
          .split('\n')
          .filter((one) => one.includes('Orden'))
          .join(' / ')
        const allowed = centre('Allow', 'choice')
        done.allowed = allowed
        if (!allowed.startsWith('did')) throw new Error(`Allow was not taken: ${asked.slice(0, 2000)}`)
        await sleep(2000)
        id = '00ff00ff00ff0d02'
        await show(id)
      }
    }
    const on = await until('the notice in the system', 30000, async () => noticeInSystem(title)).catch(
      (error: unknown) => {
        throw new Error(
          `${String(error)}: ${JSON.stringify(done)} ${mac ? centre().slice(0, 3000) : win ? toastsOf().join(' / ') : ''}`,
        )
      },
    )
    desktop(join(out, 'notice.png'))
    done.seen = on
    if (win)
      done.named = uia(
        `(Get-ItemProperty 'HKCU:\\Software\\Classes\\AppUserModelId\\${IDENTIFIER}' -ErrorAction SilentlyContinue).DisplayName`,
      )
    if (!mac) return done
    const heard = (kind: 'notice' | 'reminder') => run.page<unknown[]>(`return window.__heard.${kind}`)
    const press = async (words: string, again: (round: number) => Promise<void>, patience: number) => {
      let pressed = ''
      for (let round = 0; round < 3 && !pressed.startsWith('did press'); round++) {
        if (round) await again(round)
        pressed = await until(`the banner of ${words} to press`, patience, async () => {
          const said = centre(words, 'group')
          return said.startsWith('did press') && said
        }).catch(() => 'no banner')
      }
      return pressed
    }
    const failed = async (what: string, error: unknown) => {
      desktop(join(out, `${what}-click.png`))
      done.helpers = spawnSync('ps', ['-axo', 'pid,ppid,command'], { encoding: 'utf8' })
        .stdout.split('\n')
        .filter((one) => /orden-(core|notify)/.test(one))
      done.said = run.log
        .join('')
        .split('\n')
        .filter((one) => /notif|opened:/.test(one))
        .slice(-20)
      return new Error(`${String(error)}: ${JSON.stringify(done)}`)
    }
    done.pressed = await press(
      title,
      async (round) => {
        id = `00ff00ff00ff0d1${String(round)}`
        await show(id)
      },
      10000,
    )
    done.heard = await until('the click on the notice in the page', 20000, async () => {
      const said = await heard('notice')
      return said.length ? said : null
    }).catch(async (error: unknown) => {
      throw await failed('notice', error)
    })
    if (!JSON.stringify(done.heard).includes(`"id":"${id}","act":"open"`))
      throw new Error(`the page heard ${JSON.stringify(done.heard)}`)
    const words = { done: 'Done', snooze: 'Snooze', minutes: '15 min', hour: '1 h', tomorrow: 'Tomorrow' }
    const ring = Math.ceil((Date.now() + 15_000) / 60_000) * 60_000
    const reminder = {
      id: 'd0d0d0d0d0d0d0d1',
      at: ring,
      title: `${MARKER} reminder`,
      body: 'A reminder of the drive',
      space: '',
      path: '',
      hash: '',
      line: 0,
    }
    const planned = await answerOf(run, 'reminders_set', { reminders: [reminder], words })
    if (planned.value !== true) throw new Error(`reminders_set: ${JSON.stringify(planned)}`)
    done.rings = new Date(ring).toISOString()
    done.reminderPressed = await press(
      reminder.title,
      async () => {
        await sleep(1000)
      },
      ring - Date.now() + 45_000,
    )
    done.reminderHeard = await until('the click on the reminder in the page', 20000, async () => {
      const said = await heard('reminder')
      return said.length && run.log.join('').includes(`a click on reminder ${reminder.id} came back`) ? said : null
    }).catch(async (error: unknown) => {
      throw await failed('reminder', error)
    })
    const cleared = await answerOf(run, 'reminders_set', { reminders: [], words })
    if (cleared.value !== true) throw new Error(`reminders_set []: ${JSON.stringify(cleared)}`)
    return done
  })
  await step('a to-do due tomorrow is handed on as a reminder at nine, and taken back once done', async () => {
    const title = `${MARKER} to-do`
    const id = `drive-${MARKER}`
    const day = new Date()
    const tomorrow = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    const due = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
      .map((one, at) => String(one).padStart(at ? 2 : 4, '0'))
      .join('-')
    const at = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 9, 0).getTime()
    const put = (done: boolean) =>
      run.page<boolean>(`
        const now = Date.now()
        const stamp = (Math.floor(now).toString(36).padStart(9, '0').slice(-9)) + '-0000-drive'
        const fields = { kind: 'todo', title: ${JSON.stringify(title)}, deadline: ${JSON.stringify(due)}, done: ${String(done)}, order: 0, created: now }
        const item = { id: ${JSON.stringify(id)}, fields, stamps: Object.fromEntries(Object.keys(fields).map((key) => [key, stamp])), dirty: [] }
        const db = await new Promise((done, failed) => {
          const asked = indexedDB.open('orden-todos')
          asked.onsuccess = () => done(asked.result)
          asked.onerror = () => failed(asked.error)
        })
        await new Promise((done, failed) => {
          const tx = db.transaction('items', 'readwrite')
          tx.objectStore('items').put(item)
          tx.oncomplete = done
          tx.onerror = () => failed(tx.error)
        })
        db.close()
        const told = new BroadcastChannel('orden-todos:')
        told.postMessage('changed')
        told.close()
        return true
      `)
    const kept = () => {
      const file = join(ownConfig, 'reminders.json')
      const list = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { title?: string; at?: number }[]) : []
      return list.find((one) => one.title === title) ?? null
    }
    const scheduled = () =>
      uia(
        `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
        ([Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${IDENTIFIER}').GetScheduledToastNotifications() | ForEach-Object { $_.Content.GetXml() }) -join ' / '`,
      ).includes(title)
    if (!(await put(false))) throw new Error('the to-do was not written')
    const planned = await until('the reminder in reminders.json', 30000, async () => kept())
    if (planned.at !== at)
      throw new Error(`the reminder is at ${String(planned.at)}, not at nine tomorrow (${String(at)})`)
    const system = win ? await until('the scheduled toast', 30000, async () => scheduled()) : null
    if (!(await put(true))) throw new Error('the to-do was not ticked')
    await until('the reminder to leave reminders.json', 30000, async () => !kept())
    const left = win ? await until('the scheduled toast to go', 30000, async () => !scheduled()) : null
    return { due, planned, system, left }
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
  await step('a web page opens in its tab as an element of the window, apart from the app', async () => {
    const url = await sited()
    try {
      await handed(url)
      const placed = await until('the page in its tab', 60000, async () =>
        run.page<Record<string, unknown> | null>(`
          const view = document.querySelector('webview')
          const tab = [...document.querySelectorAll('.tab')].find((one) => one.innerText.includes(${JSON.stringify(WEB_TITLE)}))
          if (!view || !tab) return null
          const box = view.getBoundingClientRect()
          const hole = document.querySelector('.hole[data-web-tab="' + view.dataset.webTab + '"]').getBoundingClientRect()
          return { partition: view.getAttribute('partition'), inLayer: view.parentElement.dataset.webLayer === '',
            fits: Math.abs(box.width - hole.width) < 1 && Math.abs(box.height - hole.height) < 1 && box.width > 100 }`),
      )
      if (placed.partition !== 'persist:web' || placed.inLayer !== true || placed.fits !== true)
        throw new Error(`the page is not filling its hole on the shared web data: ${JSON.stringify(placed)}`)
      const inside = (): Promise<Record<string, unknown>> =>
        run.page(`return document.querySelector('webview').executeJavaScript(
          '({ born: window.born, ipc: typeof window.ipc, internals: typeof window.__TAURI_INTERNALS__, shell: typeof window.ordenShell, agent: navigator.userAgent, node: typeof require })')`)
      const first = await inside()
      if (
        first.ipc !== 'undefined' ||
        first.internals !== 'undefined' ||
        first.shell !== 'undefined' ||
        first.node !== 'undefined'
      )
        throw new Error(`the page reaches the app: ${JSON.stringify(first)}`)
      if (String(first.agent).includes('Electron')) throw new Error(`the page is told Electron: ${String(first.agent)}`)
      await run.shot('web-tab.png')
      const tabs = (): Promise<(Point & { web: boolean; active: boolean })[]> =>
        run.page(`return [...document.querySelectorAll('.tab .pick[data-tab]')].map((one) => {
          const box = one.getBoundingClientRect()
          return { x: box.x + box.width / 2, y: box.y + box.height / 2, active: !!one.closest('.tab.active'),
            web: one.closest('.tab').innerText.includes(${JSON.stringify(WEB_TITLE)}) }
        })`)
      const press = async (web: boolean): Promise<void> => {
        const one = (await tabs()).find((each) => each.web === web)
        if (!one) throw new Error(`no ${web ? 'web' : 'note'} tab in the strip: ${JSON.stringify(await tabs())}`)
        for (const type of ['mousePressed', 'mouseReleased'])
          await run.cdp.send(
            'Input.dispatchMouseEvent',
            { type, x: one.x, y: one.y, button: 'left', clickCount: 1 },
            run.session,
          )
        await until(`the ${web ? 'web' : 'note'} tab chosen`, 10000, async () =>
          (await tabs()).some((each) => each.web === web && each.active),
        )
        await sleep(800)
      }
      await press(false)
      await press(true)
      const again = await inside()
      if (again.born !== first.born)
        throw new Error(`the page loaded again after a tab switch: ${JSON.stringify(again)}`)
      const refused = await run.page<string>(`
        const view = document.createElement('webview')
        view.setAttribute('partition', 'persist:orden')
        view.setAttribute('src', ${JSON.stringify(url)})
        view.style.cssText = 'position:fixed;left:0;top:0;width:50px;height:50px'
        document.body.append(view)
        const said = await new Promise((done) => {
          view.addEventListener('dom-ready', () => done('attached'), { once: true })
          setTimeout(() => done('refused'), 5000)
        })
        view.remove()
        return said`)
      if (refused !== 'refused') throw new Error('a page on a partition Orden does not name was let in')
      return { url, placed, first, again: again.born, refused }
    } finally {
      await run.shot('web-tab-end.png')
    }
  })
  await step(
    "a request a filter list names is blocked in a web page, and the page's own requests are not",
    async () => {
      const url = await sited()
      const inPage = (code: string): string =>
        `await document.querySelector('webview').executeJavaScript(${JSON.stringify(code)}, true)`
      const tried = (address: string): string =>
        `fetch(${JSON.stringify(address)}, { mode: 'no-cors', cache: 'no-store' }).then(() => 'loaded', (error) => String(error))`
      const listed = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'
      const own = await run.page<string>(`return ${inPage(tried(`${url}cookie`))}`)
      const blocked = await run.page<string>(`return ${inPage(tried(listed))}`)
      const told = await until('the shell to tell of the block', 10000, async () =>
        run.log.join('').includes(`blocked: xhr ${listed}`) ? true : null,
      )
      if (own !== 'loaded' || blocked === 'loaded') throw new Error(`the page saw ${JSON.stringify({ own, blocked })}`)
      return { own, blocked, told }
    },
  )
  await step("an app key pressed inside a web page is the app's", async () => {
    const finds = `[...document.querySelectorAll('.findbar')].filter((one) => one.getBoundingClientRect().width > 0).length`
    const page = await run.page<Point | null>(`
      const view = document.querySelector('webview')
      if (!view) return null
      const box = view.getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }`)
    if (!page) throw new Error('no web page to press keys in')
    gesture(clicked(await onScreen(run, page)))
    const focused = await until('the page to take the keyboard', 10000, async () =>
      run.page<boolean>(`return document.activeElement?.localName === 'webview'`),
    )
    const before = await run.page<number>(`return ${finds}`)
    gesture(keys(mac ? 'cmd+f' : 'control+f'))
    const after = await until("the app's find bar", 10000, async () =>
      run.page<number>(`return ${finds} > ${before} ? ${finds} : 0`),
    )
    gesture(keys('escape'))
    return { focused, before, after }
  })
  await step("the page's find and its menu are the app's", async () => {
    const page = await run.page<Point | null>(`
      const view = document.querySelector('webview')
      if (!view) return null
      const box = view.getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height * 0.75 }`)
    if (!page) throw new Error('no web page to find in')
    gesture(clicked(await onScreen(run, page)))
    gesture(keys(mac ? 'cmd+f' : 'control+f'))
    await until('the find field to take the keyboard', 10000, async () =>
      run.page<boolean>(`return !!document.activeElement?.closest('.findbar')`),
    )
    await run.cdp.send('Input.insertText', { text: 'lodestar' }, run.session)
    const found = await until('three matches', 15000, async () =>
      run.page<string | null>(`
        const said = [...document.querySelectorAll('.findbar')].map((one) => one.innerText).join(' ')
        return / of 3\\b/.test(said) ? said.replace(/\\s+/g, ' ').slice(0, 80) : null`),
    )
    gesture(keys('escape'))
    gesture(clicked(await onScreen(run, page), 1, true))
    const rows = await until('the page menu', 10000, async () =>
      run.page<string[] | null>(`
        const rows = [...document.querySelectorAll('.menu[role="menu"] [role="menuitem"]')].map((one) => one.innerText.trim())
        return ['Reload', 'Inspect'].every((name) => rows.some((one) => one.startsWith(name))) ? rows : null`),
    )
    gesture(keys('escape'))
    return { found, rows }
  })
  await step("a key pressed in a note is the note's while a web page is open", async () => {
    const finds = `[...document.querySelectorAll('.findbar')].filter((one) => one.getBoundingClientRect().width > 0).length`
    const was = await inApp<string | null>(`
      const ws = orden.workspace
      const note = ws.tabs.find((each) => each.kind === 'note')
      if (!note) throw new Error('no note tab')
      const was = ws.activeTabId ?? null
      ws.activate(note.id)
      return was`)
    try {
      const spot = await until('the text of the note', 10000, async () =>
        run.page<Point | null>(`
          const line = [...document.querySelectorAll('.cm-content .cm-line')].find((one) => one.innerText.trim() && one.getBoundingClientRect().width > 40)
          if (!line) return null
          const box = line.getBoundingClientRect()
          return { x: box.x + 20, y: box.y + box.height / 2 }`),
      )
      gesture(clicked(await onScreen(run, spot)))
      await until('the note to take the keyboard', 10000, async () =>
        run.page<boolean>(`return !!document.activeElement?.closest('.cm-content')`),
      )
      const before = await run.page<number>(`return ${finds}`)
      gesture(keys(mac ? 'cmd+f' : 'control+f'))
      const after = await until("the note's find bar", 10000, async () =>
        run.page<number>(`return ${finds} > ${before} ? ${finds} : 0`),
      )
      return { before, after }
    } finally {
      gesture(keys('escape'))
      if (was) await inApp(`orden.workspace.activate(${JSON.stringify(was)}); return true`)
      await sleep(800)
    }
  })
  await step("a web page's dialogs, questions, leaving and new windows are asked in the app", async () => {
    const inPage = (code: string): string =>
      `document.querySelector('webview').executeJavaScript(${JSON.stringify(code)}, true)`
    const press = async (label: string): Promise<string> =>
      until(`the ${label} button`, 15000, async () =>
        run.page<string | null>(`
          const one = [...document.querySelectorAll('.ask button')].find((each) => each.innerText.trim() === ${JSON.stringify(label)})
          if (!one) return null
          const said = one.closest('.ask').innerText.replace(/\\s+/g, ' ').slice(0, 120)
          one.click()
          return said`),
      )
    const asking = async (code: string): Promise<void> => {
      await run.page(`window.__heard = null
        ${inPage(code)}.then((value) => { window.__heard = { value } }, (error) => { window.__heard = { error: String(error) } })
        return true`)
    }
    const heard = async <Value>(what: string): Promise<Value> => {
      const said = await until(`the page to hear ${what}`, 15000, async () =>
        run.page<{ value?: Value; error?: string } | null>(`return window.__heard`),
      ).catch(async (error: unknown) => {
        const shown = await run.page<string[]>(`
          return [...document.querySelectorAll('[role="alertdialog"]')].map((one) => {
            const said = one.innerText.replace(/\\s+/g, ' ').slice(0, 120)
            const buttons = [...one.querySelectorAll('button')]
            ;(buttons.find((each) => each.innerText.trim() === 'Cancel') ?? buttons.at(-1))?.click()
            return said
          })`)
        throw new Error(`${String(error)}; asks on screen: ${JSON.stringify(shown)}`)
      })
      if (said.error !== undefined) throw new Error(`the page's ${what} failed: ${said.error}`)
      return said.value as Value
    }
    await asking('alert("Orden asks first"), "closed"')
    const alerted = await press('OK')
    const closed = await heard<string>('the alert closed')
    await asking('confirm("Leave it?")')
    const confirmed = await press('Cancel')
    const confirm = await heard<boolean>('the confirm answer')
    await asking('Notification.requestPermission()')
    const asked = await press('Allow')
    const allowed = await heard<string>('the permission')
    await asking('prompt("Your name?", "Ada")')
    const prompting = await press('OK')
    const named = await heard<string | null>('the prompt answer')
    if (closed !== 'closed' || confirm || allowed !== 'granted' || named !== 'Ada')
      throw new Error(`the page heard ${JSON.stringify({ closed, confirm, allowed, named })}`)
    const tabs = (): Promise<number> =>
      run.page<number>(`return document.querySelectorAll('.tab .pick[data-tab]').length`)
    const before = await tabs()
    await sleep(5500)
    await run.page(`return ${inPage('window.open(location.origin + "/unasked"), true')}`)
    const blocked = await until('the pop-up blocked strip', 15000, async () =>
      run.page<string | null>(`
        const one = [...document.querySelectorAll('.unplayable')].find((each) => each.innerText.includes('Pop-up blocked'))
        return one && one.getBoundingClientRect().width > 0 ? one.innerText.replace(/\\s+/g, ' ') : null`),
    )
    if ((await tabs()) !== before) throw new Error('a window opened that no press of the person asked for')
    await run.page(`document.querySelector('.unplayable [aria-label="Close"]')?.click(); return true`)
    const address = (): Promise<string> => run.page<string>(`return document.querySelector('webview').getURL()`)
    const was = await address()
    await run.page(
      `return ${inPage('onbeforeunload = (event) => { event.preventDefault(); event.returnValue = "" }, true')}`,
    )
    await run.page(`return ${inPage('location.href = location.origin + "/left", true')}`)
    const stay = await press('Stay')
    await sleep(1500)
    const stayed = await address()
    if (stayed !== was) throw new Error(`the page was left although the person stayed: ${stayed}`)
    await run.page(`return ${inPage('location.href = location.origin + "/left", true')}`)
    const leave = await press('Leave')
    const left = await until('the page left', 15000, async () => {
      const now = await address()
      return now.endsWith('/left') ? now : null
    })
    const button = await run.page<Point>(`
      await ${inPage(
        `const one = document.createElement('button'); one.style.cssText = 'position:fixed;inset:0;opacity:0.5'; one.onclick = () => { open(location.origin + '/opened'); one.remove() }; document.body.append(one); true`,
      )}
      const box = document.querySelector('webview').getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }`)
    gesture(clicked(await onScreen(run, button)))
    const after = await until('a tab for the window a press opened', 15000, async () => {
      const now = await tabs()
      return now > before ? now : null
    })
    return { alerted, confirmed, asked, allowed, prompting, named, blocked, stay, leave, left, tabs: [before, after] }
  })
  await step("a web page's download lands in the downloads folder, and its cookie is kept", async () => {
    const url = await sited()
    const inPage = (code: string): string =>
      `await document.querySelector('webview').executeJavaScript(${JSON.stringify(code)}, true)`
    await run.page(`return ${inPage(`fetch(${JSON.stringify(`${url}cookie`)}).then(() => document.cookie)`)}`)
    await run.page(`return ${inPage(`location.href = ${JSON.stringify(`${url}file.txt`)}, true`)}`)
    const file = join(DOWNLOADS, 'fetched words.txt')
    await until(
      'the download on disk',
      30000,
      async () => existsSync(file) && readFileSync(file, 'utf8') === DOWNLOADED,
    )
    const listed = await until('the download done in the list', 15000, async () =>
      run.page<unknown[] | null>(`
        const all = await window.ordenShell.web('downloads', {})
        return all.some((one) => one.name === 'fetched words.txt' && one.state === 'done') ? all : null`),
    )
    const cookie = await run.page<string>(`return ${inPage('document.cookie')}`)
    if (!cookie.includes('kept=1')) throw new Error(`the page has no cookie: ${cookie}`)
    return { file, listed, cookie }
  })
  await step(
    "a web page keeps its state when its tab moves to another pane, and Orden's layers draw over it",
    async () => {
      const url = await sited()
      const inPage = (code: string): string =>
        `await document.querySelector('webview[data-web-tab="' + window.__webTab + '"]').executeJavaScript(${JSON.stringify(code)}, true)`
      const tab = await inApp<string>(`
      const ws = orden.workspace
      const one = ws.tabs.find((each) => each.kind === 'web' && (orden.pages.addressOf(each.id) ?? '').startsWith(${JSON.stringify(url)}))
      if (!one) throw new Error('no web tab of the site')
      ws.activate(one.id)
      return one.id`)
      await run.page(`window.__webTab = ${JSON.stringify(tab)}; return true`)
      await until('the page shown', 15000, async () =>
        run.page<boolean>(
          `return getComputedStyle(document.querySelector('webview[data-web-tab="${tab}"]')).visibility !== 'hidden'`,
        ),
      )
      const before = await run.page<{ born: number; typed: string }>(
        `return ${inPage(
          `document.body.style.background = '#00ff00'; document.body.insertAdjacentHTML('beforeend', '<input id="k">'); document.getElementById('k').value = 'typed words'; ({ born: window.born, typed: document.getElementById('k').value })`,
        )}`,
      )
      const pane = await inApp<string>(`
      const ws = orden.workspace
      const right = ws.panes.split('row', ws.panes.focusedId)
      if (!right) throw new Error('no pane to the right')
      ws.moveTab(${JSON.stringify(tab)}, right.id)
      ws.activate(${JSON.stringify(tab)})
      return right.id`)
      await sleep(1500)
      const after = await run.page<{ born: number; typed: string }>(
        `return ${inPage(`({ born: window.born, typed: document.getElementById('k')?.value })`)}`,
      )
      if (after.born !== before.born || after.typed !== before.typed)
        throw new Error(`the page loaded again in the other pane: ${JSON.stringify({ before, after })}`)
      const placed = await run.page<{
        view: [number, number, number, number]
        hole: [number, number, number, number]
      }>(`
      const view = document.querySelector('webview[data-web-tab="${tab}"]').getBoundingClientRect()
      const hole = document.querySelector('.hole[data-web-tab="${tab}"]').getBoundingClientRect()
      return { view: [view.x, view.y, view.width, view.height], hole: [hole.x, hole.y, hole.width, hole.height] }`)
      if (placed.view.some((one, at) => !(Math.abs(one - (placed.hole[at] ?? Number.NaN)) <= 1)))
        throw new Error(`the page is not over its hole: ${JSON.stringify(placed)}`)
      await run.page(
        `window.__asked = document.querySelector('webview[data-web-tab="${tab}"]').executeJavaScript('alert("Orden draws over the page"), "closed"', true); return true`,
      )
      const ask = await until("Orden's question over the page", 15000, async () =>
        run.page<Point | null>(`
        const one = [...document.querySelectorAll('.ask')].find((each) => each.innerText.includes('Orden draws over the page'))
        if (!one) return null
        const box = one.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }`),
      )
      await sleep(500)
      const ratio = await run.page<number>(`return devicePixelRatio`)
      const { data } = (await run.cdp.send('Page.captureScreenshot', { format: 'png' }, run.session)) as {
        data: string
      }
      const png = Buffer.from(data, 'base64')
      writeFileSync(join(out, 'layer-over-page.png'), png)
      const shot = pixels(png)
      const green = (x: number, y: number): boolean => {
        const [r = 0, g = 0, b = 0] = shot.at(Math.round(x * ratio), Math.round(y * ratio))
        return g > 200 && r < 60 && b < 60
      }
      const pageSeen = green(placed.view[0] + 10, placed.view[1] + placed.view[3] - 10)
      const askOver = !green(ask.x, ask.y)
      await run.page(
        `[...document.querySelectorAll('.ask button')].find((one) => one.innerText.trim() === 'OK')?.click(); return true`,
      )
      await run.page(`return await window.__asked`)
      if (!pageSeen || !askOver) throw new Error(`page seen ${pageSeen}, Orden's question drawn over it ${askOver}`)
      return { tab, pane, before, after, placed, pageSeen, askOver }
    },
  )
  await step("a web page's picture, its words and its site's certificate are read by the shell", async () => {
    const contents = await run.page<number>(`return document.querySelector('webview').getWebContentsId()`)
    const picture = await run.page<string>(
      `return (await window.ordenShell.web('shot', { contents: ${contents}, quick: true })) ?? ''`,
    )
    const clip = await run.page<{ title?: string; html?: string }>(
      `return await window.ordenShell.web('clip', { contents: ${contents}, selection: false })`,
    )
    const title = clip.title ?? ''
    const keys = join(tmpdir(), `${MARKER}-cert`)
    mkdirSync(keys, { recursive: true })
    const made = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '2',
        '-keyout',
        join(keys, 'key.pem'),
        '-out',
        join(keys, 'cert.pem'),
        '-subj',
        '/CN=127.0.0.1/O=Orden drive',
      ],
      { encoding: 'utf8' },
    )
    if (made.status !== 0) throw new Error(`no certificate for the drive: ${made.stderr}`)
    const site = createSecureServer(
      { key: readFileSync(join(keys, 'key.pem')), cert: readFileSync(join(keys, 'cert.pem')) },
      (_asked, answer) => answer.end('secure'),
    )
    await new Promise<void>((ready) => site.listen(0, '127.0.0.1', ready))
    try {
      const address = `https://127.0.0.1:${(site.address() as AddressInfo).port}/`
      const proceeded = await proceeds(run, address)
      const said = await run.page<{
        separately: boolean
        chain: { to: { name: string; organization: string[] }; root: boolean }[]
      } | null>(`return await window.ordenShell.web('certificate', { address: ${JSON.stringify(address)} })`)
      const first = said?.chain[0]
      if (!picture.startsWith('data:image/jpeg;base64,') || title !== WEB_TITLE)
        throw new Error(`the page was not read: ${JSON.stringify({ picture: picture.slice(0, 40), clip })}`)
      if (first?.to.name !== '127.0.0.1' || first.to.organization[0] !== 'Orden drive' || !first.root)
        throw new Error(`the certificate was not read: ${JSON.stringify(said)}`)
      return { picture: picture.length, title, certificate: said, proceeded }
    } finally {
      site.close()
      rmSync(keys, { recursive: true, force: true })
    }
  })
  await step('a page is written to a PDF file through the DevTools of a hidden window', async () => {
    const output = join(spacesRoot, `${MARKER}-print.pdf`)
    const said = await inApp<{ error?: string }>(`try {
      await orden.invoke('print_pdf', {
        bytes: new TextEncoder().encode('<!doctype html><h1>Printed by the drive</h1>'),
        output: ${JSON.stringify(output)},
        page: { width: 8.27, height: 11.69, margin: 0.5, landscape: false },
      })
      return {}
    } catch (error) {
      return { error: String(error) }
    }`)
    const written = existsSync(output) ? readFileSync(output) : Buffer.alloc(0)
    rmSync(output, { force: true })
    if (said.error || written.subarray(0, 5).toString() !== '%PDF-')
      throw new Error(`no PDF was written: ${JSON.stringify({ said, head: written.subarray(0, 16).toString() })}`)
    return { bytes: written.length }
  })
  await step(
    "a web page's forms, its select, swipes and pointer reach the app, also from a frame of another site, and a link is dragged out of it",
    async () => {
      const url = `${await sited()}parts`
      const { port } = new URL(url)
      const was = await inApp<string | null>(`return orden.workspace.active?.id ?? null`)
      await run.page(`
        window.__told = []
        window.ordenShell.heard((event, said) => { if (event === 'orden://web-told') window.__told.push(said) })
        return true`)
      interface Told {
        contents: number
        event: string
        said: Record<string, any>
      }
      const told = (): Promise<Told[]> => run.page<Told[]>(`return window.__told`)
      const view = (tab: string): string => `document.querySelector('webview[data-web-tab="${tab}"]')`
      const inPage = <Value>(tab: string, code: string): Promise<Value> =>
        run.page<Value>(`return await ${view(tab)}.executeJavaScript(${JSON.stringify(code)})`)
      const PASS = 'drive-pass'
      await inApp(`await orden.invoke('web_open', { tab: '${PASS}', url: ${JSON.stringify(url)},
        pane: { x: 0, y: 0, width: 10, height: 10 }, ground: null, revived: { place: null, trail: [], at: 0 },
        profile: { store: null, private: false, pass: true } }); return true`)
      const tab = await inApp<string>(`return orden.workspace.openPage(${JSON.stringify(url)})`)
      try {
        await until('the page shown', 30000, async () =>
          run.page<boolean>(`const one = ${view(tab)}
            try {
              return !!one && getComputedStyle(one).visibility !== 'hidden' && !one.isLoading() && one.getTitle() === ${JSON.stringify(PARTS_TITLE)}
            } catch {
              return false
            }`),
        )
        const passed = await run.page<number>(`return ${view(PASS)}.getWebContentsId()`)
        const shown = await run.page<number>(`return ${view(tab)}.getWebContentsId()`)
        const forms = await until('the forms of the page and of its frame', 30000, async () => {
          const pass = (await told()).filter(
            (one) => one.contents === passed && one.event === 'orden://pass-forms' && one.said.forms?.length,
          )
          const top = pass.find((one) => one.said.top === true)?.said
          const framed = pass.find((one) => one.said.top === false)?.said
          return top && framed ? { top, framed } : null
        }).catch(async (error: unknown) => {
          const heard = (await told()).map((one) => ({
            contents: one.contents,
            event: one.event,
            top: one.said.top,
            origin: one.said.origin,
            forms: one.said.forms?.length,
          }))
          throw new Error(`${String(error)}; told by the pages ${JSON.stringify({ passed, shown, heard })}`)
        })
        if (forms.framed.origin !== `http://localhost:${port}` || forms.framed.secure !== true)
          throw new Error(`the frame's forms are told from the wrong place: ${JSON.stringify(forms.framed)}`)
        const fill = (one: Record<string, any>, origin: string): Promise<{ value?: unknown; error?: string }> => {
          const [form] = one.forms as { form: string; fields: { field: string; role: string }[] }[]
          const field = form?.fields.find((each) => each.role === 'username')?.field ?? ''
          return inApp(`try {
            return { value: await orden.invoke('web_pass_fill', { tab: '${PASS}', frame: ${JSON.stringify(one.frame)},
              origin: ${JSON.stringify(origin)}, form: ${JSON.stringify(form?.form)}, values: { ${JSON.stringify(field)}: 'drive-user' }, submit: false }) }
          } catch (error) { return { error: String(error) } }`)
        }
        const filled = await fill(forms.top, forms.top.origin)
        const framedFilled = await fill(forms.framed, forms.framed.origin)
        const refused = await fill(forms.top, 'http://example.com')
        const typed = await inPage<string>(PASS, `document.querySelector('[name=username]').value`)
        if (filled.value !== true || framedFilled.value !== true || typed !== 'drive-user' || !refused.error)
          throw new Error(`Pass did not fill: ${JSON.stringify({ filled, framedFilled, typed, refused })}`)
        await inApp(`await orden.invoke('web_close', { tab: '${PASS}' }); return true`)
        if ((await told()).some((one) => one.contents === shown && one.event.startsWith('orden://pass-')))
          throw new Error('a page opened without Pass told its forms')
        const box = await run.page<{ x: number; y: number; width: number; height: number }>(`
          const box = ${view(tab)}.getBoundingClientRect()
          return { x: box.x, y: box.y, width: box.width, height: box.height }`)
        const pick = await inPage<Point>(
          tab,
          `(() => { const box = document.getElementById('pick').getBoundingClientRect(); return { x: box.x + 10, y: box.y + box.height / 2 } })()`,
        )
        const mouse = async (type: string, at: Point, more: object = {}): Promise<void> => {
          await run.cdp.send(
            'Input.dispatchMouseEvent',
            { type, x: box.x + at.x, y: box.y + at.y, ...more },
            run.session,
          )
        }
        const finger = async (type: string, x: number): Promise<void> => {
          await run.cdp.send(
            'Input.dispatchTouchEvent',
            { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + x, y: box.y + box.height - 60 }] },
            run.session,
          )
        }
        await finger('touchStart', 18)
        for (let at = 1; at <= 6; at++) {
          await finger('touchMove', 18 + at * 20)
          await sleep(16)
        }
        await finger('touchEnd', 138)
        await mouse('mouseMoved', { x: box.width / 3, y: box.height - 40 })
        await sleep(500)
        await mouse('mouseMoved', { x: 16, y: box.height - 40 })
        const mine = async (): Promise<Told[]> => (await told()).filter((one) => one.contents === shown)
        const heard = await until('a swipe and the pointer at the edge', 10000, async () => {
          const swipe = (await mine()).find((one) => one.event === 'orden://web-swipe')
          const pointer = (await mine()).find((one) => one.event === 'orden://web-pointer' && one.said.x < 0.1)
          return swipe && pointer ? { swipe: swipe.said, pointer: pointer.said } : null
        }).catch(async (error: unknown) => {
          throw new Error(
            `${String(error)}; told: ${JSON.stringify((await mine()).map((one) => [one.event, one.said]))}`,
          )
        })
        await mouse('mouseMoved', pick)
        await mouse('mousePressed', pick, { button: 'left', clickCount: 1 })
        await mouse('mouseReleased', pick, { button: 'left', clickCount: 1 })
        await until("Orden's choices for the page's select", 15000, async () =>
          run.page<boolean>(`return !!document.querySelector('ul[aria-label="Choices"] li[role="option"]')`),
        )
        await run.shot('page-select.png')
        await run.page(
          `[...document.querySelectorAll('ul[aria-label="Choices"] li[role="option"]')].find((one) => one.innerText.trim() === 'Two').click(); return true`,
        )
        const chosen = await until('the choice in the page', 10000, async () => {
          const value = await inPage<string>(tab, `document.getElementById('pick').value`)
          return value === 'two' ? value : null
        })
        const link = await inPage<Point>(
          tab,
          `(() => { const box = document.getElementById('out').getBoundingClientRect(); return { x: box.x + 20, y: box.y + box.height / 2 } })()`,
        )
        await run.page(`
          const well = document.createElement('div')
          well.id = 'drive-well'
          well.style.cssText = 'position:fixed;left:0;top:0;width:240px;height:80px;z-index:2147483647;background:#f0f'
          well.addEventListener('dragover', (event) => event.preventDefault())
          well.addEventListener('drop', (event) => {
            event.preventDefault()
            window.__dropped = event.dataTransfer.getData('text/uri-list') || event.dataTransfer.getData('text/plain')
          })
          document.body.append(well)
          return true`)
        const from = await onScreen(run, { x: box.x + link.x, y: box.y + link.y })
        const into = await onScreen(run, { x: 120, y: 40 })
        await ownFocus(run, async () => {
          gesture(crept(from, { x: into.x - from.x, y: into.y - from.y }))
          return true
        })
        const dropped = await until('the link dropped in the app', 10000, async () =>
          run.page<string | null>(`return window.__dropped ?? null`),
        ).finally(() => run.page(`document.getElementById('drive-well')?.remove(); return true`))
        if (!dropped.includes('https://example.com/dragged')) throw new Error(`the drop held ${dropped}`)
        return { forms, filled, framedFilled, refused: refused.error, chosen, heard, dropped }
      } finally {
        await run.shot('page-parts.png')
        await inApp(
          `orden.workspace.close(${JSON.stringify(tab)}); if (${JSON.stringify(was)}) orden.workspace.activate(${JSON.stringify(was)}); return true`,
        ).catch(() => undefined)
      }
    },
  )
  await step("a tab's cookies and site storage are copied into another note's store", async () => {
    const site = await sited()
    const origin = new URL(site).origin
    const store = `note_drive${Date.now().toString(36)}`
    const opened = async (tab: string, from: string, url: string): Promise<void> => {
      await inApp(`await orden.invoke('web_open', { tab: '${tab}', url: ${JSON.stringify(url)},
        pane: { x: 0, y: 0, width: 10, height: 10 }, ground: null, revived: { place: null, trail: [], at: 0 },
        profile: { store: ${JSON.stringify(from)}, private: false, pass: false } }); return true`)
      await until(`the page in ${from}`, 30000, async () =>
        run.page<boolean>(`const one = document.querySelector('webview[data-web-tab="${tab}"]')
          return !!one && !one.isLoading() && one.getURL() === ${JSON.stringify(url)}`),
      )
    }
    const inPage = <Value>(tab: string, code: string): Promise<Value> =>
      run.page<Value>(
        `return await document.querySelector('webview[data-web-tab="${tab}"]').executeJavaScript(${JSON.stringify(code)})`,
      )
    const shut = (tab: string): Promise<unknown> =>
      inApp(`await orden.invoke('web_close', { tab: '${tab}' }); return true`)
    await opened('drive-from', `${store}a`, `${site}cookie`)
    await inPage('drive-from', `localStorage.setItem('carried', 'along'), true`)
    await shut('drive-from')
    const copied = await inApp<Record<string, number>>(
      `return await orden.invoke('web_copy', { from: '${store}a', into: '${store}b', origins: [${JSON.stringify(origin)}] })`,
    )
    await opened('drive-into', `${store}b`, `${site}into`)
    const seen = await inPage<{ cookie: string; kept: string | null }>(
      'drive-into',
      `({ cookie: document.cookie, kept: localStorage.getItem('carried') })`,
    )
    await shut('drive-into')
    const refused = await inApp<string>(
      `return await orden.invoke('web_copy', { from: '${store}a', into: 'space_x', origins: [] }).then(() => 'copied', (error) => String(error))`,
    )
    if (!seen.cookie.includes('kept=1') || seen.kept !== 'along' || copied.origins !== 1 || refused === 'copied')
      throw new Error(`the web data was not copied: ${JSON.stringify({ copied, seen, refused })}`)
    return { copied, seen, refused }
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
        return (await pagesOf(run)) === 0
      })
      await sleep(1000)
      stays = run.child?.exitCode === null
      if (!stays) throw new Error('on a Mac the app stays when its last window closes, and this one left')
      spawnSync('open', ['-a', bundle])
      await until('a window after the app was asked for again', 20000, async () => (await pagesOf(run)) === 1)
      await sleep(4000)
      activate(run.pid)
      await sleep(1000)
      gesture(keys('cmd+q', 1800))
    }
    const code = await Promise.race([run.exit, sleep(30000).then(() => 'still running' as const)])
    if (code !== 0) throw new Error(`the shell ended with ${String(code)}`)
    await gone('the processes of the first run', pids, 15000)
    return { code, stays, processes: pids.length, ms: Date.now() - began }
  })
}
const EXTENSIONS = { inPages: 'Drive in pages', button: 'Drive with a button' }
function extensionsKept(): Record<keyof typeof EXTENSIONS, string> {
  const root = join(ownConfig, 'extensions')
  const made = (name: string, mark: string, more: object) => {
    const der = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' })
    const id = [...createHash('sha256').update(der).digest().subarray(0, 16)]
      .map((byte) => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15)))
      .join('')
    const folder = join(root, id, '1.0')
    mkdirSync(folder, { recursive: true })
    const scripts = [{ matches: ['http://127.0.0.1/*'], js: ['mark.js'], run_at: 'document_end' }]
    const manifest = {
      manifest_version: 3,
      name,
      version: '1.0',
      key: der.toString('base64'),
      content_scripts: scripts,
    }
    writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, ...more }))
    writeFileSync(join(folder, 'mark.js'), `document.documentElement.dataset.${mark} = 'ran'`)
    return id
  }
  const ids = {
    inPages: made(EXTENSIONS.inPages, 'driveInPages', { permissions: ['storage'] }),
    button: made(EXTENSIONS.button, 'driveButton', { action: { default_title: 'Drive' } }),
  }
  const kept = Object.values(ids).map((id) => ({ id, store: 'chrome', version: '1.0', enabled: true, pinned: true }))
  writeFileSync(join(root, 'library.json'), JSON.stringify(kept))
  return ids
}
const extensionIds = extensionsKept()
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
  await step('a web tab comes back after the app was closed, with its cookie', async () => {
    const actives = `[...document.querySelectorAll('.tab.active .pick[data-tab]')].map((one) => one.dataset.tab)`
    const before = await run.page<string[]>(`return ${actives}`)
    const tab = await until('the web tab in the strip', 30000, async () =>
      run.page<Point | null>(`
        const one = [...document.querySelectorAll('.tab .pick[data-tab]')].find((each) => each.closest('.tab').innerText.includes(${JSON.stringify(WEB_TITLE)}))
        if (!one) return null
        const box = one.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }`),
    )
    for (const type of ['mousePressed', 'mouseReleased'])
      await run.cdp.send('Input.dispatchMouseEvent', { type, ...tab, button: 'left', clickCount: 1 }, run.session)
    const cookie = await until('the web tab again', 60000, async () =>
      run.page<string | null>(`
        const view = document.querySelector('webview')
        if (!view) return null
        try {
          return await view.executeJavaScript('document.cookie')
        } catch {
          return null
        }`),
    )
    const now = await run.page<string[]>(`return ${actives}`)
    for (const id of before.filter((one) => !now.includes(one))) {
      const back = await run.page<Point | null>(`
        const one = document.querySelector(${JSON.stringify(`.tab .pick[data-tab="${id}"]`)})
        if (!one) return null
        const box = one.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }`)
      if (back)
        for (const type of ['mousePressed', 'mouseReleased'])
          await run.cdp.send('Input.dispatchMouseEvent', { type, ...back, button: 'left', clickCount: 1 }, run.session)
    }
    if (!cookie.includes('kept=1')) throw new Error(`the cookie was not kept: ${cookie}`)
    return { cookie }
  })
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
    x11Asked(pid)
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
  await step(
    'an extension that works inside pages runs in a web page, and one that needs a toolbar button is refused',
    async () => {
      interface Listed {
        id: string
        cannotRun: string | null
        problem: string | null
        pending: boolean
      }
      const listed = await until('both extensions listed and the one in pages running', 30000, async () => {
        const all = await run.page<Listed[]>(`return await window.__TAURI_INTERNALS__.invoke('extensions_list')`)
        const inPages = all.find((one) => one.id === extensionIds.inPages)
        const button = all.find((one) => one.id === extensionIds.button)
        return inPages && button && !inPages.pending ? { inPages, button } : null
      })
      if (listed.inPages.cannotRun || listed.inPages.problem)
        throw new Error(`the extension that works in pages is not running: ${JSON.stringify(listed)}`)
      if (!listed.button.cannotRun?.includes('inside pages'))
        throw new Error(`the extension with a button is not refused: ${JSON.stringify(listed)}`)
      const url = `${await sited()}extensions`
      const tab = await inApp<string>(`return orden.workspace.openPage(${JSON.stringify(url)})`)
      const view = `document.querySelector('webview[data-web-tab="${tab}"]')`
      const marks = await until('the page with the mark of the extension', 30000, async () =>
        run.page<Record<string, string> | null>(`
        const one = ${view}
        try {
          if (!one || one.isLoading()) return null
          const said = await one.executeJavaScript('({ ...document.documentElement.dataset })')
          if (said.driveInPages) return said
          one.reload()
          return null
        } catch {
          return null
        }`),
      )
      if (marks.driveButton) throw new Error(`the refused extension ran in the page: ${JSON.stringify(marks)}`)
      return { ...listed, marks }
    },
  )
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
