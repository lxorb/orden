import { waited } from '../../platform/src/api'
import type { Held } from './rows'

const KEYS_AFTER_LOCK = 10_000
const ending = new Set<Session>()
export class Session {
  keys: Held | null = null
  private readonly shown = new AbortController()
  readonly signal = this.shown.signal
  renewed(held: Held): Held | null {
    if (this.keys) this.keys = held
    return this.keys
  }
  async end(begun: Promise<void>, machineLeft: boolean): Promise<void> {
    this.shown.abort()
    ending.add(this)
    if (machineLeft) for (const one of ending) one.keys = null
    await Promise.race([begun, waited(KEYS_AFTER_LOCK)])
    this.keys = null
    ending.delete(this)
  }
}
