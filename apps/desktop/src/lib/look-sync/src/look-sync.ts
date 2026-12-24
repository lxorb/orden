import { lookIn, type Look } from '@orden/sync-core'
import type { AccountOwed, SignIn } from '../../accounts/src/api'

export interface LookWorld {
  owed(landed: (answer: { look?: unknown }) => void): AccountOwed
  who(): string | null
  holder: { read(): string | null; write(who: string): void }
  given(): boolean
  wearFirst(): Promise<void>
  look(): Look
  wear(look: Look): Promise<void>
  read(me: SignIn): Promise<{ look?: unknown }>
}
export class LookSync {
  private readonly owed: AccountOwed
  constructor(private readonly world: LookWorld) {
    this.owed = world.owed(({ look }) => {
      const theirs = lookIn(look)
      if (theirs) void world.wear(theirs)
    })
  }
  picked(): void {
    const look = lookIn(this.world.look())
    if (look) this.owed.send({ look })
  }
  async adopt(me: SignIn): Promise<void> {
    const { owed } = this
    const { holder } = this.world
    const who = this.world.who()
    const wearer = holder.read()
    if (who && wearer !== who) {
      if (wearer !== null) await this.world.wearFirst()
      if (!me.stands()) return
      holder.write(who)
    }
    await owed.settle(me)
    if (!me.stands() || owed.standing) return
    const asked = owed.sends
    let remote: { look?: unknown }
    try {
      remote = await this.world.read(me)
    } catch {
      return
    }
    if (!me.stands() || owed.sends !== asked) return
    const theirs = lookIn(remote.look)
    if (theirs) await this.world.wear(theirs)
    else if (!this.world.given()) this.picked()
  }
}
