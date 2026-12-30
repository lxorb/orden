import type { Core } from './core'
import { rests } from './files'
import { lacks } from './pass'
import type { SpaceState } from './places'

export interface Missing {
  left: number
  stuck: number
  whole: boolean
}
const isStuck = (core: Core, id: string): boolean => core.stuck.has(id) || core.unwrittenFor.has(id) || rests(core, id)
export function missing(
  core: Core,
  spaces: readonly SpaceState[],
  listed: (space: string) => number | undefined,
): Missing {
  let left = 0
  let stuck = 0
  let whole = true
  for (const space of spaces) {
    if (core.filesHeard.has(space.id)) {
      const before = stuck
      for (const entry of space.entries.values()) {
        if (!lacks(core, space, entry)) continue
        if (isStuck(core, entry.id)) stuck += 1
        else left += 1
      }
      whole &&= space.heardOut && (!space.news || stuck > before)
      continue
    }
    const notes = core.world.lazy ? undefined : listed(space.id)
    whole &&= notes !== undefined
    left += notes ?? 0
  }
  return { left, stuck, whole }
}
export const isMissing = (value: unknown): value is Missing =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Missing).left === 'number' &&
  typeof (value as Missing).stuck === 'number' &&
  typeof (value as Missing).whole === 'boolean'
