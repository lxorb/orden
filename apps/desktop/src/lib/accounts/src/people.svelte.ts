import { account } from './account.svelte'
import { InOrder } from '../../platform/src/api'
import { fetchNicks, fetchPeople, fetchPresence } from './calls'
import { presenceOfMine, wornAvailability } from './availability'
import type { Presence } from './face'
import type { Person } from './read'

const AT_ONCE = 200
const PRESENCE_EVERY = 60_000
class People {
  known = $state.raw<Record<string, Person>>({})
  nicknames = $state.raw<Record<string, Record<string, string>>>({})
  readonly mine = $derived.by((): Person | null => {
    const user = account.user
    if (!user) return null
    return {
      id: user.id,
      name: account.name ?? '',
      avatar: user.avatar ?? null,
      bio: user.bio ?? null,
      status: user.status ?? null,
      zone: user.zone ?? null,
      presence: presenceOfMine(wornAvailability(user, account.here)),
    }
  })
  private readonly asked = new Set<string>()
  private readonly waiting = new Set<string>()
  private readonly spacesAsked = new Set<string>()
  private readonly orders = new Map<string, InOrder>()
  private readonly watchers = new Set<() => readonly string[]>()
  private ticking: ReturnType<typeof setInterval> | undefined
  private hook(): void {
    account.forgetWithSession(this.forget)
  }
  of(id: string): Person | undefined {
    this.hook()
    const mine = this.mine
    if (mine?.id === id) return mine
    const known = this.known[id]
    if (!known) this.ask(id)
    return known
  }
  refresh(id: string, space?: string | null): void {
    this.hook()
    if (space && this.spacesAsked.has(space)) void this.askNicks(space)
    if (this.mine?.id === id) return
    this.asked.delete(id)
    this.ask(id)
  }
  called(id: string, space?: string | null): string | undefined {
    if (space) {
      const nick = this.mine?.id === id ? account.user?.nicks?.[space] : this.nickIn(space)[id]
      if (nick) return nick
    }
    return this.of(id)?.name
  }
  nickIn(space: string): Record<string, string> {
    this.hook()
    if (!this.spacesAsked.has(space)) {
      this.spacesAsked.add(space)
      queueMicrotask(() => void this.askNicks(space))
    }
    return this.nicknames[space] ?? {}
  }
  watch(ids: () => readonly string[]): () => void {
    this.hook()
    this.watchers.add(ids)
    queueMicrotask(() => void this.tick())
    this.ticking ??= setInterval(() => void this.tick(), PRESENCE_EVERY)
    return () => {
      this.watchers.delete(ids)
      if (this.watchers.size || this.ticking === undefined) return
      clearInterval(this.ticking)
      this.ticking = undefined
    }
  }
  private turn(of: string): () => boolean {
    const order = this.orders.get(of) ?? new InOrder()
    this.orders.set(of, order)
    return order.ask()
  }
  private ask(id: string): void {
    if (this.asked.has(id) || !id) return
    this.asked.add(id)
    this.waiting.add(id)
    if (this.waiting.size === 1) queueMicrotask(() => void this.flush())
  }
  private async flush(): Promise<void> {
    const ids = [...this.waiting]
    this.waiting.clear()
    const { me } = account
    if (!me) {
      for (const id of ids) this.asked.delete(id)
      return
    }
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const chunk = ids.slice(at, at + AT_ONCE)
      const newest = new Map(chunk.map((id) => [id, this.turn(id)]))
      try {
        const found = (await fetchPeople(me, chunk)).filter((one) => newest.get(one.id)?.())
        this.known = { ...this.known, ...Object.fromEntries(found.map((one) => [one.id, one])) }
      } catch {
        setTimeout(() => {
          for (const id of chunk) this.asked.delete(id)
        }, PRESENCE_EVERY)
      }
    }
  }
  private async askNicks(space: string): Promise<void> {
    if (!account.me) {
      this.spacesAsked.delete(space)
      return
    }
    const newest = this.turn(space)
    try {
      const nicks = await fetchNicks(account.me, space)
      if (newest()) this.nicknames = { ...this.nicknames, [space]: nicks }
    } catch {
      this.spacesAsked.delete(space)
    }
  }
  private async tick(): Promise<void> {
    const { me } = account
    if (!me || (typeof document !== 'undefined' && document.hidden)) return
    const mine = this.mine?.id
    const ids = [...new Set([...this.watchers].flatMap((one) => one()))].filter((id) => id !== mine)
    if (!ids.length) return
    try {
      const said = await fetchPresence(me, ids.slice(0, AT_ONCE))
      this.heard(said)
    } catch {
      // What was known stands until the next minute.
    }
  }
  private heard(said: Record<string, Presence>): void {
    let changed = false
    const next = { ...this.known }
    for (const [id, presence] of Object.entries(said)) {
      const known = next[id]
      if (!known || known.presence === presence) continue
      next[id] = { ...known, presence }
      changed = true
    }
    if (changed) this.known = next
  }
  private readonly forget = () => {
    this.known = {}
    this.nicknames = {}
    this.asked.clear()
    this.waiting.clear()
    this.spacesAsked.clear()
    this.orders.clear()
  }
}
export const people = new People()
