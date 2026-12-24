import { isReport, type Key, KEYS_WAIT } from '@orden/online/wire'
import type { Source } from './source'

export type Takes = 'now' | 'later' | 'never'
export type Named = { is: 'plain' } | { is: 'awaited' } | { is: 'named'; id: string }
interface Line {
  readonly source: Source | null
  readonly spawning: Promise<unknown>
  readonly takes: Takes
  lost(): void
}
interface Keys {
  data: string
  binary: boolean
}
interface Sent extends Keys {
  key: Key
  due: boolean
  unanswered: number
}
const matters = ({ data, binary }: Keys): boolean => !binary && !isReport(data)
const counting = (shell: string): Key => ({ shell, line: crypto.randomUUID(), n: 0 })
export class Typing {
  private outgoing: Keys[] = []
  private sent: Sent[] = []
  private counted = counting('')
  private shell: Named = { is: 'plain' }
  private typedAt = 0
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
    if (!matters({ data, binary }) && this.shell.is !== 'plain' && !this.open) return
    this.typedAt = Date.now()
    this.outgoing.push({ data, binary })
    if (matters({ data, binary })) {
      this.begun = !['\r', '\x03', '\x15'].includes(data.at(-1) ?? '\r')
      if (data.includes('\r')) this.atPrompt = false
    }
    if (this.line.takes === 'now' && this.shell.is === 'awaited') this.line.source?.wake?.()
    void this.send()
  }
  told(shell: Named) {
    this.shell = shell
    if (shell.is === 'awaited') return
    this.forget()
    if (shell.is === 'named' && shell.id === this.counted.shell) for (const one of this.sent) one.due = true
    else {
      if (this.sent.some((one) => one.unanswered > 0 && matters(one))) this.giveUp()
      else this.outgoing.unshift(...this.sent.filter(matters))
      this.anew(shell.is === 'named' ? shell.id : '')
    }
    void this.send()
  }
  took(line: string, n: number) {
    if (line === this.counted.line) this.sent = this.sent.filter((one) => one.key.n > n)
  }
  back(line: string, n: number) {
    const refused = this.sent.find((one) => line === this.counted.line && one.key.n === n)
    if (!refused) return
    refused.unanswered -= 1
    this.shell = { is: 'awaited' }
    this.line.source?.wake?.()
  }
  private get open(): boolean {
    return this.line.takes === 'now' && this.shell.is !== 'awaited'
  }
  private anew(shell = this.counted.shell) {
    this.sent = []
    this.counted = counting(shell)
  }
  private giveUp() {
    const lost = [...this.sent, ...this.outgoing].some(matters)
    this.outgoing = []
    this.anew()
    if (lost) this.line.lost()
  }
  private forget() {
    if (Date.now() - this.typedAt >= KEYS_WAIT) this.giveUp()
  }
  private next(source: Source): Sent | Keys | undefined {
    const due = this.sent.find((one) => one.due)
    const first = this.outgoing[0]
    if (due || !first) return due
    const other = this.outgoing.findIndex((one) => one.binary !== first.binary)
    const some = this.outgoing.splice(0, other < 0 ? this.outgoing.length : other)
    const all = some.map((one) => one.data).join('')
    const data = source.piece?.(all, first.binary) ?? all
    if (data.length < all.length) this.outgoing.unshift({ data: all.slice(data.length), binary: first.binary })
    if (this.shell.is !== 'named') return { data, binary: first.binary }
    this.counted.n += 1
    const key = { ...this.counted }
    const sent: Sent = { data, binary: first.binary, key, due: true, unanswered: 0 }
    this.sent.push(sent)
    return sent
  }
  async send() {
    if (this.sending) return
    this.sending = true
    let seen: unknown
    while (seen !== this.line.spawning) await (seen = this.line.spawning)
    this.forget()
    while (this.line.source && this.open) {
      const next = this.next(this.line.source)
      if (!next) break
      const sent = 'key' in next ? next : null
      if (sent) {
        sent.due = false
        sent.unanswered += 1
      }
      const said = await this.line.source.write(next.data, next.binary, sent?.key)
      if (!said) {
        if (sent) sent.unanswered -= 1
        else this.outgoing.unshift(next)
        break
      }
      if (this.outgoing.length) this.typedAt = Date.now()
    }
    if (!this.line.source || this.line.takes === 'never') this.giveUp()
    this.sending = false
  }
}
