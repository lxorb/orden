import { isNumber, isRecord, isString, without } from '../../../platform/src/api'
import {
  FIRST_MODE,
  isAtWork,
  isSessionState,
  list,
  modeIn,
  movedSince,
  present,
  text,
  type Compaction,
  type LimitWindow,
  type NoticeCode,
  type Part,
  type SessionState,
  type Thread,
  type ThreadHead,
  type ToolOutput,
  type ToolState,
  type Turn,
  type Usage,
} from '../../../ai-providers/src/api'
import { asksOf } from './asks'
import { type Answering, isWaitedFor } from './claims'
import { isEffort } from './effort'
import { textOf } from './transcript'
import { isLive } from './turn'
import { turns } from './turns.svelte'
import { noUsage } from './usage'

type Value = Record<string, unknown>
const number = (value: unknown): number => (isNumber(value) ? value : 0)
const strings = (value: unknown): string[] => list(value).filter(isString)
const fitting = <Fields extends object>(
  tests: Record<keyof Fields & string, (value: unknown) => boolean>,
  value: object,
): Partial<Fields> => {
  const names = Object.keys(tests) as (keyof Fields & string)[]
  const all = value as Record<keyof Fields, unknown>
  return Object.fromEntries(
    names.filter((name) => tests[name](all[name])).map((name) => [name, all[name]]),
  ) as Partial<Fields>
}
const WORDS = 2_000
export function wordsOf(thread: Thread): string {
  return thread.turns
    .flatMap((turn) => [turn.draft?.text ?? '', textOf(turn.parts, ' ')])
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, WORDS)
}
type Place = Pick<ThreadHead, 'parent' | 'answered' | 'seen' | 'state' | 'pinned'>
const PLACE = {
  parent: (value: unknown) => isString(value) && value !== '',
  answered: isNumber,
  seen: isNumber,
  state: isSessionState,
  pinned: isNumber,
}
const placeIn = (value: object, elsewhere: boolean): Partial<Place> => {
  const place = fitting<Place>(PLACE, value)
  return !elsewhere && place.state && isAtWork(place.state) ? { ...place, state: 'interrupted' } : place
}
function stateKept({ id, state }: Thread): SessionState | undefined {
  const { at } = turns.of(id).turn
  if (at === 'answering' && asksOf(id).length) return 'needs-input'
  return at === 'answering' || at === 'stopping' ? 'running' : state
}
const stateShown = (id: string, state: SessionState | undefined): SessionState | undefined =>
  isWaitedFor(id) && !(state && isAtWork(state)) ? 'waiting' : state
function stateNow(thread: Thread): SessionState | undefined {
  const { turn } = turns.of(thread.id)
  const kept = stateKept(thread)
  if (kept && isAtWork(kept)) return kept
  if (isLive(turn) || turn.at === 'elsewhere') return 'running'
  return stateShown(thread.id, kept)
}
export type Chosen = Pick<Thread, 'provider' | 'model' | 'effort' | 'fast'>
export const chosenIn = (thread: Thread): Chosen => ({ ...thread, ...thread.own })
export function headOf(thread: Thread, words = wordsOf(thread)): ThreadHead {
  const { id, title, updated, archived } = thread
  const { provider, model } = chosenIn(thread)
  return {
    id,
    title,
    provider,
    model,
    updated,
    words,
    ...placeIn(thread, true),
    ...present({ archived, state: stateNow(thread) }),
  }
}
const usageIn = (value: unknown): Usage =>
  isRecord(value)
    ? {
        input: number(value.input),
        cached: number(value.cached),
        output: number(value.output),
        reasoning: number(value.reasoning),
        window: isNumber(value.window) ? value.window : null,
        ...fitting<Pick<Usage, 'cost'>>({ cost: isNumber }, value),
      }
    : noUsage(null)
