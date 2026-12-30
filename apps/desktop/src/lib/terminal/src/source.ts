import { type Usage, usageOf } from '@orden/online/load'
import type { DownReason, ImageKind } from '@orden/online/wire'
import { Channel, type FarIn } from '../../crate/src/api'
import { invoke, isNumber, isRecord, oneAtATime, quietly } from '../../platform/src/api'
import type { Destination } from './remote/hosts'
import type { Allowed } from './running'
import { filled } from './spec'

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
export interface Source {
  start(cols: number, rows: number, said: (what: Said) => void): Promise<void>
  write(data: string, binary: boolean): Promise<string>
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
    asked = invoke('remote_shell', { host }).then(filled, (error: unknown) => {
      remoteShells.delete(host)
      quietly(error)
      return null
    })
    remoteShells.set(host, asked)
  }
  return asked
}
export const endKept = (key: string, _may: Allowed): Promise<unknown> => invoke('pty_end', { key })
const told = <T>(asked: Promise<T>): Promise<T | undefined> => asked.catch(quietly)
export class PtySource implements Source {
  private spawned: Promise<unknown> | null = null
  private size = { cols: 0, rows: 0 }
  private readonly sizing = oneAtATime(() => told(invoke('pty_resize', { id: this.id, ...this.size })))
  constructor(
    readonly id: string,
    readonly shell: string,
    private readonly folder: string | null,
    private readonly key: string,
    private readonly far: FarIn,
    private readonly name: string | null,
    private readonly at: () => string | null,
  ) {}
  async usage(): Promise<Usage | null> {
    return usageOf(await told(invoke('pty_usage', { id: this.id })))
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
    this.size = { cols, rows }
    this.spawned = invoke('pty_spawn', {
      id: this.id,
      shell: this.shell,
      folder: this.folder,
      cols,
      rows,
      key: this.key,
      far: this.far,
      name: this.name,
      output,
    })
    await this.spawned
  }
  async write(data: string, binary: boolean): Promise<string> {
    await told(invoke('pty_write', { id: this.id, data, binary }))
    return ''
  }
  resize(cols: number, rows: number): void {
    if (cols === this.size.cols && rows === this.size.rows) return
    this.size = { cols, rows }
    void this.sizing()
  }
  seen(bytes: number): void {
    void told(invoke('pty_seen', { id: this.id, bytes }))
  }
  get begun(): Promise<unknown> {
    return Promise.resolve(this.spawned).catch(quietly)
  }
  leave(): void {
    void this.spawned?.then(() => told(invoke('pty_detach', { id: this.id }))).catch(quietly)
  }
  take(): void {
    void told(invoke('pty_take', { id: this.id }))
  }
  async image(bytes: Uint8Array, kind: ImageKind): Promise<string> {
    const host = this.at()
    if (host === null) return invoke('local_image', { kind, bytes })
    return invoke('remote_image', { host, kind, bytes })
  }
  async program(): Promise<string | null | undefined> {
    return told(invoke('pty_program', { id: this.id }))
  }
  async ssh(): Promise<Destination | null> {
    return (await told(invoke('pty_ssh', { id: this.id }))) ?? null
  }
  async busy(): Promise<boolean> {
    return (await told(invoke('pty_busy', { id: this.id }))) !== false
  }
  async where(): Promise<string | null> {
    return (await told(invoke('pty_folder', { id: this.id }))) ?? null
  }
}
