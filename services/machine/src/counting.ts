import type { Counted } from './hold-wire'

export class Counting {
  private readonly last = new Map<string, number>()
  typed({ line, n }: Counted, type: () => void): Counted | null {
    const last = this.last.get(line) ?? 0
    if (n > last + 1) return null
    if (n <= last) return { line, n: last }
    type()
    this.last.set(line, n)
    return { line, n }
  }
}
