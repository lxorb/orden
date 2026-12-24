import { type Usage, usageOf } from '@orden/online/load'
import type { DownReason, ImageKind, Key } from '@orden/online/wire'
import { Channel } from '../../crate/src/api'
import { asRecord, isNumber, isRecord, invoke, oneAtATime } from '../../platform/src/api'
import type { Destination } from './remote/hosts'
import type { Allowed } from './running'
import { filled } from './spec'
import type { Named } from './typing'

export type Machine = 'awake' | 'starting' | 'asleep' | 'stopping' | 'down' | 'near'
export type Said =
  | { out: Uint8Array }
  | { exit: number | null }
  | {
      screen: string
      cols: number
      rows: number
      restored: { at: number; program: string | null } | null
    }
  | { size: { cols: number; rows: number } }
  | { program: string | null; title: string | null }
  | { machine: Machine; reason?: DownReason }
  | { connected: boolean }
  | { link: boolean }
  | { typing: boolean }
  | { refused: string; gone?: boolean }
  | { note: string }
  | { held: { by: string; since: number; taken: boolean } | null }
  | { writer: boolean }
  | { shell: Named }
  | { took: string; n: number }
  | { back: string; n: number }
export interface Source {
  start(cols: number, rows: number, said: (what: Said) => void): Promise<void>
  piece?(data: string, binary: boolean): string
  write(data: string, binary: boolean, key?: Key): Promise<boolean>
  wake?(): void
  resize(cols: number, rows: number): void
  seen(bytes: number): void
  leave(): void
  again?(): void
  take?(): void
  image?(bytes: Uint8Array, kind: ImageKind): Promise<string>
  usage?(): Promise<Usage | null>
}
const remoteShells = new Map<string, Promise<string | null>>()
export function remoteShell(host: string): Promise<string | null> {
  let asked = remoteShells.get(host)
  if (!asked) {
    asked = invoke<unknown>('remote_shell', { host }).then(filled, () => null)
    remoteShells.set(host, asked)
  }
  return asked
}
export const endKept = (key: string, _may: Allowed): Promise<unknown> =>
  invoke('pty_end', { key }).catch(() => undefined)
export class PtySource implements Source {
  private spawned: Promise<unknown> | null = null
  private size = { cols: 0, rows: 0 }
  private readonly sizing = oneAtATime(() => this.tell('pty_resize', this.size))
  constructor(
    readonly id: string,
    readonly shell: string,
    private readonly folder: string | null,
    private readonly key: string,
    private readonly plain: boolean,
    private readonly name: string | null,
    private readonly at: () => string | null,
  ) {}
  private tell(command: string, more: object = {}): Promise<unknown> {
    return invoke<unknown>(command, { id: this.id, ...more }).catch(() => undefined)
  }
  async usage(): Promise<Usage | null> {
    return usageOf(await this.tell('pty_usage'))
  }
  async start(cols: number, rows: number, said: (what: Said) => void): Promise<void> {
    const output = new Channel<unknown>()
    output.onmessage = (message) => {
      if (message instanceof ArrayBuffer) said({ out: new Uint8Array(message) })
      else if (!isRecord(message)) return
      else if (isNumber(message.exit)) said({ exit: message.exit })
      else if (typeof message.writer === 'boolean') said({ writer: message.writer })
      else if (typeof message.screen === 'string' && isNumber(message.cols) && isNumber(message.rows))
        said({ screen: message.screen, cols: message.cols, rows: message.rows, restored: null })
    }
    this.spawned = invoke('pty_spawn', {
      id: this.id,
      shell: this.shell,
      folder: this.folder,
      cols,
      rows,
      key: this.key,
      plain: this.plain,
      name: this.name,
      output,
    })
    await this.spawned
  }
  async write(data: string, binary: boolean): Promise<boolean> {
    await this.tell('pty_write', { data, binary })
    return true
  }
  resize(cols: number, rows: number): void {
    this.size = { cols, rows }
    void this.sizing()
  }
  seen(bytes: number): void {
    void this.tell('pty_seen', { bytes })
  }
  get begun(): Promise<unknown> {
    return Promise.resolve(this.spawned).catch(() => undefined)
  }
  leave(): void {
    void this.spawned?.then(() => this.tell('pty_detach')).catch(() => undefined)
  }
  take(): void {
    void this.tell('pty_take')
  }
  async image(bytes: Uint8Array, kind: ImageKind): Promise<string> {
    const host = this.at()
    if (host === null) return invoke<string>('local_image', { kind, bytes })
    return invoke<string>('remote_image', { host, kind, bytes })
  }
  async program(): Promise<string | null | undefined> {
    const found = await this.tell('pty_program')
    return found === undefined ? undefined : filled(found)
  }
  async ssh(): Promise<Destination | null> {
    const found = asRecord(await this.tell('pty_ssh'))
    const hostname = filled(found.hostname)
    if (hostname === null) return null
    return { hostname, user: filled(found.user), port: isNumber(found.port) ? found.port : null }
  }
  async busy(): Promise<boolean> {
    return (await this.tell('pty_busy')) !== false
  }
  async where(): Promise<string | null> {
    return filled(await this.tell('pty_folder'))
  }
}
