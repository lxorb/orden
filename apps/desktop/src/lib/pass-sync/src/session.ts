import { waited } from '../../platform/src/api'
import type { Held } from './rows'

const KEYS_AFTER_LOCK = 10_000
export class Session {
  keys: Held | null = null
  private readonly shown = new AbortController()
  readonly signal = this.shown.signal
  renewed(held: Held): Held | null {
    if (this.keys) this.keys = held
    return this.keys
  }
  async end(begun: Promise<void>): Promise<void> {
    this.shown.abort()
    await Promise.race([begun, waited(KEYS_AFTER_LOCK)])
    this.keys = null
  }
}
