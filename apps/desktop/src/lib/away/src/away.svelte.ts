import type { Ended, Query } from '@orden/scan/search/query'
import type { Found } from '@orden/scan/search/walk'
import type { IndexedNote } from '@orden/scan/wire'
import { SvelteSet } from 'svelte/reactivity'
import { normalise, under, quietly } from '../../platform/src/api'

type Fetch = (...paths: string[]) => Promise<boolean>
interface Away {
  id: string
  path: string
  size: number
  modified: number
}
type SearchAway = (
  root: string,
  query: Query,
  terms: readonly string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[],
) => Promise<Ended>
export const NOT_HERE = 'that note is not on this device, and the account could not be reached'
export const AHEAD_AT_ONCE = 10
class KeptAway {
  private files = $state.raw(new Map<string, Away>())
  private fetch: Fetch | null = null
  private live: ((path: string) => Away | null) | null = null
  private scans: ReadonlyMap<string, IndexedNote> = new Map()
  private searching: SearchAway | null = null
  readonly fetching = new SvelteSet<string>()
  offline = $state(false)
  keep(files: readonly Away[], fetch: Fetch): string[] {
    const next = new Map(files.map((one) => [normalise(one.path), one]))
    const back = [...this.files.keys()].filter((path) => !next.has(path))
    this.files = next
    this.fetch = fetch
    return back
  }
  reach(live: (path: string) => Away | null, fetch: Fetch) {
    this.live = live
    this.fetch = fetch
  }
  clear() {
    this.scans = new Map()
    this.searching = null
    this.live = null
    if (!this.files.size && !this.fetch) return
    this.files = new Map()
    this.fetch = null
  }
  answeredBy(scans: ReadonlyMap<string, IndexedNote>, search: SearchAway) {
    this.scans = scans
    this.searching = search
  }
  scanOf(id: string): IndexedNote | null {
    return this.scans.get(id) ?? null
  }
  async search(
    root: string,
    query: Query,
    terms: readonly string[],
    limit: number,
    onFound: (found: Found) => void,
    excluded: readonly string[] = [],
  ): Promise<Ended> {
    if (!this.under(root).length || limit <= 0) return 'whole'
    if (!this.searching) return 'unread'
    return await this.searching(root, query, terms, limit, onFound, excluded)
  }
  went(path: string) {
    const at = normalise(path)
    if (this.files.has(at)) return
    this.files = new Map([...this.files, [at, { id: '', path, size: 0, modified: 0 }]])
  }
  at(path: string): Away | null {
    return this.files.get(normalise(path)) ?? this.live?.(path) ?? null
  }
  under(path: string): Away[] {
    const base = normalise(path)
    const exact = this.at(base)
    if (exact) return [exact]
    return [...this.files.entries()].flatMap(([one, away]) => (one !== base && under(base, one) ? [away] : []))
  }
  letGoUnder(from: string, to?: string) {
    const base = normalise(from)
    const kept: [string, Away][] = []
    for (const [one, away] of this.files) {
      const path = one !== base && !under(base, one) ? one : to && normalise(to) + one.slice(base.length)
      if (path) kept.push([path, { ...away, path }])
    }
    this.files = new Map(kept)
  }
  all(): Away[] {
    return [...this.files.values()]
  }
  ahead(path: string) {
    if (!this.at(path) || this.fetching.has(normalise(path))) return
    void this.bringBack(path)
  }
  async bringAhead(paths: readonly string[]): Promise<void> {
    const away = paths.map(normalise).filter((path) => this.at(path))
    for (let at = 0; at < away.length; at += AHEAD_AT_ONCE) {
      const some = away.slice(at, at + AHEAD_AT_ONCE)
      await this.brought(some, some).catch(quietly)
    }
  }
  async bringBackUnder(path: string): Promise<boolean> {
    const base = normalise(path)
    const paths = this.under(base).map((one) => normalise(one.path))
    return !paths.length || this.waitedFor([base], paths)
  }
  async bringBack(path: string): Promise<boolean> {
    const at = normalise(path)
    return !!this.at(path) && this.waitedFor([at], [at])
  }
  private async waitedFor(asked: readonly string[], paths: readonly string[]): Promise<boolean> {
    if (!this.fetch) return false
    for (const one of paths) this.fetching.add(one)
    try {
      const here = await this.brought(asked, paths)
      this.offline = !here
      return here
    } catch (error: unknown) {
      quietly(error)
      this.offline = true
      return false
    } finally {
      for (const one of paths) this.fetching.delete(one)
    }
  }
  private async brought(asked: readonly string[], paths: readonly string[]): Promise<boolean> {
    const here = (await this.fetch?.(...asked)) ?? false
    const back = new Set(paths)
    if (here) this.files = new Map([...this.files].filter(([one]) => !back.has(one)))
    return here
  }
}
export const keptAway = new KeptAway()
