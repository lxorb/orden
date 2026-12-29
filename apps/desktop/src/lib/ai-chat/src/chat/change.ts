import { type Goal, jsonOf, type Thread, type Turn } from '../../../ai-providers/src/api'
import { wordsHash } from '../../../platform/src/api'
import { laterGoal } from './goals'
import { asWritten, inPlace, placed } from './thread-file'

export type Fields = Record<string, unknown>
type Order = 'latest' | 'latest with the model' | 'goal'
const ORDERS: Record<Exclude<keyof Thread, 'own' | 'turns' | 'changed'>, Order> = {
  id: 'latest',
  space: 'latest',
  created: 'latest',
  updated: 'latest',
  title: 'latest',
  parent: 'latest',
  answered: 'latest',
  seen: 'latest',
  answering: 'latest',
  state: 'latest',
  provider: 'latest with the model',
  model: 'latest with the model',
  effort: 'latest',
  fast: 'latest',
  mode: 'latest',
  without: 'latest',
  only: 'latest',
  usage: 'latest',
  spent: 'latest',
  autocompact: 'latest',
  archived: 'latest',
  pinned: 'latest',
  goal: 'goal',
}
const orderOf = (name: string): Order => (ORDERS as Record<string, Order>)[name] ?? 'latest'
const stampOf = (name: string): string => (orderOf(name) === 'latest with the model' ? 'model' : name)
export function copied<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
export const ownFields = (thread: Thread): Fields =>
  copied({ ...thread, ...thread.own, own: undefined, answering: undefined, changed: undefined, turns: undefined })
type Marks = ReadonlyMap<string, string>
const MARKS = {
  fields: (thread: Thread): Marks =>
    new Map(
      Object.entries(copied({ ...ownFields(thread), answering: thread.answering })).map(([name, value]) => [
        name,
        jsonOf(value),
      ]),
    ),
  turns: (thread: Thread, was?: Marks): Marks =>
    new Map(
      placed(asWritten(thread).turns, was && ((id) => was.has(id))).map((turn) => [turn.id, wordsHash(jsonOf(turn))]),
    ),
}
type Kind = keyof typeof MARKS
const seen = { fields: new WeakMap<Thread, Marks>(), turns: new WeakMap<Thread, Marks>() }
export function stamp(thread: Thread, ...kinds: Kind[]): void {
  for (const kind of kinds) {
    const last = seen[kind].get(thread)
    const now = MARKS[kind](thread, last)
    const was = last ?? now
    seen[kind].set(thread, now)
    const names = [...new Set([...was.keys(), ...now.keys()])].filter((name) => was.get(name) !== now.get(name))
    const changed = { ...thread.changed }
    const at = Date.now()
    for (const name of new Set(names.map(stampOf))) changed[name] = Math.max(at, (changed[name] ?? 0) + 1)
    if (names.length) thread.changed = changed
  }
}
export interface Known {
  changed: Record<string, number>
  marks: Marks
}
export const knownOf = (thread: Thread): Known => ({
  changed: thread.changed ?? {},
  marks: new Map([...(seen.fields.get(thread) ?? []), ...(seen.turns.get(thread) ?? [])]),
})
export function asRead(thread: Thread, same = thread): Known {
  for (const kind of ['fields', 'turns'] as const)
    seen[kind].set(thread, (same === thread ? undefined : seen[kind].get(same)) ?? MARKS[kind](thread))
  return knownOf(thread)
}
export function withoutTurns(thread: Thread): Thread {
  const names = new Set([...Object.keys(ORDERS), ...Object.keys(ownFields(thread))])
  const changed = Object.fromEntries(Object.entries(thread.changed ?? {}).filter(([name]) => names.has(name)))
  return { ...(ownFields(thread) as unknown as Thread), changed, turns: [] }
}
export const whole = (thread: Thread): Thread => ({
  ...(ownFields(thread) as unknown as Thread),
  changed: { ...thread.changed },
  turns: copied(asWritten(thread).turns),
})
export function changedSince(base: Known, one: Thread, all: Thread): Thread {
  const { marks } = knownOf(one)
  const other = [...new Set([...marks.keys(), ...base.marks.keys()])].filter(
    (name) => marks.get(name) !== base.marks.get(name),
  )
  const names = new Set(other.map(stampOf))
  const changed = Object.entries(all.changed ?? {}).filter(([name, at]) => at !== base.changed[name] || names.has(name))
  return changedOnly({ ...all, changed: Object.fromEntries(changed) })
}
export function changedOnly(thread: Thread): Thread {
  const { changed = {} } = thread
  const fields = Object.entries(thread).filter(([name]) => Object.hasOwn(changed, stampOf(name)))
  const turns = thread.turns.filter(({ id }) => Object.hasOwn(changed, id))
  return { ...(Object.fromEntries(fields) as unknown as Thread), changed, turns }
}
const textOf = (value: unknown): string => (value === undefined ? '' : jsonOf(value))
function larger<T>(one: T, other: T): T {
  const [mine, theirs] = [textOf(one), textOf(other)]
  return theirs.length - mine.length > 0 || (theirs.length === mine.length && theirs > mine) ? other : one
}
export function joined(one: Thread, other: Thread): Thread {
  const [held, put] = [one, other].map(({ changed = {} }) => changed) as [
    Record<string, number>,
    Record<string, number>,
  ]
  const later = <T>(name: string, mine: T, theirs: T): T => {
    const by = (held[name] ?? 0) - (put[name] ?? 0)
    return by ? (by > 0 ? mine : theirs) : larger(mine, theirs)
  }
  const modelOf = ({ provider, model }: Partial<Thread>) => (model === undefined ? undefined : { provider, model })
  const withModel: Fields = { ...later('model', modelOf(one), modelOf(other)) }
  const fieldOf = (name: string, mine: unknown, theirs: unknown): unknown => {
    const order = orderOf(name)
    if (order === 'latest with the model') return withModel[name]
    if (order !== 'goal') return later(name, mine, theirs)
    const [goal, same] = [laterGoal(mine as Goal, theirs as Goal), laterGoal(theirs as Goal, mine as Goal)]
    return goal === same ? goal : larger(goal, same)
  }
  const names = (all: object, more: object) => [...new Set([...Object.keys(all), ...Object.keys(more)])]
  const [mine, theirs] = [{ ...one } as Fields, { ...other } as Fields]
  const fields = names(one, other)
    .filter((name) => name !== 'changed' && name !== 'turns')
    .map((name) => [name, fieldOf(name, mine[name], theirs[name])] as const)
  const [ours, those] = [one, other].map(({ turns }) => Object.fromEntries(turns.map((turn) => [turn.id, turn]))) as [
    Record<string, Turn | undefined>,
    Record<string, Turn | undefined>,
  ]
  const turns = names(ours, those).flatMap((id) => later(id, ours[id], those[id]) ?? [])
  return {
    ...(Object.fromEntries(fields.filter(([, value]) => value !== undefined)) as unknown as Thread),
    changed: Object.fromEntries(names(held, put).map((name) => [name, Math.max(held[name] ?? 0, put[name] ?? 0)])),
    turns: turns.sort(inPlace),
  }
}
