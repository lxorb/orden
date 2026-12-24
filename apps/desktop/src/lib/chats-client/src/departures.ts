import { account } from '../../accounts/src/api'
import { disown, owers } from '../../held-database/src/api'
import { forget, freed, inTurn, isNative, log, oneAtATime, retrying, storedKeys } from '../../platform/src/api'
import { OWN_POINTERS } from './places'
import { idHere } from './server'

export const BLOCKED = 'orden:chat-blocked'
interface Signed {
  here(): string | null | undefined
  gone(who: string): boolean
}
interface Holding {
  accounts(): Promise<readonly string[]>
  forget(who: string, all: boolean): Promise<void>
}
const turnOf = (who: string) => `orden:chats-of:${who}`
async function each<T>(many: readonly T[], run: (one: T) => Promise<unknown>): Promise<void> {
  const ended = await Promise.allSettled(many.map(run))
  for (const one of ended) if (one.status === 'rejected') throw one.reason
}
export class Departures {
  private readonly later = retrying(() => void this.settle(), { waits: { first: 1_000, most: 600_000 } })
  constructor(
    private readonly signed: Signed,
    private readonly holdings: readonly Holding[],
  ) {}
  arrives(who: string): Promise<void> {
    return freed(turnOf(who))
  }
  readonly settle = oneAtATime(async (): Promise<void> => {
    try {
      if (this.signed.here() !== undefined) {
        await each(this.holdings, async (one) => each(await one.accounts(), (who) => this.compare(one, who)))
        this.later.rest()
        return
      }
    } catch (error) {
      log('warn', `chats: what an account leaves here goes later: ${String(error)}`)
    }
    this.later.again()
  })
  private compare(from: Holding, who: string): Promise<void> {
    const work = async () => {
      const here = this.signed.here()
      if (here === undefined) throw new Error('who is signed in is not known yet')
      if (here !== who) await from.forget(who, this.signed.gone(who))
    }
    return inTurn(
      () => turnOf(who),
      (turn) => turn.write(work),
    )
  }
}
const native = () => import('./native-cache')
const inApp: Holding = {
  accounts: async () => (await native()).nativeAccounts(),
  forget: async (who, all) => (await native()).forgetNative(who, all),
}
const ofChats = (kind: string) => /^chat(-|$)/.test(kind)
const inBrowser: Holding = {
  accounts: () => owers(ofChats),
  forget: async (who, all) => {
    if (all) await disown(ofChats, who)
  },
}
const inKeys = (key: string): Holding => ({
  accounts: () => Promise.resolve(storedKeys().flatMap((one) => (one.startsWith(key) ? [one.slice(key.length)] : []))),
  forget: (who, all) => {
    if (all) forget(key + who)
    return Promise.resolve()
  },
})
export const departures = new Departures(
  {
    here: () => (account.whoIsIn() === undefined ? undefined : idHere()),
    gone: (who) => account.isGone(who) || account.isGone(`guest:${who}`),
  },
  [...(isNative ? [inApp] : []), inBrowser, inKeys(`${BLOCKED}:`), inKeys(`${OWN_POINTERS}:`)],
)
account.forgetWithSession(() => void departures.settle())
account.holdsNoAccount(() => void departures.settle())
void departures.settle()
