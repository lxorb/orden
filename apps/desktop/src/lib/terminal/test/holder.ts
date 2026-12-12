import { vi } from 'vitest'

type Args = Record<string, unknown>
type Raw = { index: number; message: unknown } | { index: number; end: true }
interface Client {
  id: string
  page: string
  output: { id: number }
  writer: boolean
  acked: number
}
interface Shell {
  key: string
  output: string
  typed: string[]
  taken: number
  size: [number, number]
  clients: Client[]
  busy: boolean
  folder: string | null
  program: string | null
}
interface Route {
  page: string
  key: string
  kept: boolean
}
export interface Call {
  page: string
  command: string
  args: Args
}
const KILLED = 1
const LOST = -1
function bytesOf(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text)
  const bytes = new Uint8Array(new ArrayBuffer(encoded.length))
  bytes.set(encoded)
  return bytes.buffer
}
export class FakeHolder {
  readonly calls: Call[] = []
  readonly histories = new Map<string, unknown>()
  private readonly shells = new Map<string, Shell>()
  private readonly routes = new Map<string, Route>()
  private readonly callbacks = new Map<number, (raw: Raw) => void>()
  private readonly indexes = new Map<number, number>()
  private readonly stalled = new Map<string, (() => void)[]>()
  private nextCallback = 1
  private tabs = 0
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
  async page<T>(load: () => Promise<T>): Promise<T> {
    vi.resetModules()
    return load()
  }
  tabId(page: string): string {
    this.tabs += 1
    return `${page}_${this.tabs}`
  }
  reload(page: string): void {
    for (const [id, route] of this.routes) {
      if (route.page !== page) continue
      this.routes.delete(id)
      const shell = this.shells.get(route.key)
      if (!shell) continue
      if (route.kept) shell.clients = shell.clients.filter((one) => one.id !== id)
      else this.end(shell, id)
    }
  }
  stall(command: string): () => void {
    this.stalled.set(command, [])
    return () => {
      const waiting = this.stalled.get(command) ?? []
      this.stalled.delete(command)
      for (const go of waiting) go()
    }
  }
  print(key: string, text: string): void {
    const shell = this.running(key)
    shell.output += text
    for (const one of shell.clients) this.send(one, bytesOf(text))
  }
  exit(key: string, code: number): void {
    this.gone(this.running(key), code)
  }
  lose(key: string): void {
    this.gone(this.running(key), LOST)
  }
  now(key: string, how: { busy?: boolean; folder?: string | null; program?: string | null }): void {
    Object.assign(this.running(key), how)
  }
  typed(key: string): string {
    return this.shells.get(key)?.typed.join('') ?? ''
  }
  size(key: string): [number, number] | null {
    return this.shells.get(key)?.size ?? null
  }
  runs(key: string): boolean {
    return this.shells.has(key)
  }
  asked(command: string, page?: string): Args[] {
    return this.calls
      .filter((one) => one.command === command && (page === undefined || one.page === page))
      .map((one) => one.args)
  }
  private running(key: string): Shell {
    const shell = this.shells.get(key)
    if (!shell) throw new Error(`no shell runs under ${key}`)
    return shell
  }
  private send(client: Client, message: unknown): void {
    const index = this.indexes.get(client.output.id) ?? 0
    this.indexes.set(client.output.id, index + 1)
    this.callbacks.get(client.output.id)?.({ index, message })
  }
  private gone(shell: Shell, code: number): void {
    this.shells.delete(shell.key)
    for (const one of shell.clients) {
      this.routes.delete(one.id)
      this.send(one, { exit: code })
    }
  }
  private end(shell: Shell, by: string): void {
    shell.clients = shell.clients.filter((one) => one.id !== by)
    this.gone(shell, KILLED)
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
    const size: [number, number] = [Number(args.cols), Number(args.rows)]
    const held = this.shells.get(key)
    const shell = held ?? {
      key,
      output: '',
      typed: [],
      taken: 0,
      size,
      clients: [],
      busy: false,
      folder: typeof args.folder === 'string' ? args.folder : null,
      program: null,
    }
    this.shells.set(key, shell)
    const client = { id, page, output: args.output as { id: number }, writer: true, acked: shell.taken }
    shell.clients.push(client)
    this.giveTyping(shell, client)
    this.routes.set(id, { page, key, kept: args.kept !== false })
    const screen = shell.output.slice(0, shell.taken)
    const after = shell.output.slice(shell.taken)
    if (screen) this.send(client, { screen, cols: shell.size[0], rows: shell.size[1] })
    if (after) this.send(client, bytesOf(after))
    return { pid: this.nextPid++, fresh: !held }
  }
  private giveTyping(shell: Shell, writer: Client): void {
    for (const one of shell.clients) {
      const was = one.writer
      one.writer = one === writer
      if (was !== one.writer && one !== writer) this.send(one, { writer: one.writer })
    }
  }
  private answer(page: string, command: string, args: Args): unknown {
    const place = `${String(args.space)}/${String(args.key)}`
    switch (command) {
      case 'pty_held':
        return this.shells.has(String(args.key))
      case 'pty_spawn':
        return this.spawn(page, args)
      case 'pty_write': {
        const { shell, client } = this.owned(page, args)
        if (client.writer) shell.typed.push(String(args.data))
        return null
      }
      case 'pty_resize': {
        const { shell, client } = this.owned(page, args)
        if (client.writer) shell.size = [Number(args.cols), Number(args.rows)]
        return null
      }
      case 'pty_kill':
      case 'pty_detach': {
        const { shell, client } = this.owned(page, args)
        this.routes.delete(client.id)
        if (command === 'pty_kill') this.end(shell, client.id)
        else shell.clients = shell.clients.filter((one) => one !== client)
        return null
      }
      case 'pty_busy':
        return this.owned(page, args).shell.busy
      case 'pty_folder':
        return this.owned(page, args).shell.folder
      case 'pty_program':
        return this.owned(page, args).shell.program
      case 'pty_seen': {
        const { shell, client } = this.owned(page, args)
        client.acked += Number(args.bytes)
        shell.taken = Math.max(shell.taken, client.acked)
        return null
      }
      case 'pty_take': {
        const { shell, client } = this.owned(page, args)
        if (!client.writer) this.send(client, { writer: true })
        this.giveTyping(shell, client)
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
      case 'terminal_shells':
        return []
      default:
        return null
    }
  }
  private invoke(command: string, args: Args): Promise<unknown> {
    const page = typeof args.id === 'string' ? (args.id.split('_')[0] ?? '') : ''
    this.calls.push({ page, command, args })
    const answered = () => {
      try {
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