const NOTICES: readonly NoticeCode[] = [
  'compacted',
  'model',
  'steps',
  'max_tokens',
  'refusal',
  'error',
  'stopped',
  'no_tools',
  'command',
  'tasks',
]
const STATES: readonly ToolState[] = ['ok', 'error', 'running']
const stateIn = (value: unknown, elsewhere: boolean): ToolState => {
  const state = STATES.find((one) => one === value) ?? 'error'
  return state === 'running' && !elsewhere ? 'error' : state
}
const outputIn = (value: Value): ToolOutput => ({
  text: text(value.text),
  images: list(value.images).flatMap((one) =>
    isRecord(one) && isString(one.mime) && isString(one.data) ? [{ mime: one.mime, data: one.data }] : [],
  ),
  error: value.error === true,
  ...fitting<Pick<ToolOutput, 'agent'>>({ agent: isString }, value),
})
const compactionOf = (value: unknown): Compaction | undefined =>
  isRecord(value) && isString(value.upTo) ? (value as unknown as Compaction) : undefined
const isCount = (value: unknown) => value === null || isNumber(value)
const isLimit = (value: unknown): value is LimitWindow =>
  isRecord(value) &&
  isNumber(value.used) &&
  isCount(value.minutes) &&
  isCount(value.resets) &&
  (value.name === undefined || isString(value.name))
function partIn(value: unknown, elsewhere: boolean): Part | null {
  if (!isRecord(value)) return null
  const { kind, result, change, id, verb } = value
  if (kind === 'text') return isString(value.text) ? { kind, text: value.text } : null
  if (kind === 'thinking') return isString(value.text) ? { kind, text: value.text, ms: number(value.ms) } : null
  if (kind === 'notice') {
    const code = NOTICES.find((one) => one === value.code)
    const threads = strings(value.threads)
    const limits = list(value.limits).filter(isLimit)
    const compaction = compactionOf(value.compaction)
    return code
      ? {
          kind,
          code,
          text: text(value.text),
          ...(threads.length ? { threads } : {}),
          ...(limits.length ? { limits } : {}),
          ...present({ compaction }),
        }
      : null
  }
  if (kind !== 'tool' || !isString(id) || !isString(verb)) return null
  return {
    kind,
    id,
    verb,
    args: value.args ?? {},
    state: stateIn(value.state, elsewhere),
    ...fitting<{ at: number }>({ at: isNumber }, value),
    ...(isRecord(result) ? { result: outputIn(result) } : {}),
    ...(isRecord(change) && isString(change.path)
      ? { change: { path: change.path, added: number(change.added), removed: number(change.removed) } }
      : {}),
  }
}
function turnIn(value: unknown, elsewhere: boolean): Turn | null {
  if (!isRecord(value) || !isString(value.id) || (value.role !== 'you' && value.role !== 'model')) return null
  const parts = list(value.parts)
    .map((one) => partIn(one, elsewhere))
    .filter((one) => one !== null)
  const turn = { ...(value as unknown as Turn), parts, at: number(value.at) }
  if (!isString(turn.context)) delete turn.context
  if (!isPlace(turn.place)) delete turn.place
  return turn
}
const GONE_AFTER = 3 * 60_000
export const answeredLately = ({ answeringAt }: Value): boolean =>
  isNumber(answeringAt) && Date.now() - answeringAt < GONE_AFTER
const ENDED: ReadonlySet<NoticeCode> = new Set<NoticeCode>(['stopped', 'error', 'steps', 'max_tokens', 'refusal'])
function cutOff(turns: Turn[], answering: string): void {
  const turn = turns.find((one) => one.id === answering)
  if (!turn || turn.parts.some((one) => one.kind === 'notice' && ENDED.has(one.code))) return
  turn.parts.push({ kind: 'notice', code: 'stopped', text: '' })
}
const APART = 1 / 1024
type TurnPlace = NonNullable<Turn['place']>
const isPlace = (value: unknown): boolean =>
  Array.isArray(value) && value.length % 2 === 1 && value.every((one, i) => (i % 2 ? isString : isNumber)(one))
