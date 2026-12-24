import { Kept } from '../../platform/src/api'
import { forget } from './favicons'
import { completion, suggested, type Completion } from './omnibox'
import { named, typedTo, unvisited, visited as arrived, visitsFrom } from './visits'
import { type Visit, visitKey } from '@orden/scan/visits'

export const VISITS = 'orden:web-visits'
class Visited {
  private readonly counted = new Map<string, string>()
  private held: Kept<readonly Visit[]> | undefined
  get kept(): Kept<readonly Visit[]> {
    return (this.held ??= new Kept<readonly Visit[]>(VISITS, visitsFrom))
  }
  all(): readonly Visit[] {
    return this.kept.now
  }
  saw(tab: string, url: string, title: string) {
    const key = visitKey(url)
    if (key === null) return
    const now = Date.now()
    if (this.counted.get(tab) === key) {
      this.kept.change((rows) => named(rows, key, title))
      return
    }
    this.counted.set(tab, key)
    this.kept.change((rows) => arrived(rows, key, title, now))
  }
  typed(url: string) {
    const now = Date.now()
    this.kept.change((rows) => typedTo(rows, url, now))
  }
  left(tab: string) {
    this.counted.delete(tab)
  }
  remove(url: string) {
    this.kept.change((rows) => unvisited(rows, url))
    forget(url)
  }
  removeSince(since: number): string[] {
    const gone = this.all().flatMap((one) => (one.last >= since ? [one.url] : []))
    this.kept.change((rows) => rows.filter((one) => one.last < since))
    for (const url of gone) forget(url)
    return gone
  }
  titleOf(url: string): string {
    const key = visitKey(url)
    return this.all().find((one) => one.url === key)?.title ?? ''
  }
  complete(typed: string): Completion | null {
    return completion(this.all(), typed, Date.now())
  }
  suggest(typed: string): Visit[] {
    return suggested(this.all(), typed, Date.now())
  }
}
export const visited = new Visited()
