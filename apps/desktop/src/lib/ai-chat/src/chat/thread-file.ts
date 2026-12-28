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
  type NoticeCode,
  type Part,
  type Question,
  type SessionState,
  type Thread,
  type ThreadHead,
  type ToolOutput,
  type ToolState,
  type Turn,
  type Usage,
} from '../../../ai-providers/src/api'
import type { Answering } from './claims'
import { isEffort } from './effort'
import { tasks } from '../commands/tasks.svelte'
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
  if (at === 'asking') return 'needs-input'
  return at === 'answering' || at === 'stopping' ? 'running' : state
}
function stateNow(thread: Thread): SessionState | undefined {
  const { turn } = turns.of(thread.id)
  const kept = stateKept(thread)
  if (kept && isAtWork(kept)) return kept
  if (isLive(turn) || turn.at === 'elsewhere') return 'running'
  return turn.at === 'waiting' || (kept !== 'error' && tasks.of(thread.id).length) ? 'waiting' : kept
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
const STATES: readonly ToolState[] = ['ok', 'error', 'asking']
const ASKED = {
  multiple: (value: unknown) => value === true,
  custom: (value: unknown) => value === false,
  placeholder: isString,
}
const questionIn = (value: Value): Question => ({
  question: text(value.question),
  header: text(value.header),
  options: list(value.options).flatMap((one) =>
    isRecord(one) && isString(one.label) ? [{ label: one.label, description: text(one.description) }] : [],
  ),
  ...fitting<Pick<Question, keyof typeof ASKED>>(ASKED, value),
})
const isQuestion = (value: unknown): value is Value =>
  isRecord(value) && isString(value.question) && Array.isArray(value.options)
const SAID = { approval: isString, asks: isString, category: isString, site: isString, agent: isString }
const outputIn = (value: Value): ToolOutput => ({
  text: text(value.text),
  images: list(value.images).flatMap((one) =>
    isRecord(one) && isString(one.mime) && isString(one.data) ? [{ mime: one.mime, data: one.data }] : [],
  ),
  error: value.error === true,
  ...fitting<Pick<ToolOutput, keyof typeof SAID>>(SAID, value),
  ...(Array.isArray(value.questions) ? { questions: value.questions.filter(isQuestion).map(questionIn) } : {}),
})
const compactionOf = (value: unknown): Compaction | undefined =>
  isRecord(value) && isString(value.upTo) ? (value as unknown as Compaction) : undefined
function partIn(value: unknown): Part | null {
  if (!isRecord(value)) return null
  const { kind, result, change, id, verb } = value
  if (kind === 'text') return isString(value.text) ? { kind, text: value.text } : null
  if (kind === 'thinking') return isString(value.text) ? { kind, text: value.text, ms: number(value.ms) } : null
  if (kind === 'notice') {
    const code = NOTICES.find((one) => one === value.code)
    const threads = strings(value.threads)
    const compaction = compactionOf(value.compaction)
    return code
      ? { kind, code, text: text(value.text), ...(threads.length ? { threads } : {}), ...present({ compaction }) }
      : null
  }
  if (kind !== 'tool' || !isString(id) || !isString(verb)) return null
  return {
    kind,
    id,
    verb,
    args: value.args ?? {},
    state: STATES.find((one) => one === value.state) ?? 'error',
    ...fitting<{ at: number }>({ at: isNumber }, value),
    ...(isRecord(result) ? { result: outputIn(result) } : {}),
    ...(isRecord(change) && isString(change.path)
      ? { change: { path: change.path, added: number(change.added), removed: number(change.removed) } }
      : {}),
  }
}
function turnIn(value: unknown): Turn | null {
  if (!isRecord(value) || !isString(value.id) || (value.role !== 'you' && value.role !== 'model')) return null
  const parts = list(value.parts)
    .map(partIn)
    .filter((one) => one !== null)
  const turn = { ...(value as unknown as Turn), parts, at: number(value.at) }
  if (!isString(turn.context)) delete turn.context
  return turn
}
const GONE_AFTER = 3 * 60_000
export const answeredLately = ({ answeringAt }: Value): boolean =>
  isNumber(answeringAt) && Date.now() - answeringAt < GONE_AFTER
const ENDED: ReadonlySet<NoticeCode> = new Set<NoticeCode>(['stopped', 'error', 'steps', 'max_tokens', 'refusal'])
function cutOff(turns: Turn[], answering: string): void {
  for (const one of turns)
    one.parts = one.parts.map((part) => {
      if (part.kind !== 'tool' || part.state !== 'asking') return part
      const { kind, id, verb, args } = part
      return { kind, id, verb, args, state: 'error' }
    })
  const turn = turns.find((one) => one.id === answering)
  if (!turn || turn.parts.some((one) => one.kind === 'notice' && ENDED.has(one.code))) return
  turn.parts.push({ kind: 'notice', code: 'stopped', text: '' })
}
const READ_HERE = ['always', 'without', 'only', 'answering', 'answeringAt', 'answeringIn', 'compaction']
function placeOld(turns: Turn[], compaction: Compaction): void {
  const from = turns.findIndex((one) => one.id === compaction.upTo)
  const parts = from < 0 ? [] : turns.slice(from).flatMap((one) => one.parts)
  const told = parts.flatMap((one) => (one.kind === 'notice' && one.code === 'compacted' ? [one] : [])).at(-1)
  if (told) told.compaction = compaction
}
export function threadIn(value: unknown, elsewhere = false): Thread | null {
  if (!isRecord(value)) return null
  const { id, space, provider, model, effort, mode, compaction } = value
  if (!isString(id) || !isString(space) || !isString(provider) || !isString(model)) return null
  const turns = list(value.turns)
    .map(turnIn)
    .filter((one) => one !== null)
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
    usage: usageIn(value.usage),
    created: number(value.created),
    updated,
  }
}
export function headIn(value: unknown, answering: (id: string) => Answering): ThreadHead | null {
  if (!isRecord(value) || !isString(value.id)) return null
  const at = isNumber(value.answeringAt) ? answering(value.id) : 'nowhere'
  const elsewhere = at === 'there' || (at === 'unknown' && answeredLately(value))
  const updated = number(value.updated)
  return {
    id: value.id,
    title: text(value.title),
    ...placeIn(value, elsewhere),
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
