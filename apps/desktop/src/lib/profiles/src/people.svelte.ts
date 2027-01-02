import { account, availabilityOf, presenceOfMine, wornAvailability } from '../../accounts/src/api'
import { every, InOrder, quietly } from '../../platform/src/api'
import { fetchNicks, fetchPeople, type Person } from './calls'

const AT_ONCE = 200
const ASK_EVERY = 60_000
interface Shown {
  ids: readonly string[]
  space?: string | null | undefined
}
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
      quiet: availabilityOf(user) === 'dnd',
      zone: user.zone ?? null,
      presence: presenceOfMine(wornAvailability(user, account.here)),
    }
  })
  private telling: Promise<void> = Promise.resolve()
  private readonly asked = new Set<string>()
  private readonly waiting = new Set<string>()
  private readonly spacesAsked = new Set<string>()
  private readonly orders = new Map<string, InOrder>()
  private readonly watchers = new Set<Shown>()
  private ticking: (() => void) | undefined
  of(id: string): Person | undefined {
    const mine = this.mine
    if (mine?.id === id) return mine
    const known = this.known[id]
    if (!known) this.ask(id)
    return known
  }
  refresh({ ids, space }: Shown): void {
    if (space) void this.askNicks(space)
    for (const id of ids) {
      if (this.mine?.id === id) continue
      this.asked.delete(id)
      this.ask(id)
    }
  }
  called(id: string, space?: string | null): string | undefined {
    if (space) {
      const nick = this.mine?.id === id ? account.user?.nicks?.[space] : this.nickIn(space)[id]
      if (nick) return nick
    }
    return this.of(id)?.name
  }
  nickIn(space: string): Record<string, string> {
    if (!this.spacesAsked.has(space)) {
      this.spacesAsked.add(space)
      this.tell(() => this.askNicks(space))
    }
    return this.nicknames[space] ?? {}
  }
  async told(ids: readonly string[], space: string): Promise<void> {
    for (const id of ids) this.called(id, space)
    await this.telling
  }
  watch(shown: Shown): () => void {
    this.watchers.add(shown)
    queueMicrotask(() => this.tick())
    this.ticking ??= every(() => this.tick(), ASK_EVERY)
    return () => {
      this.watchers.delete(shown)
      if (this.watchers.size) return
      this.ticking?.()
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
    if (this.waiting.size === 1) this.tell(() => this.flush())
  }
  private tell(ask: () => Promise<void>): void {
    this.telling = Promise.all([this.telling, Promise.resolve().then(ask)]).then(() => undefined)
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
      } catch (error: unknown) {
        quietly(error)
        setTimeout(() => {
          for (const id of chunk) this.asked.delete(id)
        }, ASK_EVERY)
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
    } catch (error: unknown) {
      quietly(error)
      this.spacesAsked.delete(space)
    }
  }
  private tick(): void {
    if (typeof document !== 'undefined' && document.hidden) return
    for (const shown of this.watchers) this.refresh(shown)
  }
  forget(): void {
    this.known = {}
    this.nicknames = {}
    this.asked.clear()
    this.waiting.clear()
    this.spacesAsked.clear()
    this.orders.clear()
  }
}
export const people = new People()
account.forgetWithSession(() => people.forget())
