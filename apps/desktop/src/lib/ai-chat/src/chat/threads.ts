import {
  without,
  answerFor,
  freed,
  isNumber,
  isRecord,
  isString,
  locksHere,
  locksWork,
  isNative,
  invoke,
  stands,
  stillHeld,
  waited,
  windows,
} from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import {
  FIRST_MODE,
  modeIn,
  isSessionState,
  movedSince,
  topIn,
  type Compaction,
  type Effort,
  type Mode,
  type NoticeCode,
  type Part,
  type Thread,
  type ThreadHead,
  type ToolOutput,
  type Question,
  type ToolState,
  type Turn,
  type Usage,
} from '../../../ai-providers/src/api'
import { isEffort } from './effort'
import { textOf } from './transcript'
import { noUsage } from './usage'
import { webMeta } from '../../../web-backend/src/api'

const WORDS = 2_000
const ones = new Map<string, WeakRef<Thread>>()
export const oneHere = (id: string): Thread | null => ones.get(id)?.deref() ?? null
function theOne(thread: Thread): Thread {
  const one = oneHere(thread.id)
  if (one) return one
  ones.set(thread.id, new WeakRef(thread))
  return thread
}
export function isHere(thread: Thread): Thread {
  stands(theOne(thread) === thread, 'one object for each chat')
  return thread
}
function renewed(read: Thread, keptSince: boolean): Thread {
  const one = theOne(read)
  if (one === read || one.answering || one.own || keptSince) return one
  if (owed.has(read.id) && read.turns.every((turn) => one.turns.some(({ id }) => id === turn.id))) {
    if (read.elsewhere) one.elsewhere = true
    else delete one.elsewhere
    return one
  }
  paid(read.id)
  for (const name of Object.keys(one)) if (!(name in read)) Reflect.deleteProperty(one, name)
  return Object.assign(one, read)
}
export function newThread(
  space: string,
  provider: string,
  model: string,
  effort: Effort = 'auto',
  mode: Mode = FIRST_MODE,
): Thread {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    space,
    title: '',
    provider,
    model,
    effort,
    mode,
    turns: [],
    usage: noUsage(null),
    created: now,
    updated: now,
  }
}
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
export function headOf(thread: Thread, words = wordsOf(thread)): ThreadHead {
  const { id, title, provider, model, updated, archived } = thread
  return { id, title, provider, model, updated, words, ...placeIn(thread), ...(archived ? { archived } : {}) }
}
export function chatsOf<T extends ThreadHead>(heads: readonly T[]): T[] {
  const ids = new Set(heads.map((one) => one.id))
  return heads.filter((one) => !one.parent || !ids.has(one.parent))
}
function copied<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
export function forgetCutCompaction(thread: Thread): void {
  if (!thread.turns.some((one) => one.id === thread.compaction?.upTo)) delete thread.compaction
}
export function branchThread(thread: Thread, upTo: string, title?: string): Thread {
  const copy = copied(thread)
  takeBack(copy)
  const at = copy.turns.findIndex((one) => one.id === upTo)
  if (at >= 0) copy.turns = copy.turns.slice(0, at + 1)
  forgetCutCompaction(copy)
  delete copy.goal
  delete (copy as Thread & { helpers?: string[] }).helpers
  delete copy.parent
  delete copy.answering
  delete copy.elsewhere
  const now = Date.now()
  return {
    ...copy,
    id: crypto.randomUUID(),
    title: title ?? thread.title,
    created: now,
    updated: now,
  }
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
function thisWindow(): string {
  try {
    const held = sessionStorage.getItem(WINDOW_KEY)
    if (held) return held
    const made = crypto.randomUUID()
    sessionStorage.setItem(WINDOW_KEY, made)
    return made
  } catch {
    return THIS_PAGE
  }
}
const WINDOW_KEY = 'orden:ai-window'
const THIS_PAGE = crypto.randomUUID()
function answeredElsewhere(value: Record<string, unknown>): boolean {
  const { answeringAt, answeringIn } = value
  return (
    isString(answeringIn) &&
    answeringIn !== thisWindow() &&
    isNumber(answeringAt) &&
    Date.now() - answeringAt < GONE_AFTER
  )
}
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
const ENDED: ReadonlySet<NoticeCode> = new Set<NoticeCode>(['stopped', 'error', 'steps', 'max_tokens', 'refusal'])
const SAYS_WITHIN = 1_500
const answeringHere = new Map<string, Thread>()
function saidAnswering(id: string): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = windows.hear('thread-answering', (said) => {
      if (said.id !== id) return
      clearTimeout(timer)
      stop()
      resolve(true)
    })
    const timer = setTimeout(() => {
      stop()
      resolve(false)
    }, SAYS_WITHIN)
    windows.say('thread-answering?', { id })
  })
}
let answersOthers = false
function answerOthers(): void {
  if (answersOthers) return
  answersOthers = true
  heardOf('thread-answering?')((id) => {
    if (answeringHere.has(id)) windows.say('thread-answering', { id })
  })
  windows.hear('thread-fields', ({ id, change, fields }) => {
    const thread = isString(id) ? answeringHere.get(id) : undefined
    if (!thread || !isRecord(fields)) return
    putFields(thread, fields)
    void keepThread(thread)
      .then(() => {
        if (!claims.get(thread.id)?.lost) windows.say('thread-fields-kept', { id, change })
      })
      .catch(() => undefined)
  })
  windows.hear('thread-fields-kept', ({ id, change }) => {
    if (isString(id) && asked.get(id)?.change === change) fieldsKept(id)
  })
}
type Fields = Record<string, unknown>
interface Asked {
  change: string
  fields: Fields
  kept: () => void
  done: Promise<void>
}
const asked = new Map<string, Asked>()
export function putFields(thread: Thread, fields: Fields): void {
  for (const [name, value] of Object.entries(fields)) {
    if (thread.own) Reflect.deleteProperty(thread.own, name)
    if (value === null) Reflect.deleteProperty(thread, name)
    else Object.assign(thread, { [name]: value })
  }
}
type Own = NonNullable<Thread['own']>
export function lend(thread: Thread, fields: Own): void {
  const names = Object.keys(fields) as (keyof Own)[]
  thread.own = Object.fromEntries(names.map((name) => [name, thread[name]]))
  Object.assign(thread, fields)
}
export function takeBack(thread: Thread): void {
  Object.assign(thread, thread.own)
  delete thread.own
}
function askFields({ id, space }: Thread, fields: Fields): void {
  let one = asked.get(id)
  if (!one) {
    let kept = (): void => undefined
    const done = new Promise<void>((resolve) => (kept = resolve))
    one = { change: '', fields: {}, kept, done }
    asked.set(id, one)
    unawaited(untilKept(space, id, one))
  }
  one.change = crypto.randomUUID()
  one.fields = { ...one.fields, ...fields }
  windows.say('thread-fields', { id, change: one.change, fields: one.fields })
}
async function untilKept(space: string, id: string, one: Asked): Promise<void> {
  const waiting = () => asked.get(id) === one
  while (waiting()) {
    await Promise.race([one.done, answerFreed(id)])
    const mine = waiting() && (await claimAnswer(id))
    try {
      const read = mine ? await readThread(space, id).catch(() => undefined) : undefined
      if (!waiting()) return
      if (!mine || read?.elsewhere) windows.say('thread-fields', { id, change: one.change, fields: one.fields })
      else if (read !== undefined) {
        if (read) await keepThread(read).catch(() => undefined)
        fieldsKept(id)
        return
      }
    } finally {
      if (mine) unclaimAnswer(id)
    }
    await waited(KEEP_AGAIN)
  }
}
function fieldsKept(id: string): void {
  asked.get(id)?.kept()
  asked.delete(id)
}
interface Claim {
  release: () => void
  lost: boolean
  heard: () => void
  still: () => Promise<boolean>
}
const claims = new Map<string, Claim>()
const answerKey = (id: string) => `orden-ai-answer:${id}`
const LOCK_PATIENCE = 2_000
function inTime<T>(asked: () => Promise<T>, otherwise: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), LOCK_PATIENCE)
    const settle = (value: T) => {
      clearTimeout(timer)
      resolve(value)
    }
    try {
      asked().then(settle, () => settle(otherwise))
    } catch {
      settle(otherwise)
    }
  })
}
export async function claimAnswer(id: string, lost: () => void = () => undefined): Promise<boolean> {
  if (claims.has(id)) return false
  const locks = locksHere()
  if (!locks || !(await locksWork(locks))) return !claims.has(id)
  try {
    return await new Promise<boolean>((resolve, reject) => {
      let mine: Claim | null = null
      locks
        .request(answerKey(id), { ifAvailable: true }, (lock) => {
          if (!lock || claims.has(id)) {
            resolve(false)
            return undefined
          }
          resolve(true)
          const alive = answerFor(answerKey(id))
          return new Promise<void>((release) => {
            const done = () => {
              alive()
              release()
            }
            mine = { release: done, lost: false, heard: lost, still: stillHeld(answerKey(id)) }
            claims.set(id, mine)
          })
        })
        .catch((error: unknown) => {
          if (!mine) throw error
          answerLost(mine)
        })
        .catch(reject)
    })
  } catch {
    return !claims.has(id)
  }
}
function answerLost(claim: Claim): void {
  if (claim.lost) return
  claim.lost = true
  claim.release()
  claim.heard()
}
async function stillAnswering(thread: Thread): Promise<boolean> {
  const claim = claims.get(thread.id)
  if (!claim) return true
  if (!claim.lost && (await claim.still())) return true
  answerLost(claim)
  return false
}
function answerHeld(id: string): Promise<boolean | null> {
  const locks = locksHere()
  if (!locks) return Promise.resolve(null)
  return inTime(async () => {
    const { held = [] } = await locks.query()
    return held.some((one) => one.name === answerKey(id))
  }, null)
}
export const answerFreed = (id: string): Promise<void> => freed(answerKey(id))
export function unclaimAnswer(id: string): void {
  claims.get(id)?.release()
  claims.delete(id)
}
const heardOf = (kind: string) => (listener: (id: string) => void) =>
  windows.hear(kind, ({ id }) => {
    if (isString(id)) listener(id)
  })
