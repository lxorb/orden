import type { Thread } from '../../../ai-providers/src/api'

type Read = Promise<Thread | null>
export class Reads {
  private readonly stale = new Set<string>()
  private readonly underway = new Map<string, Read>()
  constructor(private readonly came: (thread: Thread) => void) {}
  of(id: string): Read | undefined {
    return this.underway.get(id)
  }
  isFresh(id: string): boolean {
    return !this.stale.has(id) && !this.underway.has(id)
  }
  wrote(id: string): void {
    this.stale.add(id)
  }
  drop(id: string): void {
    if (!this.underway.has(id)) this.stale.delete(id)
  }
  read(id: string, from: () => Read): Read {
    const reading = this.underway.get(id) ?? this.fresh(id, from)
    this.underway.set(id, reading)
    return reading
  }
  private async fresh(id: string, from: () => Read): Read {
    let read: Thread | null
    do {
      this.stale.delete(id)
      read = await from().catch(() => null)
    } while (this.stale.has(id))
    this.underway.delete(id)
    if (read) this.came(read)
    return read
  }
}
