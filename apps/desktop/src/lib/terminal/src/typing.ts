import { isReport, KEYS_WAIT } from '@orden/online/wire'
import { longAgo, sinceNow } from '../../platform/src/api'
import type { Source } from './source'

export type Takes = 'now' | 'later' | 'never'
interface Line {
  readonly source: Source | null
  readonly spawning: Promise<unknown>
  readonly takes: Takes
}
export class Typing {
  private outgoing: { data: string; binary: boolean }[] = []
  private typed = longAgo
  private sending = false
  private begun = false
  private atPrompt = false
  constructor(private readonly line: Line) {}
  free(): boolean {
    return this.atPrompt && !this.begun
  }
  prompted(at: boolean) {
    this.atPrompt = at
  }
  push(data: string, binary = false) {
    if (!this.sending) this.forget()
    this.typed = sinceNow()
    this.outgoing.push({ data, binary })
    if (!binary && !isReport(data)) {
      this.begun = !['\r', '\x03', '\x15'].includes(data.at(-1) ?? '\r')
      if (data.includes('\r')) this.atPrompt = false
    }
    void this.send()
  }
  private forget() {
    if (this.typed() >= KEYS_WAIT) this.outgoing = []
  }
  async send() {
    if (this.sending || !this.outgoing.length) return
    this.sending = true
    let seen: unknown
    while (seen !== this.line.spawning) await (seen = this.line.spawning)
    this.forget()
    while (this.outgoing.length && this.line.source && this.line.takes === 'now') {
      const binary = this.outgoing[0]?.binary ?? false
      const next = this.outgoing.findIndex((one) => one.binary !== binary)
      const some = this.outgoing.splice(0, next < 0 ? this.outgoing.length : next)
      const all = some.map((one) => one.data).join('')
      const left = await this.line.source.write(all, binary)
      if (left) this.outgoing.unshift({ data: left, binary })
      if (left === all) break
      this.typed = sinceNow()
    }
    if (!this.line.source || this.line.takes === 'never') this.outgoing = []
    this.sending = false
  }
}
