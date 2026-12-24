import { hash32 } from '@orden/sync-core'
import {
  cutWhileTyping,
  deletedWhileArranged,
  type Known,
  lockstep,
  type Options,
  type Pair,
  Random,
  saidOf,
} from '@orden/sync-core/sim'
import { skewedDevice } from './sim-device'

export const KNOWN: readonly Known[] = [
  {
    name: 'two devices wrote at one place: either order is right',
    holds: ({ kind }) => kind === 'ordered',
  },
  {
    name: 'two sides rewrote one place: the engine leaves out one of them, or says a word twice (lxorb/orden-issues#2857)',
    holds: ({ kind }) => kind === 'kept' || kind === 'aside' || kind === 'once',
  },
  {
    name: 'typed and not saved when the power is cut: the engine loses it, a core may keep it',
    holds: cutWhileTyping,
  },
  {
    name: 'deleted while another device arranged the list: the engine may bring it back (lxorb/orden-issues#3033)',
    holds: deletedWhileArranged,
  },
]
export const engine = { device: skewedDevice }
export const otherDice: Omit<Options, 'seed'> = {
  device: (id, clock, random, seeded) =>
    skewedDevice(id, clock, new Random(hash32(random.int(2 ** 31), 'other')), seeded),
}
export async function beside(pair: Pair, from: number, count: number) {
  const said: string[] = []
  const ended: Record<string, number> = {}
  for (let seed = from; seed < from + count && said.length < 5; seed++) {
    const verdict = await lockstep(pair, seed)
    if (verdict.found) said.push(saidOf(verdict))
    if (verdict.known !== undefined) ended[verdict.known] = (ended[verdict.known] ?? 0) + 1
  }
  return { said: said.join('\n'), ended }
}
