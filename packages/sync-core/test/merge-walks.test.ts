import { expect, test } from 'vitest'
import { diverge } from '../src/diverge'
import { mergedOn } from '../src/merged-on'
import { type Fault, faultsOf, KINDS, type Kind, threeOf } from './merge-walks'

const SEEDS = 1_000
const HARM: readonly Fault[] = ['lost', 'matter', 'fence', 'glued']
const KNOWN: Record<Kind, { devices: number; file: number; known: Partial<Record<Fault, readonly number[]>> }> = {
  daily: { devices: 21, file: 25, known: { lost: [191, 220, 510, 816] } },
  enter: { devices: 20, file: 21, known: { lost: [313, 510, 871], matter: [247] } },
  near: {
    devices: 222,
    file: 222,
    known: {
      lost: [
        35, 79, 90, 146, 173, 207, 217, 239, 272, 281, 313, 318, 337, 338, 341, 437, 438, 506, 510, 518, 531, 542, 570,
        585, 617, 624, 635, 638, 641, 671, 676, 698, 761, 774, 786, 795, 813, 871, 873, 901, 929, 963, 965, 991,
      ],
    },
  },
  edit: { devices: 15, file: 14, known: { lost: [220, 510] } },
  join: { devices: 6, file: 6, known: { lost: [505] } },
  both: { devices: 6, file: 6, known: { lost: [437, 963] } },
  wrap: { devices: 1, file: 1, known: { lost: [386, 437] } },
  plain: { devices: 1, file: 1, known: {} },
  matter: {
    devices: 77,
    file: 83,
    known: {
      lost: [
        34, 36, 47, 81, 94, 95, 113, 116, 131, 168, 179, 193, 212, 238, 255, 307, 343, 349, 355, 356, 360, 365, 376,
        378, 453, 466, 488, 517, 575, 578, 608, 624, 647, 655, 666, 672, 700, 738, 757, 758, 789, 795, 815, 834, 871,
        872, 883, 894, 900, 923, 950, 977, 989,
      ],
    },
  },
}
const ROUTES = {
  devices: ([base, local, remote]: readonly [string, string, string], seed: number) =>
    diverge(base, local, remote, { local: seed % 2, remote: 1 - (seed % 2) }).resolution,
  file: (texts: readonly [string, string, string]) => mergedOn(...texts),
}
test.each(KINDS.flatMap((kind) => [[kind, 'devices'] as const, [kind, 'file'] as const]))(
  'over random notes and changes a merge does no harm but what is known: %s, by the way of the %s (lxorb/orden-issues#3109)',
  (kind, route) => {
    const found: string[] = []
    let spoilt = 0
    for (let seed = 1; seed <= SEEDS; seed++) {
      const three = threeOf(kind, seed)
      const out = ROUTES[route](three.texts, seed)
      if (out === null) continue
      for (const fault of faultsOf(three, out)) {
        if (!HARM.includes(fault)) spoilt++
        else if (!KNOWN[kind].known[fault]?.includes(seed)) found.push(`${String(seed)}: ${fault}`)
      }
    }
    expect(found).toEqual([])
    expect(spoilt).toBeLessThanOrEqual(KNOWN[kind][route])
  },
)
