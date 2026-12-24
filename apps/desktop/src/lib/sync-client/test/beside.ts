import { hash32 } from '@orden/sync-core'
import {
  type Difference,
  type Kind,
  type Known,
  lockstep,
  type Options,
  type Pair,
  Random,
  saidOf,
  stem,
  type Step,
  wordsOf,
} from '@orden/sync-core/sim'
import { skewedDevice } from './sim-device'
import { nameOf } from '../src/places'

type Act = Extract<Step, { t: 'act' }>
const actsIn = (since: readonly Step[]): Act[] => since.flatMap((one) => (one.t === 'act' ? [one] : []))
type Hands = Map<string, Set<string>>
const add = (hands: Hands, hand: string, held: readonly string[]) =>
  hands.set(hand, new Set([...(hands.get(hand) ?? []), ...held]))
function onlyBetween(hands: Hands, one: readonly string[], other: readonly string[]): boolean {
  const holding = (word: string) => [...hands].filter(([, held]) => held.has(word)).map(([hand]) => hand)
  const without = (list: readonly string[], hand: string) =>
    list.filter((word) => holding(word).every((by, _, all) => all.length === 1 && by === hand)).join('\n')
  return hands.size > 1 && [...hands.keys()].every((hand) => without(one, hand) === without(other, hand))
}
function wroteBeside({ since, kind, words, old, now }: Difference): boolean {
  if (kind !== 'ordered' || !words.length) return false
  const hands: Hands = new Map()
  for (const { device, action } of actsIn(since))
    if ('words' in action)
      add(hands, `${String(device)}${action.t === 'edit-file' ? ' file' : ''}`, wordsOf(action.words))
  const answered = since.find((step) => step.t === 'answer')
  return words.every((path) => {
    const [one, other] = [wordsOf(old[path] ?? ''), wordsOf(now[path] ?? '')]
    const by = new Map(hands)
    const unheld = one.filter((word) => ![...hands.values()].some((held) => held.has(word)))
    if (answered) add(by, String(answered.device), unheld)
    return onlyBetween(by, one, other)
  })
}
function arrangedBeside({ since, where, old, now }: Difference): boolean {
  if (where !== 'order') return false
  const hands: Hands = new Map()
  for (const { device, action } of actsIn(since))
    for (const path of ['target' in action ? String(action.target) : '', 'name' in action ? action.name : ''])
      if (path) add(hands, String(device), [nameOf(path)])
  const rows = (said: string | null | undefined) => (said ?? '').split(/[\t\n]/).map(nameOf)
  const untied = (said: string | null | undefined) =>
    (said ?? '')
      .split('\n')
      .map((row) => row.split('\t').sort().join('\t'))
      .join('\n')
  return Object.keys({ ...old, ...now }).every(
    (at) => untied(old[at]) === untied(now[at]) || onlyBetween(hands, rows(old[at]), rows(now[at])),
  )
}
const TYPES = ['type', 'cut', 'drop-paragraph', 'append-day']
function cutWhileTyping({ since, kind, words }: Difference): boolean {
  const typed = new Set(actsIn(since).flatMap(({ action }) => ('words' in action ? wordsOf(action.words) : [])))
  const isTyped = (word: string) => typed.has(word)
  if (kind === 'found' || kind === 'kept' ? !words.every(isTyped) : kind !== 'lost' || words.some(isTyped)) return false
  const unsaved = new Set<number>()
  for (const step of since) {
    if (step.t === 'crash' && unsaved.has(step.device)) return true
    if (step.t !== 'act') continue
    if (TYPES.includes(step.action.t)) unsaved.add(step.device)
    else if (step.action.t === 'save') unsaved.delete(step.device)
  }
  return false
}
function deletedBesidePlace({ since, kind, words, old }: Difference): boolean {
  if (kind !== 'stale' && kind !== 'lost') return false
  const acts = actsIn(since).map(({ action }) => action)
  const plain = (path: string) => path.split('/').map(stem).join('/')
  const gone = acts.flatMap((one) => (one.t === 'delete' ? [plain(String(one.target))] : []))
  const isGone = (path: string) => gone.some((at) => plain(path) === at || plain(path).startsWith(`${at}/`))
  const left = new Set(Object.entries(old).flatMap(([path, text]) => (text && isGone(path) ? wordsOf(text) : [])))
  return acts.some((one) => one.t === 'place') && words.every((word) => left.has(word))
}
export const KNOWN: readonly Known[] = [
  { name: 'two wrote in one note: either order is right', holds: wroteBeside },
  { name: 'two arranged one folder, or two rows have one position: either order is right', holds: arrangedBeside },
  {
    name: 'two sides rewrote one place: the engine leaves out one of them, or says a word twice (lxorb/orden-issues#2857)',
    holds: ({ kind }) => kind === 'kept' || kind === 'once',
  },
  { name: 'typed and not saved when the power is cut: the engine loses it', holds: cutWhileTyping },
  {
    name: 'deleted while another device arranged the list: the engine may bring it back (lxorb/orden-issues#3033)',
    holds: deletedBesidePlace,
  },
]
const MIRROR: Partial<Record<Kind, Kind>> = {
  lost: 'found',
  found: 'lost',
  aside: 'kept',
  kept: 'aside',
  stale: 'revived',
  revived: 'stale',
  twice: 'once',
  once: 'twice',
}
const mirrored = (one: Difference): Difference => ({
  ...one,
  kind: MIRROR[one.kind] ?? one.kind,
  old: one.now,
  now: one.old,
})
export const EITHER_WAY = KNOWN.flatMap(({ name, holds }) => [
  { name, holds },
  { name, holds: (one: Difference) => holds(mirrored(one)) },
])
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
