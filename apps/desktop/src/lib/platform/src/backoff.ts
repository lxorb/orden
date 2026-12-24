const POLL_BUSY = 20_000
const POLL_IDLE_MAX = 120_000
const POLL_HIDDEN_MAX = 600_000
export const RECONCILE_INTERVAL = 300_000
export const pollDelay = (quiet: number, hidden: boolean): number =>
  Math.min(POLL_BUSY * 2 ** quiet, hidden ? POLL_HIDDEN_MAX : POLL_IDLE_MAX)
const ROOM_MAX = 20_000
const LINK_MAX = 5_000
const SPREAD = 0.3
const doubled = (first: number, most: number, tries: number, spread: number): number =>
  Math.round(Math.min(first * 2 ** Math.max(0, tries - 1), most) * (1 + SPREAD * (spread * 2 - 1)))
export const roomDelay = (tries: number, spread = Math.random()): number => doubled(400, ROOM_MAX, tries, spread)
export const linkDelay = (tries: number, hidden: boolean, spread = Math.random()): number =>
  doubled(250, hidden ? ROOM_MAX : LINK_MAX, tries, spread)
export const SAVE_DELAY = 400
export const SAVE_AT_MOST = 2000
export const BEAT_EVERY = 10_000
export const passing = (status: number): boolean => [408, 425, 429].includes(status) || status >= 500
