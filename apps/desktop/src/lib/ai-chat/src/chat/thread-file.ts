import { isNumber, isRecord, isString, without } from '../../../platform/src/api'
import {
  FIRST_MODE,
  isSessionState,
  modeIn,
  movedSince,
  type Compaction,
  type NoticeCode,
  type Part,
  type Question,
  type Thread,
  type ThreadHead,
  type ToolOutput,
  type ToolState,
  type Turn,
  type Usage,
} from '../../../ai-providers/src/api'
import type { Answering } from './claims'
import { isEffort } from './effort'
import { textOf } from './transcript'
import { noUsage } from './usage'

const WORDS = 2_000
export function wordsOf(thread: Thread): string {
  return thread.turns
    .flatMap((turn) => [turn.draft?.text ?? '', textOf(turn.parts, ' ')])
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, WORDS)
}
const PLACE = {
  parent: (value: unknown) => isString(value) && value !== '',
  answered: isNumber,
  seen: isNumber,
  state: isSessionState,
  pinned: isNumber,
}
type Place = Pick<ThreadHead, keyof typeof PLACE>
function placeIn(value: { readonly [Name in keyof Place]?: unknown }): Place {
  const names = Object.keys(PLACE) as (keyof Place)[]
  return Object.fromEntries(names.filter((name) => PLACE[name](value[name])).map((name) => [name, value[name]]))
}
export type Chosen = Pick<Thread, 'provider' | 'model' | 'effort' | 'fast'>
export const chosenIn = (thread: Thread): Chosen => ({ ...thread, ...thread.own })
export function headOf(thread: Thread, words = wordsOf(thread)): ThreadHead {
  const { id, title, updated, archived } = thread
  const { provider, model } = chosenIn(thread)
  return { id, title, provider, model, updated, words, ...placeIn(thread), ...(archived ? { archived } : {}) }
}
function usageIn(value: unknown): Usage {
  if (!isRecord(value)) return noUsage(null)
  const number = (one: unknown) => (isNumber(one) ? one : 0)
  return {
    input: number(value.input),
    cached: number(value.cached),
    output: number(value.output),
    reasoning: number(value.reasoning),
    window: isNumber(value.window) ? value.window : null,
    ...(isNumber(value.cost) ? { cost: value.cost } : {}),
  }
}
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
const STATES: readonly ToolState[] = ['running', 'ok', 'error', 'asking']
function questionIn(value: unknown): Question[] {
  if (!isRecord(value) || !isString(value.question) || !Array.isArray(value.options)) return []
  return [
    {
      question: value.question,
      header: isString(value.header) ? value.header : '',
      options: value.options.flatMap((one) =>
        isRecord(one) && isString(one.label)
          ? [{ label: one.label, description: isString(one.description) ? one.description : '' }]
          : [],
      ),
      ...(value.multiple === true ? { multiple: true } : {}),
      ...(value.custom === false ? { custom: false } : {}),
      ...(isString(value.placeholder) ? { placeholder: value.placeholder } : {}),
    },
  ]
}
function outputIn(value: unknown): ToolOutput | undefined {
  if (!isRecord(value)) return undefined
  const images = Array.isArray(value.images)
    ? value.images.flatMap((one) =>
        isRecord(one) && isString(one.mime) && isString(one.data) ? [{ mime: one.mime, data: one.data }] : [],
      )
    : []
  return {
    text: isString(value.text) ? value.text : '',
    images,
    error: value.error === true,
    ...(isString(value.approval) ? { approval: value.approval } : {}),
    ...(isString(value.asks) ? { asks: value.asks } : {}),
    ...(Array.isArray(value.questions) ? { questions: value.questions.flatMap(questionIn) } : {}),
    ...(isString(value.category) ? { category: value.category } : {}),
    ...(isString(value.site) ? { site: value.site } : {}),
    ...(isString(value.agent) ? { agent: value.agent } : {}),
  }
}
function partIn(value: unknown): Part | null {
  if (!isRecord(value)) return null
  const { kind, text } = value
  if (kind === 'text') return isString(text) ? { kind, text } : null
  if (kind === 'thinking') return isString(text) ? { kind, text, ms: isNumber(value.ms) ? value.ms : 0 } : null
  if (kind === 'notice') {
    const code = NOTICES.find((one) => one === value.code)
    const threads = Array.isArray(value.threads) ? value.threads.filter(isString) : []
    return code ? { kind, code, text: isString(text) ? text : '', ...(threads.length ? { threads } : {}) } : null
  }
  if (kind !== 'tool' || !isString(value.id) || !isString(value.verb)) return null
  const state = STATES.find((one) => one === value.state && one !== 'running') ?? 'error'
  const result = outputIn(value.result)
  const change = isRecord(value.change) && isString(value.change.path) ? value.change : null
  return {
    kind,
    id: value.id,
    verb: value.verb,
    args: value.args ?? {},
    state,
    ...(typeof value.at === 'number' ? { at: value.at } : {}),
    ...(result ? { result } : {}),
    ...(change
      ? {
          change: {
            path: isString(change.path) ? change.path : '',
            added: isNumber(change.added) ? change.added : 0,
            removed: isNumber(change.removed) ? change.removed : 0,
          },
        }
      : {}),
  }
}
function turnIn(value: unknown): Turn | null {
  if (!isRecord(value) || !isString(value.id) || (value.role !== 'you' && value.role !== 'model')) {
    return null
  }
  const parts = Array.isArray(value.parts) ? value.parts.map(partIn).filter((one) => one !== null) : []
  const turn = { ...(value as unknown as Turn), parts, at: isNumber(value.at) ? value.at : 0 }
  if (!isString(turn.context)) delete turn.context
  return turn
}
const GONE_AFTER = 3 * 60_000
export const answeredLately = ({ answeringAt }: Record<string, unknown>): boolean =>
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
export function threadIn(value: unknown, elsewhere = false): Thread | null {
  if (!isRecord(value)) return null
  const { id, space, title, provider, model, effort, mode } = value
  if (!isString(id) || !isString(space) || !isString(provider) || !isString(model)) return null
  const turns = Array.isArray(value.turns) ? value.turns.map(turnIn).filter((one): one is Turn => one !== null) : []
  if (isString(value.answering) && !elsewhere) cutOff(turns, value.answering)
  const compaction =
    isRecord(value.compaction) && isString(value.compaction.upTo)
      ? (value.compaction as unknown as Compaction)
      : undefined
  const updated = isNumber(value.updated) ? value.updated : 0
  const kept = Array.isArray(value.without) ? value.without.filter(isString) : []
  const only = Array.isArray(value.only) ? value.only.filter(isString) : null
  const rest = [
    'always',
    'without',
    'only',
    'answering',
    'answeringAt',
    'answeringIn',
    'elsewhere',
    ...Object.keys(PLACE),
  ].reduce(without, value)
  return {
    ...(rest as unknown as Thread),
    id,
    space,
    title: isString(title) ? title : '',
    ...placeIn(value),
    provider: movedSince(provider, updated),
    model,
    effort: isEffort(effort) ? effort : 'auto',
    mode: modeIn(mode) ?? FIRST_MODE,
    ...(kept.length ? { without: kept } : {}),
    ...(only ? { only } : {}),
    turns,
    usage: usageIn(value.usage),
    created: isNumber(value.created) ? value.created : 0,
    updated,
    ...(compaction ? { compaction } : {}),
    ...(elsewhere ? { elsewhere } : {}),
  }
}
export function headIn(value: unknown, answering: (id: string) => Answering): ThreadHead | null {
  if (!isRecord(value) || !isString(value.id)) return null
  const at = isNumber(value.answeringAt) ? answering(value.id) : 'nowhere'
  const elsewhere = at === 'there' || (at === 'unknown' && answeredLately(value))
  const updated = isNumber(value.updated) ? value.updated : 0
  return {
    id: value.id,
    title: isString(value.title) ? value.title : '',
    ...placeIn(value),
    provider: isString(value.provider) ? movedSince(value.provider, updated) : '',
    model: isString(value.model) ? value.model : '',
    updated,
    ...(value.archived === true ? { archived: true } : {}),
    ...(elsewhere ? { elsewhere } : {}),
    words: isString(value.words) ? value.words : '',
  }
}
export const aliveIn = (thread: Thread): { answeringAt?: number } =>
  thread.answering ? { answeringAt: Date.now() } : {}
export function asWritten({ own, ...thread }: Thread): Thread {
  return { ...thread, ...own, ...aliveIn(thread) }
}
