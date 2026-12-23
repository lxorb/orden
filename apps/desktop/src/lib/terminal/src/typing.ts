import type { Source } from './source'

const REPORTS = /^(?:[IO]|<[\d;]*[Mm]|\d+;\d+R|[?>][\d;]*c)$/
const notTyped = (data: string) => data.startsWith('\x1b[') && REPORTS.test(data.slice(2))
interface Line {
  readonly source: Source | null
  readonly spawning: Promise<unknown>
  readonly arrival: { readonly relinking: boolean }
}
export class Typing {
  private outgoing: { data: string; binary: boolean }[] = []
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
    this.outgoing.push({ data, binary })
    if (!binary && !notTyped(data)) {
      this.begun = !['\r', '\x03', '\x15'].includes(data.at(-1) ?? '\r')
      if (data.includes('\r')) this.atPrompt = false
    }
    void this.send()
  }
  async send() {
    if (this.sending) return
    this.sending = true
    let seen: unknown
    while (seen !== this.line.spawning) await (seen = this.line.spawning)
    while (this.outgoing.length && this.line.source && !this.line.arrival.relinking) {
      const binary = this.outgoing[0]?.binary ?? false
      const next = this.outgoing.findIndex((one) => one.binary !== binary)
      const some = this.outgoing.splice(0, next < 0 ? this.outgoing.length : next)
      await this.line.source.write(some.map((one) => one.data).join(''), binary)
    }
    if (!this.line.arrival.relinking) this.outgoing = []
    this.sending = false
  }
}
