import { AsyncLocalStorage } from 'node:async_hooks'
import { vi } from 'vitest'

type Args = Record<string, unknown>
type Raw = { index: number; message: unknown } | { index: number; end: true }
interface Usage {
  cpu: number
  memory: number
}
interface Client {
  id: string
  page: string
  output: { id: number }
  size: [number, number] | null
  told: boolean
  at: number
  acked: number
}
interface Shell {
  key: string
  output: string
  typed: string[]
  taken: number
  size: [number, number]
  clients: Client[]
  exit: number | null
  busy: boolean
  folder: string | null
  program: string | null
  usage: Usage | null
}
interface Route {
  page: string
  key: string
  kept: boolean
  remote: boolean
}
export interface Call {
  page: string
  command: string
  args: Args
}
const KILLED = 1
const LOST = -1
const REMOTE = /^ssh:./
const calling = new AsyncLocalStorage<string>()
const encoded = (text: string) => new TextEncoder().encode(text)
function bytesOf(part: Uint8Array): ArrayBuffer {
  const bytes = new Uint8Array(new ArrayBuffer(part.length))
  bytes.set(part)
  return bytes.buffer
}
let made = 0
export class FakeHolder {
  calls: Call[] = []
  strays: Call[] = []
  histories = new Map<string, unknown>()
  hosts: unknown = null
  readonly refusing = new Set<string>()
  readonly silent = new Set<string>()
  private shells = new Map<string, Shell>()
  private routes = new Map<string, Route>()
  private starts = new Map<string, number>()
  private stalled = new Map<string, (() => void)[]>()
  private readonly callbacks = new Map<number, (raw: Raw) => void>()
  private readonly indexes = new Map<number, number>()
  private nextCallback = 1
  private nextPid = 100
  constructor(system = 'linux') {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args: Args = {}) => this.invoke(command, args),
        transformCallback: (callback: (raw: Raw) => void) => {
          const id = this.nextCallback++
          this.callbacks.set(id, callback)
          return id
        },
        unregisterCallback: (id: number) => this.callbacks.delete(id),
        convertFileSrc: (path: string) => path,
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      },
      __TAURI_OS_PLUGIN_INTERNALS__: { platform: system, version: '10.0.22631', family: 'unix', arch: 'x86_64' },
    })
  }
  async page<T>(window: string, load: () => Promise<T>): Promise<T> {
    vi.resetModules()
    return calling.run(window, load)
  }
  as<T>(window: string, act: () => T): T {
    return calling.run(window, act)
  }
  tabId(window: string): string {
    made += 1
    return `${window}_${made}`
  }
  reset(): void {
    for (const command of [...this.stalled.keys()]) this.release(command)
    this.calls = []
    this.strays = []
    this.histories = new Map()
    this.hosts = null
    this.refusing.clear()
    this.silent.clear()
    this.shells = new Map()
    this.routes = new Map()
    this.starts = new Map()
  }
  reload(page: string): void {
    for (const [id, route] of this.routes) if (route.page === page) this.letGo(id, route, false)
  }
  stall(command: string): () => void {
    this.stalled.set(command, [])
    return () => this.release(command)
  }
  print(key: string, text: string): void {
    const shell = this.running(key)
    shell.output += text
    const bytes = encoded(text)
    for (const one of shell.clients) {
      one.at += bytes.length
      this.send(one, bytesOf(bytes))
    }
  }
  redrawn(key: string, screen: string): void {
    const { clients, size } = this.running(key)
    for (const one of clients) this.send(one, { screen, cols: size[0], rows: size[1] })
  }
  exit(key: string, code: number): void {
    const shell = this.running(key)
    shell.exit = code
    this.told(shell, code)
  }
  lose(key: string): void {
    const shell = this.running(key)
    this.shells.delete(key)
    this.told(shell, LOST)
  }
  now(key: string, how: { busy?: boolean; folder?: string | null; program?: string | null; usage?: Usage }): void {
    Object.assign(this.running(key), how)
  }
  typed(key: string): string {
    return this.shells.get(key)?.typed.join('') ?? ''
  }
  size(key: string): [number, number] | null {
    return this.shells.get(key)?.size ?? null
  }
  views(key: string): number {
    return this.shells.get(key)?.clients.length ?? 0
  }
  runs(key: string): boolean {
    return this.shells.get(key)?.exit === null
  }
  keeps(key: string): boolean {
    return this.shells.has(key)
  }
  started(key: string): number {
    return this.starts.get(key) ?? 0
  }
  asked(command: string, page?: string): Args[] {
    return this.calls
      .filter((one) => one.command === command && (page === undefined || one.page === page))
      .map((one) => one.args)
  }
  shownElsewhere(key: string): () => void {
    const shell = this.running(key)
    const id = `other/${key}`
    shell.clients.unshift({ id, page: 'other', output: { id: 0 }, size: null, told: false, at: 0, acked: 0 })
    return () => this.parted(shell, id)
  }
  private release(command: string): void {
    const waiting = this.stalled.get(command) ?? []
    this.stalled.delete(command)
    for (const go of waiting) go()
  }
  private running(key: string): Shell {
    const shell = this.shells.get(key)
    if (shell?.exit !== null) throw new Error(`no shell runs under ${key}`)
    return shell
  }
  private send(client: Client, message: unknown): void {
    const index = this.indexes.get(client.output.id) ?? 0
    this.indexes.set(client.output.id, index + 1)
    calling.run(client.page, () => this.callbacks.get(client.output.id)?.({ index, message }))
  }
  private told(shell: Shell, code: number): void {
    const clients = shell.clients
    if (clients.length > 0) this.shells.delete(shell.key)
    shell.clients = []
    for (const one of clients) {
      this.routes.delete(one.id)
      this.send(one, { exit: code })
    }
  }
  private parted(shell: Shell, id: string): void {
    shell.clients = shell.clients.filter((one) => one.id !== id)
    this.settle(shell)
  }
  private settle(shell: Shell): void {
    const writer = shell.clients.at(-1)
    shell.size = writer?.size ?? shell.size
    for (const one of shell.clients) {
      if (one.told === (one === writer)) continue
      one.told = one === writer
      this.send(one, { writer: one.told })
    }
  }
  private letGo(id: string, route: Route, killing: boolean): void {
    this.routes.delete(id)
    const shell = this.shells.get(route.key)
    if (!shell) return
    this.parted(shell, id)
    if (!killing && route.kept) return
    if (shell.exit !== null) return
    shell.exit = KILLED
    this.shells.delete(shell.key)
    this.told(shell, KILLED)
  }
  private owned(page: string, args: Args): { route: Route; shell: Shell; client: Client } {
    const id = String(args.id)
    const route = this.routes.get(id)
    const shell = route && this.shells.get(route.key)
    const client = shell?.clients.find((one) => one.id === id)
    if (route?.page !== page || !shell || !client) throw new Error(`no terminal ${id}`)
    return { route, shell, client }
  }
  private spawn(page: string, args: Args): { pid: number; fresh: boolean } {
    const id = String(args.id)
    if (this.routes.has(id)) throw new Error(`terminal ${id} is already running`)
    const key = typeof args.key === 'string' && args.key ? args.key : id
    if (this.silent.has(key)) throw new Error('the session did not answer')
    const held = this.shells.get(key)
    const shell: Shell = held ?? {
      key,
      output: '',
      typed: [],
      taken: 0,
      size: [Number(args.cols), Number(args.rows)],
      clients: [],
      exit: null,
      busy: false,
      folder: typeof args.folder === 'string' ? args.folder : null,
      program: null,
      usage: null,
    }
    if (!held) this.starts.set(key, this.started(key) + 1)
    this.shells.set(key, shell)
    const output = args.output as { id: number }
    const size: [number, number] = [Number(args.cols), Number(args.rows)]
    const client: Client = { id, page, output, size: null, told: true, at: 0, acked: shell.taken }
    const drawn = shell.size
    shell.clients.push(client)
    this.settle(shell)
    this.routes.set(id, { page, key, kept: args.kept !== false, remote: REMOTE.test(String(args.shell)) })
    const ring = encoded(shell.output)
    const screen = new TextDecoder().decode(ring.subarray(0, shell.taken))
    const after = ring.subarray(shell.taken)
    client.at = ring.length
    if (screen) this.send(client, { screen, cols: drawn[0], rows: drawn[1] })
    client.size = size
    this.settle(shell)
    if (after.length) this.send(client, bytesOf(after))
    if (shell.exit !== null) this.told(shell, shell.exit)
    return { pid: this.nextPid++, fresh: !held }
  }
  private answer(page: string, command: string, args: Args): unknown {
    const place = `${String(args.space)}/${String(args.key)}`
    switch (command) {
      case 'pty_held':
        return this.shells.has(String(args.key))
      case 'pty_end': {
        const shell = this.running(String(args.key))
        shell.exit = KILLED
        this.shells.delete(shell.key)
        this.told(shell, KILLED)
        return null
      }
      case 'pty_spawn':
        return this.spawn(page, args)
      case 'pty_write': {
        const { shell, client } = this.owned(page, args)
        if (client === shell.clients.at(-1) && shell.exit === null) shell.typed.push(String(args.data))
        return null
      }
      case 'pty_resize': {
        const { shell, client } = this.owned(page, args)
        client.size = [Number(args.cols), Number(args.rows)]
        this.settle(shell)
        return null
      }
      case 'pty_kill':
      case 'pty_detach': {
        const id = String(args.id)
        const route = this.routes.get(id)
        if (route?.page === page) this.letGo(id, route, command === 'pty_kill')
        return null
      }
      case 'pty_busy': {
        const { route, shell } = this.owned(page, args)
        return route.remote || shell.busy
      }
      case 'pty_folder':
        return this.owned(page, args).shell.folder
      case 'pty_program':
        return this.owned(page, args).shell.program
      case 'pty_usage':
        return this.owned(page, args).shell.usage
      case 'pty_seen': {
        const { shell, client } = this.owned(page, args)
        client.acked = Math.min(client.acked + Number(args.bytes), client.at)
        shell.taken = Math.max(shell.taken, client.acked)
        return null
      }
      case 'pty_take': {
        const { shell, client } = this.owned(page, args)
        shell.clients = [...shell.clients.filter((one) => one !== client), client]
        this.settle(shell)
        return null
      }
      case 'terminal_history_read':
        return this.histories.get(place) ?? null
      case 'terminal_history_write':
        this.histories.set(place, args.history)
        return null
      case 'terminal_history_forget':
        this.histories.delete(place)
        return null
      case 'terminal_sessions':
        return [...this.shells.values()]
          .filter(({ key }) => !this.silent.has(key))
          .map(({ key, program, exit, clients }) => ({
            key,
            clients: clients.length,
            open: clients.some((one) => one.page === page),
            label: { shell: 'bash' },
            program,
            exit,
          }))
      case 'terminal_shells':
        return [{ id: 'bash', name: 'bash' }]
      case 'remote_hosts':
        return this.hosts
      default:
        return null
    }
  }
  private invoke(command: string, args: Args): Promise<unknown> {
    const page = calling.getStore() ?? ''
    this.calls.push({ page, command, args })
    if (!page) {
      this.strays.push({ page, command, args })
      return Promise.reject(new Error(`${command} came from no window`))
    }
    const answered = () => {
      try {
        if (this.refusing.has(command)) throw new Error(`${command} is refused`)
        return Promise.resolve(this.answer(page, command, args))
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
    const waiting = this.stalled.get(command)
    if (!waiting) return answered()
    return new Promise((done) => waiting.push(() => done(answered())))
  }
}