const placeOf = ({ place, at }: Turn): TurnPlace => place ?? [at]
const spotOf = (turn: Turn): TurnPlace => [...placeOf(turn), turn.id]
export function inPlace(one: Turn, other: Turn): number {
  const [mine, theirs] = [spotOf(one), spotOf(other)]
  const at = mine.findIndex((part, i) => part !== theirs[i])
  const [here, there] = [mine[at], theirs[at]]
  if (here === undefined || there === undefined) return mine.length - theirs.length
  return here < there ? -1 : 1
}
const beside = (turn: Turn, by: number): TurnPlace => {
  const place = placeOf(turn)
  return [...place.slice(0, -1), Number(place.at(-1)) + by]
}
function putBetween(turn: Turn, last?: Turn, next?: Turn): void {
  const fits = (place: TurnPlace) => {
    const put = { ...turn, place }
    return (!last || inPlace(last, put) < 0) && (!next || inPlace(put, next) < 0)
  }
  if (fits(placeOf(turn))) return
  const tries = [...(last ? [beside(last, APART)] : []), ...(next ? [beside(next, -APART)] : [])]
  turn.place = tries.find(fits) ?? [...(last ? spotOf(last) : []), 0]
}
export function placed(turns: Turn[], isKnown = (_id: string): boolean => true): Turn[] {
  const nexts = new Map<Turn, Turn | undefined>()
  turns.reduceRight<Turn | undefined>((next, turn) => {
    if (!isKnown(turn.id)) {
      nexts.set(turn, next)
      return next
    }
    if (next && inPlace(turn, next) > 0) turn.place = beside(next, -APART)
    return turn
  }, undefined)
  for (const [at, turn] of turns.entries()) if (nexts.has(turn)) putBetween(turn, turns[at - 1], nexts.get(turn))
  return turns
}
const READ_HERE = ['always', 'without', 'only', 'answering', 'answeringAt', 'answeringIn', 'compaction', 'changed']
function placeOld(turns: Turn[], compaction: Compaction): void {
  const from = turns.findIndex((one) => one.id === compaction.upTo)
  const parts = from < 0 ? [] : turns.slice(from).flatMap((one) => one.parts)
  const told = parts.flatMap((one) => (one.kind === 'notice' && one.code === 'compacted' ? [one] : [])).at(-1)
  if (told) told.compaction = compaction
}
const changedIn = (value: unknown): Record<string, number> | undefined =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter((one): one is [string, number] => isNumber(one[1])))
    : undefined
export function threadIn(value: unknown, elsewhere = false): Thread | null {
  if (!isRecord(value)) return null
  const { id, space, provider, model, effort, mode, compaction } = value
  if (!isString(id) || !isString(space) || !isString(provider) || !isString(model)) return null
  const turns = list(value.turns)
    .map((one) => turnIn(one, elsewhere))
    .filter((one) => one !== null)
  placed(turns)
  if (isString(value.answering) && !elsewhere) cutOff(turns, value.answering)
  const old = compactionOf(compaction)
  if (old) placeOld(turns, old)
  const updated = number(value.updated)
  const kept = strings(value.without)
  return {
    ...([...READ_HERE, ...Object.keys(PLACE)].reduce(without, value) as unknown as Thread),
    id,
    space,
    title: text(value.title),
    ...placeIn(value, elsewhere),
    provider: movedSince(provider, updated),
    model,
    effort: isEffort(effort) ? effort : 'auto',
    mode: modeIn(mode) ?? FIRST_MODE,
    ...(kept.length ? { without: kept } : {}),
    ...(Array.isArray(value.only) ? { only: strings(value.only) } : {}),
    turns,
    ...present({ changed: changedIn(value.changed) }),
    usage: usageIn(value.usage),
    created: number(value.created),
    updated,
  }
}
export function headIn(value: unknown, answering: (id: string) => Answering): ThreadHead | null {
  if (!isRecord(value) || !isString(value.id)) return null
  const at = isNumber(value.answeringAt) ? answering(value.id) : 'nowhere'
  const elsewhere = at === 'there' || (at === 'unknown' && answeredLately(value))
  const place = placeIn(value, elsewhere)
  const updated = number(value.updated)
  return {
    id: value.id,
    title: text(value.title),
    ...place,
    ...present({ state: stateShown(value.id, place.state) }),
    provider: movedSince(text(value.provider), updated),
    model: text(value.model),
    updated,
    ...present({ archived: value.archived === true }),
    words: text(value.words),
  }
}
export const aliveIn = (thread: Thread): { answeringAt?: number } =>
  thread.answering ? { answeringAt: Date.now() } : {}
export function asWritten({ own, ...thread }: Thread): Thread {
  return { ...thread, ...own, ...aliveIn(thread), ...present({ state: stateKept(thread) }) }
}
