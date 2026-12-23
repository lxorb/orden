import { lookIn, type Look } from '@orden/sync-core'
import type { OwedMark } from './owed-mark'

export interface LookWorld<Me> {
  owing: OwedMark
  me(): Me | null
  who(): string | null
  holder: { read(): string | null; write(who: string): void }
  given(): boolean
  wearFirst(): Promise<void>
  look(): Look
  wear(look: Look): Promise<void>
  read(me: Me): Promise<{ look?: unknown }>
  save(me: Me, look: Look): Promise<unknown>
}
export class LookSync<Me> {
  private session = 0
  private sent = 0
  private saving = 0
  private owed = false
  constructor(private readonly world: LookWorld<Me>) {}
  picked(): void {
    this.sent++
    const ticket = this.world.owing.mark()
    const me = this.world.me()
    if (me) void this.push(me, ticket)
  }
  async adopt(me: Me): Promise<void> {
    const session = this.session
    const who = this.world.who()
    const holder = this.world.holder.read()
    if (who && holder !== who) {
      if (holder !== null) {
        this.world.owing.drop()
        await this.world.wearFirst()
      }
      if (this.session !== session) return
      this.world.holder.write(who)
    }
    const owing = this.owed || (this.world.owing.standing && this.saving === 0)
    if (owing) await this.push(me, this.world.owing.mark())
    if (this.session !== session || this.owed) return
    const asked = this.sent
    let remote: { look?: unknown }
    try {
      remote = await this.world.read(me)
    } catch {
      return
    }
    if (this.session !== session || this.sent !== asked || this.saving > 0) return
    const theirs = lookIn(remote.look)
    if (theirs) await this.world.wear(theirs)
    else if (!this.world.given()) await this.push(me, 0)
  }
  forget(): void {
    this.session++
    this.owed = false
    this.saving = 0
  }
  private async push(me: Me, ticket: number): Promise<void> {
    const look = lookIn(this.world.look())
    if (!look) return
    const session = this.session
    this.owed = false
    this.saving++
    try {
      await this.world.save(me, look)
      if (this.session === session) this.world.owing.heard(ticket)
    } catch {
      if (this.session === session) this.owed = true
    } finally {
      if (this.session === session) this.saving--
    }
  }
}