export const otherWindowWrote = heardOf('thread-written')
export function sayStopped(id: string): void {
  windows.say('thread-stopped', { id })
}
export const otherWindowStopped = heardOf('thread-stopped')
export function otherWindowDeleted(listener: (id: string) => void): () => void {
  return windows.hear('thread-deleted', (said) => {
    const { id, space } = said
    if (!isString(id) || !isString(space)) return
    removed.add(id)
    paid(id)
    const held = writing.get(id)
    if (held) void held.done.catch(() => undefined).then(() => deleted(space, id).catch(() => undefined))
    listener(id)
  })
}
function ownFields(thread: Thread): Record<string, unknown> {
  const fields = {
    ...thread,
    ...thread.own,
    turns: undefined,
    own: undefined,
    elsewhere: undefined,
    answering: undefined,
  }
  return JSON.parse(JSON.stringify(fields)) as Record<string, unknown>
}
export function leaveTo(thread: Thread): void {
  thread.elsewhere = true
  readHere.set(thread.id, ownFields(thread))
}
const readHere = new Map<string, Record<string, unknown>>()
function changedHere(thread: Thread): Fields {
  const fields = ownFields(thread)
  const read = readHere.get(thread.id) ?? fields
  readHere.set(thread.id, fields)
  const gone = Object.keys(read).filter((name) => !(name in fields))
  return Object.fromEntries([
    ...Object.entries(fields).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(read[name])),
    ...gone.map((name) => [name, null] as const),
  ])
}
export function threadIn(value: unknown, gone = false): Thread | null {
  if (!isRecord(value)) return null
  const { id, space, title, provider, model, effort, mode } = value
  if (!isString(id) || !isString(space) || !isString(provider) || !isString(model)) return null
  const turns = Array.isArray(value.turns) ? value.turns.map(turnIn).filter((one): one is Turn => one !== null) : []
  const elsewhere = !gone && isString(value.answering) && answeredElsewhere(value)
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
function headIn(value: unknown): ThreadHead | null {
  if (!isRecord(value) || !isString(value.id)) return null
  const updated = isNumber(value.updated) ? value.updated : 0
  return {
    id: value.id,
    title: isString(value.title) ? value.title : '',
    ...placeIn(value),
    provider: isString(value.provider) ? movedSince(value.provider, updated) : '',
    model: isString(value.model) ? value.model : '',
    updated,
    ...(value.archived === true ? { archived: true } : {}),
    ...(answeredElsewhere(value) ? { elsewhere: true } : {}),
    words: isString(value.words) ? value.words : '',
  }
}
const listing = new Map<string, Promise<void>>()
function inTurn(space: string, run: () => Promise<void>): Promise<void> {
  const done = (listing.get(space) ?? Promise.resolve()).then(run)
  const settled = done.catch(() => undefined)
  listing.set(space, settled)
  void settled.then(() => {
    if (listing.get(space) === settled) listing.delete(space)
  })
  return done
}
async function web() {
  const meta = await webMeta()
  const listKey = (space: string) => `ai-threads:${space}`
  const threadKey = (space: string, id: string) => `ai-thread:${space}:${id}`
  const heads = async (space: string): Promise<unknown[]> => headsIn(await meta.get(listKey(space)))
  const relist = (space: string, change: (heads: unknown[]) => unknown[]) =>
    meta.change(listKey(space), (raw) => JSON.stringify(change(headsIn(raw))))
  return { meta, threadKey, heads, relist }
}
function headsIn(raw: string | undefined): unknown[] {
  try {
    const read: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(read) ? (read as unknown[]) : []
  } catch {
    return []
  }
}
export async function listThreads(space: string): Promise<ThreadHead[]> {
  const read = isNative ? await invoke<unknown>('ai_threads_list', { space }) : await (await web()).heads(space)
  const heads = Array.isArray(read) ? read.map(headIn).filter((one) => one !== null) : []
  return heads.sort((a, b) => b.updated - a.updated)
}
export type Listed = ThreadHead & { space: string }
export async function listEveryThread(spaces: readonly string[]): Promise<Listed[]> {
  const each = await Promise.all(
    [...new Set(spaces)].map(async (space) =>
      (await listThreads(space).catch(() => [])).map((head) => ({ ...head, space })),
    ),
  )
  return each.flat().sort((a, b) => b.updated - a.updated)
}
export async function findParents(space: string): Promise<number> {
  const threads = new Map<string, Thread & { helpers?: unknown }>()
  for (const head of await listThreads(space)) {
    const thread = await threadCopy(space, head.id).catch(() => null)
    if (thread) threads.set(thread.id, thread)
  }
  const holders = new Map<string, string[]>()
  for (const thread of threads.values()) {
    const under = Array.isArray(thread.helpers) ? thread.helpers.filter(isString) : []
    for (const child of under) {
      const gathered = holders.get(child)
      if (gathered) gathered.push(thread.id)
      else holders.set(child, [thread.id])
    }
  }
  const depth = (id: string) => holders.get(id)?.length ?? 0
  let wrote = 0
  for (const [id, above] of holders) {
    const child = threads.get(id)
    if (!child || child.parent || above.includes(id)) continue
    const parent = above.reduce((best, one) => (depth(one) > depth(best) ? one : best))
    const title = threads.get(parent)?.title
    if (title !== undefined && child.title === title && !child.title.startsWith('↳')) continue
    const now = await latestThread(space, id)
    if (!now) continue
    now.parent = parent
    await keepThread(now)
    wrote++
  }
  return wrote
}
export function unreadOf(heads: readonly ThreadHead[]): Set<string> {
  const topOf = topIn(heads)
  const unread = new Set<string>()
  for (const head of heads) {
    if (!head.answered) continue
    const top = topOf(head)
    if (!top.archived && head.answered > (top.seen ?? 0)) unread.add(top.id)
  }
  return unread
}
const OWN_PREFIX = /^(?:mcp__orden__|orden[.:_]{1,2})/
function carryAlways(value: unknown, text: string, thread: Thread): void {
  const kept = isRecord(value) && Array.isArray(value.always) ? value.always.filter(isString) : []
  if (!kept.length || !isNative || thread.elsewhere) return
  const kinds = kept.map((one) => one.replace(OWN_PREFIX, ''))
  void invoke('agents_keep_always', { thread: thread.id, kinds })
    .then(async () => {
      const now = await threadText(thread.space, thread.id)
      const since = now !== text || owedThread(thread.id)
      if (!since) await keepThread(thread)
    })
    .catch(() => undefined)
}
export async function threadText(space: string, id: string): Promise<string | null> {
  if (isNative) return await invoke<string | null>('ai_thread_read', { space, id })
  const store = await web()
  return (await store.meta.get(store.threadKey(space, id))) ?? null
}
async function fileOf(space: string, id: string): Promise<{ thread: Thread; value: unknown; text: string } | null> {
  const text = await threadText(space, id)
  if (!text) return null
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  let thread = threadIn(value)
  if (thread?.elsewhere && (claims.has(id) || !((await answerHeld(id)) ?? (await saidAnswering(id)))))
    thread = threadIn(value, true)
  return thread && { thread, value, text }
}
export async function threadCopy(space: string, id: string): Promise<Thread | null> {
  const here = owedThread(id)
  if (here) return copied(here)
  const file = await fileOf(space, id)
  if (file) putFields(file.thread, asked.get(id)?.fields ?? {})
  return file?.thread ?? null
}
export async function readThread(space: string, id: string): Promise<Thread | null> {
  const kept = keeps.get(id)
  const file = await fileOf(space, id)
  if (!file) return null
  const { thread, value, text } = file
  if (thread.elsewhere) readHere.set(id, ownFields(thread))
  else readHere.delete(id)
  putFields(thread, asked.get(id)?.fields ?? {})
  const one = renewed(thread, kept !== keeps.get(id))
  carryAlways(value, text, one)
  return one
}
const keeps = new Map<string, number>()
const owed = new Map<string, { thread: Thread; then: (() => void)[] }>()
function owe(thread: Thread): void {
  keeps.set(thread.id, (keeps.get(thread.id) ?? 0) + 1)
  const one = owed.get(thread.id)
  if (one) one.thread = thread
  else owed.set(thread.id, { thread, then: [] })
}
export function paid(id: string): void {
  const then = owed.get(id)?.then ?? []
  owed.delete(id)
  for (const run of then) run()
}
export function owedThread(id: string): Thread | null {
  return owed.get(id)?.thread ?? null
}
export function onceKept(id: string, run: () => void): boolean {
  return !!owed.get(id)?.then.push(run)
}
export async function latestThread(space: string, id: string): Promise<Thread | null> {
  return owedThread(id) ?? (await readThread(space, id))
}
export async function storedThread(space: string, id: string): Promise<Thread | null> {
  await writing.get(id)?.done.catch(() => undefined)
  return readThread(space, id)
}
const KEEP_AGAIN = 30_000
let keepingAgain: ReturnType<typeof setTimeout> | null = null
function keepLater(): void {
  keepingAgain ??= setTimeout(() => {
    keepingAgain = null
    for (const done of keepOwed()) void done.catch(() => undefined)
    if (owed.size) keepLater()
  }, KEEP_AGAIN)
}
export function keepOwed(): Promise<void>[] {
  return [
    ...[...owed.values()].map(({ thread }) => writing.get(thread.id)?.done ?? keepThread(thread)),
    ...[...asked.values()].map((one) => one.done),
  ]
}
function aliveIn(thread: Thread): { answeringAt?: number; answeringIn?: string } {
  return thread.answering ? { answeringAt: Date.now(), answeringIn: thisWindow() } : {}
}
function asWritten({ own, ...thread }: Thread): Thread {
  return { ...thread, ...own, ...aliveIn(thread) }
}
export async function writeThread(given: Thread): Promise<void> {
  const thread = asWritten(given)
  const body = JSON.stringify(thread)
  if (isNative) {
    await invoke<null>('ai_thread_write', { space: thread.space, id: thread.id, body })
    return
  }
  const head = { ...headOf(thread), ...aliveIn(thread) }
  const store = await web()
  await inTurn(thread.space, async () => {
    await store.meta.put(store.threadKey(thread.space, thread.id), body)
    await store.relist(thread.space, (heads) => [...heads.filter((one) => headIn(one)?.id !== thread.id), head])
  })
}
const removed = new Set<string>()
export function isDeleted(id: string): boolean {
  return removed.has(id)
}
const deleting = new Map<string, Promise<void>>()
export async function staysDeleted(id: string): Promise<boolean> {
  await deleting.get(id)?.catch(() => undefined)
  return removed.has(id)
}
export function deleteThread(space: string, id: string): Promise<void> {
  removed.add(id)
  const done = (async () => {
    try {
      await writing.get(id)?.done.catch(() => undefined)
      await deleted(space, id)
      paid(id)
      windows.say('thread-deleted', { id, space })
    } catch (error) {
      removed.delete(id)
      const left = owedThread(id)
      if (left) unawaited(keepThread(left).catch(() => undefined))
      throw error
    } finally {
      deleting.delete(id)
    }
  })()
  deleting.set(id, done)
  return done
}
async function deleted(space: string, id: string): Promise<void> {
  if (isNative) {
    await invoke<null>('ai_thread_delete', { space, id })
    return
  }
  const store = await web()
  await inTurn(space, async () => {
    await store.meta.remove(store.threadKey(space, id))
    await store.relist(space, (heads) => heads.filter((one) => headIn(one)?.id !== id))
  })
}
const writing = new Map<string, { next: boolean; thread: Thread; done: Promise<void> }>()
function again(entry: { next: boolean }): boolean {
  return entry.next
}
export function keepThread(thread: Thread): Promise<void> {
  if (removed.has(thread.id)) {
    if (deleting.has(thread.id)) owe(thread)
    return Promise.resolve()
  }
  isHere(thread)
  answerOthers()
  if (thread.elsewhere) {
    const fields = changedHere(thread)
    if (Object.keys(fields).length) askFields(thread, fields)
    return Promise.resolve()
  }
  if (thread.answering) answeringHere.set(thread.id, thread)
  else answeringHere.delete(thread.id)
  owe(thread)
  const held = writing.get(thread.id)
  if (held) {
    held.next = true
    held.thread = thread
    return held.done
  }
  const entry = { next: false, thread, done: Promise.resolve() }
  entry.done = (async () => {
    try {
      do {
        entry.next = false
        const latest = entry.thread
        if (!(await stillAnswering(latest))) continue
        await writeThread(latest)
        windows.say('thread-written', { id: latest.id })
      } while (again(entry) && !removed.has(thread.id))
      writing.delete(thread.id)
      if (!again(entry)) paid(thread.id)
    } catch (error) {
      writing.delete(thread.id)
      keepLater()
      throw error
    }
  })()
  writing.set(thread.id, entry)
  return entry.done
}
