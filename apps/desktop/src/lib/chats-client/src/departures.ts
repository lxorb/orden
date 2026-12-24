import { account } from '../../accounts/src/api'
import { inTurn, isBoolean, isRecord, Kept, log, oneAtATime, recordOf, retrying, without } from '../../platform/src/api'
import { cacheOf, dropFiles } from './kept-cache'
import { idHere } from './server'

const KEY = 'orden:chats-held'
const GOES = ['nothing', 'shown', 'all'] as const
interface Held {
  readonly user: boolean
  readonly goes: (typeof GOES)[number]
}
const isHeld = (one: unknown): one is Held =>
  isRecord(one) && isBoolean(one.user) && GOES.some((goes) => goes === one.goes)
const leaving = (one: Held | undefined) => one !== undefined && one.goes !== 'nothing'
export class Departures {
  private readonly held = new Kept<Record<string, Held>>(KEY, (saved) => recordOf(saved, isHeld))
  private readonly later = retrying(() => void this.settle())
  constructor(private readonly forget: (who: string, user: boolean, all: boolean) => Promise<void>) {}
  async arrives(who: string, user: boolean): Promise<void> {
    const stays = () => this.held.change((held) => ({ ...held, [who]: { user, goes: 'nothing' } }))
    if (leaving(this.held.now[who])) await this.alone(who, stays)
    else stays()
    this.onlyHere(who)
  }
  onlyHere(who: string | null): void {
    for (const [other, { goes }] of Object.entries(this.held.now))
      if (other !== who && goes === 'nothing') this.leaves(other, false)
    void this.settle()
  }
  leaves(who: string, all: boolean): void {
    this.held.change((held) => {
      const { user, goes } = held[who] ?? { user: true, goes: 'nothing' }
      return { ...held, [who]: { user, goes: all || goes === 'all' ? 'all' : 'shown' } }
    })
  }
  readonly settle = oneAtATime(async (): Promise<void> => {
    const owed = () => Object.entries(this.held.now).filter(([, one]) => leaving(one))
    for (const [who] of owed())
      await this.alone(who, async () => {
        const one = this.held.now[who]
        if (!one || !leaving(one)) return
        await this.forget(who, one.user, one.goes === 'all')
        this.held.change((held) => (held[who]?.goes === one.goes ? without(held, who) : held))
      }).catch((error: unknown) => log('warn', `chats: what an account leaves here goes later: ${String(error)}`))
    if (owed().length) this.later.again()
    else this.later.rest()
  })
  private readonly alone = (who: string, work: () => void | Promise<void>): Promise<void> =>
    inTurn(
      () => `${KEY}:${who}`,
      (turn) => turn.write(work),
    )
}
export const departures = new Departures(async (who, user, all) => {
  await (await cacheOf(who, user)).forget(all)
  if (!all) return
  await dropFiles(who)
  await (await import('./voice')).dropLeft(who)
})
void departures.settle()
account.holdsNoAccount(() => departures.onlyHere(idHere()))
