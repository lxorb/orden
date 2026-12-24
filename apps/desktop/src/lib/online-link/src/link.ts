import type { SyncSignIn } from '@orden/contracts'
import {
  type ClientFrame,
  outOf,
  type Refusal,
  type ServerFrame,
  serverFrameOf,
  socketPath,
  text,
} from '@orden/online/wire'
import { SIGNED_OUT } from '@orden/sync-core'
import { type Address, Line } from '../../platform/src/late'

export type Heard = { t: 'out'; data: Uint8Array } | ServerFrame | { t: 'open' } | { t: 'dropped' } | { t: 'signedout' }
const FINAL: readonly Refusal[] = ['gone', 'list', 'allowance', 'budget', 'off', 'flag']
export const endsLine = (error: Refusal) => FINAL.includes(error)
interface Place extends Address {
  signIn: SyncSignIn
  device: () => Promise<string>
}
export class Link {
  private readonly line: Line
  private since: number | null = null
  private booting = false
  private shell: string | null = null
  private over = false
  constructor(
    term: string,
    { url, ...as }: Place,
    private readonly told: (what: Heard) => void,
    private size: { cols: number; rows: number },
  ) {
    this.line = new Line(
      { url: `${url}${socketPath(term)}`, ...as },
      {
        opened: () => {
          this.hello()
          told({ t: 'open' })
        },
        heard: (said) => this.hear(said),
        closed: (code) => {
          if (this.over) {
            this.line.close()
            return
          }
          told({ t: 'dropped' })
          if (code !== SIGNED_OUT) return
          this.line.close()
          told({ t: 'signedout' })
        },
      },
    )
  }
  private hello(): void {
    const since = this.since === null ? {} : { since: this.since }
    const shell = this.shell === null ? {} : { shell: this.shell }
    this.say({ t: 'hello', ...this.size, ...since, ...shell, hold: true })
  }
  private hear(said: string | Uint8Array): void {
    if (typeof said !== 'string') {
      this.drawn(said)
      return
    }
    const frame = serverFrameOf(said)
    if (!frame) return
    if (frame.t === 'screen') this.since = frame.seq
    if (frame.t === 'shell') this.shell = frame.id
    if (this.anew(frame)) this.hello()
    if (frame.t === 'refused' && endsLine(frame.error)) this.over = true
    this.told(frame)
  }
  private anew(frame: ServerFrame): boolean {
    const booted = this.booting && frame.t === 'machine' && frame.state === 'awake'
    if (frame.t === 'machine') this.booting = frame.state === 'starting'
    if (!booted && frame.t !== 'hold') return false
    this.since = null
    return true
  }
  private drawn(said: Uint8Array): void {
    const out = outOf(said)
    if (!out) return
    const end = out.seq + out.data.length
    if (this.since !== null && end <= this.since) return
    const skip = this.since === null ? 0 : Math.max(0, this.since - out.seq)
    this.since = end
    this.told({ t: 'out', data: out.data.subarray(skip) })
  }
  say(frame: ClientFrame): boolean {
    const said = this.line.send(text(frame))
    if (said && frame.t === 'in') this.line.look()
    return said
  }
  sayBytes(bytes: Uint8Array): boolean {
    const said = this.line.send(bytes)
    if (said) this.line.look()
    return said
  }
  take(): boolean {
    return this.say({ t: 'take' })
  }
  resize(cols: number, rows: number): void {
    if (cols === this.size.cols && rows === this.size.rows) return
    this.size = { cols, rows }
    this.say({ t: 'size', cols, rows })
  }
  close(): void {
    this.line.close(text({ t: 'leave' }))
  }
}
