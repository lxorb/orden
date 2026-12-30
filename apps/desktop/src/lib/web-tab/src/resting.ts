import type { Page } from './pages.svelte'

export type Saver = 'off' | 'moderate' | 'balanced' | 'maximum'
const SAVERS: readonly Saver[] = ['off', 'moderate', 'balanced', 'maximum']
export function isSaver(value: unknown): value is Saver {
  return SAVERS.some((one) => one === value)
}
export const FROZEN_AFTER = 5 * 60_000
export const SAVING: Record<Exclude<Saver, 'off'>, { live: number; after: number }> = {
  moderate: { live: 16, after: 6 * 60 * 60_000 },
  balanced: { live: 10, after: 4 * 60 * 60_000 },
  maximum: { live: 6, after: 30 * 60_000 },
}
type Quiet = 'live' | 'onScreen' | 'frozen' | 'looked' | 'loading' | 'playing' | 'heard' | 'edited' | 'inPrivate'
export interface Resting {
  id: string
  busy: boolean
  page: Pick<Page, Quiet>
}
const mayFreeze = (one: Resting, now: number): boolean => !one.page.frozen && idle(one, now)
export const mayPark = (one: Resting, now: number): boolean =>
  one.page.edited === false && !one.page.inPrivate && idle(one, now)
function idle({ busy, page }: Resting, now: number): boolean {
  const quiet = !busy && !page.loading && !page.playing && now - page.heard >= FROZEN_AFTER
  return quiet && page.live && !page.onScreen
}
export function rest(one: Resting, saver: Saver, now: number): { act: 'freeze' | 'park' | null; again: number | null } {
  const { page } = one
  const away = Math.max(0, now - page.looked)
  const saving = saver === 'off' ? null : SAVING[saver]
  if (saving && away >= saving.after && mayPark(one, now)) return { act: 'park', again: FROZEN_AFTER }
  const answered = saving === null || page.edited !== null
  const freezing = away >= FROZEN_AFTER && answered && mayFreeze(one, now)
  const waits = [page.frozen || freezing ? null : FROZEN_AFTER - away, saving ? saving.after - away : null].filter(
    (wait) => wait !== null,
  )
  const soonest = waits.length ? waits.reduce((low, one) => Math.min(low, one), Infinity) : null
  return {
    act: freezing ? 'freeze' : null,
    again: soonest === null ? null : soonest > 0 ? soonest : FROZEN_AFTER,
  }
}
export function overCap(pages: readonly Resting[], saver: Saver, now: number): string[] {
  if (saver === 'off') return []
  const live = pages.filter((one) => one.page.live)
  const over = live.length - SAVING[saver].live
  if (over <= 0) return []
  return live
    .filter((one) => mayPark(one, now))
    .sort((one, other) => one.page.looked - other.page.looked)
    .slice(0, over)
    .map((one) => one.id)
}
