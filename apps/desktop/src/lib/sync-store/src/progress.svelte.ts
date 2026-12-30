import { account, type SignIn } from '../../accounts/src/api'
import type { Missing } from '../../sync-client/src/api'
import { every } from '../../platform/src/api'
import type { Status } from './status'
import { sync } from './sync.svelte'

const LARGE = 100
const LOOKS_APART = 500
export interface Bringing {
  most: number
  left: number
  stuck: number
  known: boolean
  cut: boolean
  away: boolean
}
const NOTHING: Bringing = { most: 0, left: 0, stuck: 0, known: false, cut: false, away: false }
export function next(was: Bringing | null, status: Status, now: Missing | null): Bringing | null {
  if (status === 'off' || status === 'idle') return null
  if (!now) return was
  if (now.whole && !now.left) return null
  const { most, left, stuck, known, cut, away } = was ?? NOTHING
  return {
    most: most + Math.max(0, now.left + now.stuck - left - stuck),
    left: now.left,
    stuck: now.stuck,
    known: now.whole || (known && now.left > 0),
    cut: status === 'offline' || (cut && now.left >= left),
    away,
  }
}
class Progress {
  private counted = $state.raw<{ by: SignIn; now: Bringing } | null>(null)
  private readonly now = $derived(this.counted?.by.stands() ? this.counted.now : null)
  private looking = false
  readonly shown = $derived.by(() => {
    if (!this.now || this.now.away || sync.status === 'error') return null
    const { left, known, cut } = this.now
    const most = this.now.most - this.now.stuck
    return most < LARGE ? null : { done: most - left, most: known ? most : null, offline: cut }
  })
  readonly on = $derived(sync.status === 'syncing' || this.now !== null)
  follow(): () => void {
    return every(() => void this.look(), LOOKS_APART)
  }
  putAway(): void {
    if (this.counted && this.now) this.counted = { by: this.counted.by, now: { ...this.now, away: true } }
  }
  private async look(): Promise<void> {
    const { signIn } = account
    if (this.looking || !signIn) return
    this.looking = true
    try {
      const missing = await sync.missing()
      const now = next(this.now, sync.status, missing)
      this.counted = now && { by: signIn, now }
    } finally {
      this.looking = false
    }
  }
}
export const progress = new Progress()
