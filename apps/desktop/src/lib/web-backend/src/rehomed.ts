import { movedTo, within } from '../../platform/src/api'
import type { Trashed } from './web/store'

export function rehomed<T extends Trashed>(all: readonly T[], from: string, to: string): T[] {
  const gone = all.reduce(
    (last, one) => (one.kind !== 'note' && within(one.from, from) !== null ? Math.max(last, one.trashedAt) : last),
    -Infinity,
  )
  return all.map((one) => {
    const now = one.from !== from && one.trashedAt > gone ? movedTo(one.from, from, to) : null
    return now === null ? one : { ...one, from: now }
  })
}
