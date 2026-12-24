import { inks } from '../../glyphs/src/api'
import { siteIconSet } from '../../icons/src/api'
import { invoke } from '../../platform/src/api'
import { placesForgotten } from './place'
import { visited } from './visited'
import { originOf } from './web-data'
import { ownStore } from './web-data.svelte'

const RANGES = {
  quarter: 15 * 60_000,
  hour: 60 * 60_000,
  day: 24 * 60 * 60_000,
  week: 7 * 24 * 60 * 60_000,
  month: 28 * 24 * 60 * 60_000,
  all: null,
} as const
export type Range = keyof typeof RANGES
export const DEFAULT_RANGE: Range = 'hour'
export interface Asked {
  range: Range
  history: boolean
  site: boolean
  cache: boolean
}
export function sinceFor(range: Range, now: number): number {
  const back = RANGES[range]
  return back === null ? 0 : now - back
}
export function sitesSince(since: number): string[] {
  const seen = visited.all().filter((one) => one.last >= since)
  return [...new Set(seen.map((one) => originOf(one.url)).filter((one) => one !== null))]
}
export function storesOf(apart: readonly (string | null)[]): (string | null)[] {
  return [...new Set([null, ...apart.map(ownStore)])]
}
export async function clearData(asked: Asked, apart: readonly (string | null)[], now = Date.now()): Promise<void> {
  const since = sinceFor(asked.range, now)
  if (asked.site || asked.cache) {
    await invoke('web_clear', {
      stores: storesOf(apart),
      clearing: { since, site: asked.site, cache: asked.cache },
      sites: sitesSince(since),
    })
  }
  if (asked.history) {
    const gone = new Set(visited.removeSince(since))
    ;(await inks()).forgetInks()
    placesForgotten(since <= 0 ? null : gone)
    await (await siteIconSet()).siteIcons.forgetSince(since)
  }
}
