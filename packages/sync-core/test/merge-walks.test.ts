import { expect, test } from 'vitest'
import { mergedOn } from '../src/merged-on'
import { type Fault, faultsOf, KINDS, type Kind, threeOf } from './merge-walks'

const SEEDS = 1_000
const LOST: Record<Kind, readonly number[]> = {
  daily: [247, 570, 795],
  enter: [628, 795],
  edit: [795],
  join: [453],
  both: [],
  wrap: [542],
  plain: [],
  matter: [
    8, 9, 20, 25, 43, 48, 58, 141, 149, 323, 343, 416, 425, 460, 464, 494, 500, 513, 523, 544, 590, 594, 603, 605, 667,
    686, 691, 699, 721, 740, 756, 757, 782, 828, 865, 870, 879, 896, 912, 920,
  ],
}
const SPOILT: Record<Kind, readonly [most: number, ...Fault[]]> = {
  daily: [20, 'twice', 'order', 'broken'],
  enter: [19, 'twice', 'order', 'broken'],
  edit: [10, 'twice'],
  join: [14, 'twice'],
  both: [101, 'twice'],
  wrap: [3, 'twice'],
  plain: [3, 'twice'],
  matter: [139, 'twice'],
}
test.each(KINDS)(
  'a merge is no worse than the released one was, over random notes and changes: %s (lxorb/orden-issues#2857)',
  (kind) => {
    const found: string[] = []
    let spoilt = 0
    const [most, ...counted] = SPOILT[kind]
    for (let seed = 1; seed <= SEEDS; seed++) {
      const three = threeOf(kind, seed)
      const faults = faultsOf(...three, mergedOn(...three))
      spoilt += counted.filter((fault) => faults.has(fault)).length
      for (const fault of ['lost', 'matter', 'fence'] as const) {
        if (faults.has(fault) && !(fault === 'lost' && LOST[kind].includes(seed))) found.push(`${seed}: ${fault}`)
      }
    }
    expect(found).toEqual([])
    expect(spoilt).toBeLessThanOrEqual(most)
  },
)
