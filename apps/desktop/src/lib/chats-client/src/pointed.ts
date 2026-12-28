import { unawaited } from '@orden/contracts'
import type { ChatRow } from '@orden/chats/wire'
import type { ChatPlace, ChatPlaces } from '@orden/contracts'
import { inFront, oneAtATime, samePath, within } from '../../platform/src/api'
import type { OwnPointers } from './places'

const LOOK_FIRST = 2000
const LOOK_AGAIN = 30_000
interface Rows {
  row(chat: string): ChatRow | null
  refresh(): Promise<boolean>
  draw(): void
}
export class Pointed {
  private places = new Map<string, ChatPlace>()
  private readonly gone = new Set<string>()
  private looking: (() => void) | null = null
  private lookWait = LOOK_FIRST
  private missing: ReadonlySet<string> = new Set()
  private stopped = false
  private changes = 0
  constructor(
    readonly where: ChatPlaces,
    private readonly own: OwnPointers,
    private readonly rows: Rows,
  ) {}
  at(chat: string): ChatPlace | null {
    return this.places.get(chat) ?? null
  }
  left(chat: string): boolean {
    return this.gone.has(chat)
  }
  stop(): void {
    this.stopped = true
    this.looking?.()
  }
  drawn(missing: ReadonlySet<string>): void {
    this.missing = missing
    if (missing.size) this.lookSoon()
    else this.lookWait = LOOK_FIRST
  }
  private lookSoon(): void {
    if (this.looking) return
    for (const space of this.missing) this.where.nudge(space)
    this.looking = inFront(() => {
      this.looking = null
      this.lookWait = Math.min(this.lookWait * 2, LOOK_AGAIN)
      void this.look()
        .catch(() => undefined)
        .finally(() => {
          if (!this.stopped && this.missing.size) this.lookSoon()
        })
    }, this.lookWait)
  }
  private rank(chat: string, place: ChatPlace): number {
    const space = this.rows.row(chat)?.space
    const home = space !== undefined && this.where.remoteOf(place.root) === space ? 2 : 0
    const own = this.own.of(chat)
    return home + (own !== null && samePath(own, place.path) ? 1 : 0)
  }
  changed(): void {
    this.changes += 1
  }
  readonly look = oneAtATime(async () => {
    while (!(await this.read()));
  })
  private async read(): Promise<boolean> {
    const { changes } = this
    const ranked = new Map<string, Map<string, number>>()
    const unread: string[] = []
    const found = await this.where
      .find(
        (chat, place) => {
          const rank = this.rank(chat, place)
          ranked.set(chat, (ranked.get(chat) ?? new Map<string, number>()).set(place.path, rank))
          return rank
        },
        (root) => unread.push(root),
      )
      .catch(() => null)
    if (!found || this.stopped) return true
    if (changes !== this.changes) return false
    const mayBeThere = (path: string) => unread.some((root) => within(root, path) !== null)
    for (const [chat, place] of found) {
      const own = this.own.of(chat)
      if (own !== null && mayBeThere(own)) continue
      const ranks = [...(ranked.get(chat)?.values() ?? [])]
      const top = ranks.reduce((high, one) => Math.max(high, one), -Infinity)
      this.own.keep(chat, ranks.filter((one) => one === top).length > 1 ? null : place.path)
    }
    for (const [chat, path] of this.own.all()) if (!found.has(chat) && !mayBeThere(path)) this.own.keep(chat, null)
    for (const [chat, place] of this.places) if (!found.has(chat) && mayBeThere(place.path)) found.set(chat, place)
    const went = [...this.places.keys()].filter((chat) => !found.has(chat))
    for (const chat of went) this.gone.add(chat)
    for (const chat of found.keys()) this.gone.delete(chat)
    this.places = found
    if (went.length) unawaited(this.rows.refresh())
    if ([...found.keys()].some((chat) => !this.rows.row(chat))) await this.rows.refresh()
    this.rows.draw()
    return true
  }
  seen(root: string | null, paths: readonly string[]): void {
    const placed = [...this.places.values()]
    const known = new Set(placed.map((one) => one.path))
    const held = new Set(paths)
    const came = paths.some((path) => !known.has(path))
    const went = root !== null && placed.some((one) => samePath(one.root, root) && !held.has(one.path))
    if (came || went) void this.look()
  }
  async made(place: ChatPlace): Promise<void> {
    this.changed()
    const chat = await this.where.read(place.path)
    if (!chat) return
    this.places.set(chat, place)
    this.own.keep(chat, place.path)
  }
  async moved(from: string | null, to: string | null): Promise<void> {
    this.changed()
    const before = [...this.places].find(([, place]) => from !== null && place.path === from)?.[0]
    const chat = to ? await this.where.read(to) : null
    if (this.stopped) return
    if (before !== undefined) this.places.delete(before)
    if (before !== undefined && !chat) this.gone.add(before)
    if (chat) this.gone.delete(chat)
    const row = chat ? this.rows.row(chat) : null
    const root = to ? this.where.rootHolding(to) : null
    const carried = before !== undefined && row !== null && root !== null && this.where.remoteOf(root) !== row.space
    if ((before !== undefined && !chat) || (chat && !row) || carried) unawaited(this.rows.refresh())
    if (chat && to && root) {
      const place = { root, path: to }
      const held = this.places.get(chat)
      if (!held || this.rank(chat, place) > this.rank(chat, held)) this.places.set(chat, place)
    }
    this.rows.draw()
  }
}
