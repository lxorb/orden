import { account } from '../../accounts/src/api'
import { freed, inTurn, log, oneAtATime, retrying } from '../../platform/src/api'

interface Signed {
  here(): string | null | undefined
  gone(who: string): boolean
}
export interface Holding {
  accounts(): Promise<readonly string[]>
  forget(who: string, all: boolean): Promise<void>
}
async function each<T>(many: readonly T[], run: (one: T) => Promise<unknown>): Promise<void> {
  const ended = await Promise.allSettled(many.map(run))
  for (const one of ended) if (one.status === 'rejected') throw one.reason
}
export class Departures {
  private readonly later = retrying(() => void this.settle(), { waits: { first: 1_000, most: 600_000 } })
  constructor(
    private readonly what: string,
    private readonly holdings: readonly Holding[],
    private readonly signed: Signed,
  ) {}
  private turnOf(who: string): string {
    return `orden:${this.what}-of:${who}`
  }
  arrives(who: string): Promise<void> {
    return freed(this.turnOf(who))
  }
  readonly settle = oneAtATime(async (): Promise<void> => {
    try {
      if (this.signed.here() !== undefined) {
        await each(this.holdings, async (one) => each(await one.accounts(), (who) => this.compare(one, who)))
        this.later.rest()
        return
      }
    } catch (error) {
      log('warn', `${this.what}: what an account leaves here goes later: ${String(error)}`)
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
      () => this.turnOf(who),
      (turn) => turn.write(work),
    )
  }
}
const onThisDevice: Signed = {
  here: () => (account.whoIsIn() === undefined ? undefined : (account.who?.replace(/^guest:/, '') ?? null)),
  gone: (who) => account.isGone(who) || account.isGone(`guest:${who}`),
}
export function departuresOf(what: string, holdings: readonly Holding[]): Departures {
  const departures = new Departures(what, holdings, onThisDevice)
  const settle = () => void departures.settle()
  account.forgetWithSession(settle)
  account.holdsNoAccount(settle)
  settle()
  return departures
}
