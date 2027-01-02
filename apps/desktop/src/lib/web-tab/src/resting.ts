import type { Page } from './pages.svelte'

export type Saver = 'off' | 'moderate' | 'balanced' | 'maximum'
const SAVERS: readonly Saver[] = ['off', 'moderate', 'balanced', 'maximum']
export function isSaver(value: unknown): value is Saver {
  return SAVERS.some((one) => one === value)
}
export const QUIET_AFTER = 5 * 60_000
export const SAVING: Record<Exclude<Saver, 'off'>, { live: number; after: number }> = {
  moderate: { live: 16, after: 6 * 60 * 60_000 },
  balanced: { live: 10, after: 4 * 60 * 60_000 },
  maximum: { live: 6, after: 30 * 60_000 },
}
type Quiet = 'live' | 'onScreen' | 'looked' | 'loading' | 'playing' | 'heard' | 'edited' | 'inPrivate'
export interface Resting {
  id: string
  busy: boolean
  page: Pick<Page, Quiet>
}
export const mayPark = (one: Resting): boolean => one.page.edited === false && !one.page.inPrivate && idle(one)
function idle({ busy, page }: Resting): boolean {
  const quiet = !busy && !page.loading && !page.playing && page.heard() >= QUIET_AFTER
  return quiet && page.live && !page.onScreen
}
export function rest(one: Resting, saver: Saver): { park: boolean; again: number | null } {
  if (saver === 'off') return { park: false, again: null }
  const left = SAVING[saver].after - one.page.looked()
  return left > 0 ? { park: false, again: left } : { park: mayPark(one), again: QUIET_AFTER }
}
export function overCap(pages: readonly Resting[], saver: Saver): string[] {
  if (saver === 'off') return []
  const live = pages.filter((one) => one.page.live)
  const over = live.length - SAVING[saver].live
  if (over <= 0) return []
  return live
    .filter(mayPark)
    .sort((one, other) => other.page.looked() - one.page.looked())
    .slice(0, over)
    .map((one) => one.id)
}
