const POLL_BUSY = 20_000
const POLL_IDLE_MAX = 120_000
const POLL_HIDDEN_MAX = 600_000
export const RECONCILE_INTERVAL = 300_000
export const pollDelay = (quiet: number, hidden: boolean): number =>
  Math.min(POLL_BUSY * 2 ** quiet, hidden ? POLL_HIDDEN_MAX : POLL_IDLE_MAX)
export interface Waits {
  first: number
  most: number
  hidden?: number
}
export const ROOM_WAITS: Waits = { first: 400, most: 20_000, hidden: 20_000 }
export const LINK_WAITS: Waits = { first: 250, most: 5_000 }
const HIDDEN = 4
const SPREAD = 0.3
export function waitBefore(waits: Waits, tries: number, hidden: boolean, spread = Math.random()): number {
  const { first, most } = waits
  const wait = Math.min(first * 2 ** Math.max(0, tries - 1), hidden ? (waits.hidden ?? most * HIDDEN) : most)
  return Math.round(wait * (1 + SPREAD * (spread * 2 - 1)))
}
export const SAVE_DELAY = 400
export const SAVE_AT_MOST = 2000
export const BEAT_EVERY = 10_000
export const passing = (status: number): boolean => [408, 425, 429].includes(status) || status >= 500
