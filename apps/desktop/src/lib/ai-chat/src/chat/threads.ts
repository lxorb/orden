import {
  isNumber,
  isRecord,
  isString,
  isNative,
  invoke,
  parsed,
  stands,
  waited,
  windows,
} from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import {
  FIRST_MODE,
  jsonOf,
  topIn,
  type Effort,
  type Mode,
  type Thread,
  type ThreadHead,
} from '../../../ai-providers/src/api'
import { answerFreed, claimAnswer, isLost, isPursued, stillAnswering, unclaimAnswer, whoAnswers } from './claims'
import { forgetLeft, leaveTurns, withLeft } from './left'
import { eachAlone, owes } from '../../../parting/src/api'
import { aliveIn, answeredLately, asWritten, headIn, headOf, threadIn } from './thread-file'
import { noUsage } from './usage'
import { webMeta } from '../../../web-backend/src/api'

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
  paid(read.id, false)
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
  const copy = copied({ ...thread, ...thread.own })
  delete copy.own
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
const SAYS_WITHIN = 1_500
function answeringHere(id: string): Thread | null {
  const thread = oneHere(id)
  return thread?.answering && !thread.elsewhere ? thread : null
}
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
    if (answeringHere(id)) windows.say('thread-answering', { id })
  })
  windows.hear('thread-fields', ({ id, change, fields }) => {
    const thread = isString(id) ? answeringHere(id) : null
    if (!thread || !isRecord(fields)) return
    putFields(thread, fields)
    void keepThread(thread)
      .then(() => {
        if (!isLost(thread.id)) windows.say('thread-fields-kept', { id, change })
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
const CHOSEN = ['provider', 'model', 'effort', 'fast'] as const
export function putFields(thread: Thread, fields: Fields): void {
  const held = thread.own?.provider === undefined ? null : thread.own
  for (const [name, value] of Object.entries(fields)) {
    if (held && CHOSEN.some((one) => one === name)) Object.assign(held, { [name]: value ?? undefined })
    else if (!held || name !== 'usage') {
      if (thread.own) Reflect.deleteProperty(thread.own, name)
      if (value === null) Reflect.deleteProperty(thread, name)
      else Object.assign(thread, { [name]: value })
    }
  }
}
type Own = NonNullable<Thread['own']>
export function lend(thread: Thread, fields: Own): void {
  const names = Object.keys(fields) as (keyof Own)[]
  thread.own = { ...Object.fromEntries(names.map((name) => [name, thread[name]])), ...thread.own }
  Object.assign(thread, fields)
}
export const hold = (thread: Thread): void =>
  lend(thread, Object.fromEntries(CHOSEN.map((name) => [name, thread[name]])))
export function takeBack(thread: Thread): void {
  Object.assign(thread, thread.own)
  if (!thread.fast) delete thread.fast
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
    paid(id, false)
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
async function web(space: string) {
  const meta = await webMeta()
  const list = `ai-threads:${space}`
  const threadKey = (id: string) => `ai-thread:${space}:${id}`
  return {
    heads: async (): Promise<unknown[]> => headsIn(await meta.get(list)),
    read: (id: string) => meta.get(threadKey(id)),
    put: (id: string, body: string | null, head: readonly unknown[]) =>
      meta.change(
        list,
        (raw) => JSON.stringify([...headsIn(raw).filter((one) => !isRecord(one) || one.id !== id), ...head]),
        {
          [threadKey(id)]: body,
        },
      ),
  }
}
function headsIn(raw: string | undefined): unknown[] {
  const read = parsed(raw ?? null)
  return Array.isArray(read) ? (read as unknown[]) : []
}
export async function listThreads(space: string): Promise<ThreadHead[]> {
  const read = isNative ? await invoke<unknown>('ai_threads_list', { space }) : await (await web(space)).heads()
  const lines: unknown[] = Array.isArray(read) ? read : []
  const marked = lines.some((one) => isRecord(one) && isNumber(one.answeringAt))
  const answering = marked ? await whoAnswers() : () => 'nowhere' as const
  const heads = lines.map((one) => headIn(one, answering)).filter((one) => one !== null)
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
  return (await (await web(space)).read(id)) ?? null
}
async function fileOf(space: string, id: string): Promise<{ thread: Thread; value: unknown; text: string } | null> {
  let over: string | null = null
  for (;;) {
    const text = await threadText(space, id)
    const value = parsed(text)
    if (!text || !isRecord(value)) return null
    const marked = isString(value.answering) && text !== over
    const at = marked ? (await whoAnswers())(id) : 'nowhere'
    const elsewhere = at === 'there' || (at === 'unknown' && answeredLately(value) && (await saidAnswering(id)))
    if (!marked || elsewhere) {
      const thread = threadIn(elsewhere ? value : withLeft(id, value), elsewhere)
      return thread && { thread, value, text }
    }
    over = text
  }
}
export async function threadCopy(space: string, id: string): Promise<Thread | null> {
  const here = owedThread(id)
  if (here) return copied(here)
  const file = await fileOf(space, id)
  if (file) putFields(file.thread, asked.get(id)?.fields ?? {})
  return file?.thread ?? null
}
export async function readThread(space: string, id: string): Promise<Thread | null> {
  const kept = keeps.get(id) ?? 0
  const file = await fileOf(space, id)
  if (!file) return null
  const { thread, value, text } = file
  if (thread.goal?.state === 'pursuing' && !(await isPursued(id))) thread.goal.state = 'paused'
  keeps.set(id, keeps.get(id) ?? 0)
  if (thread.elsewhere) readHere.set(id, ownFields(thread))
  else readHere.delete(id)
  putFields(thread, asked.get(id)?.fields ?? {})
  const one = renewed(thread, kept !== keeps.get(id))
  carryAlways(value, text, one)
  return one
}
const keeps = new Map<string, number>()
export const isNew = (thread: Thread): boolean => !thread.turns.length && !keeps.has(thread.id)
const owed = new Map<string, { thread: Thread; then: ((written: boolean) => void)[] }>()
function owe(thread: Thread): void {
  keeps.set(thread.id, (keeps.get(thread.id) ?? 0) + 1)
  const one = owed.get(thread.id)
  if (one) one.thread = thread
  else owed.set(thread.id, { thread, then: [] })
}
function paid(id: string, written: boolean): void {
  const then = owed.get(id)?.then ?? []
  owed.delete(id)
  forgetLeft(id)
  for (const run of then) run(written)
}
owes('end', () => eachAlone(owed.values(), ({ thread }) => leaveTurns(thread)))
export function owedThread(id: string): Thread | null {
  return owed.get(id)?.thread ?? null
}
export function onceKept(id: string, run: (written: boolean) => void): boolean {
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
export async function writeThread(given: Thread): Promise<void> {
  const thread = asWritten(given)
  const body = jsonOf(thread)
  if (isNative) {
    await invoke<null>('ai_thread_write', { space: thread.space, id: thread.id, body })
    return
  }
  await (await web(thread.space)).put(thread.id, body, [{ ...headOf(thread), ...aliveIn(thread) }])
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
      paid(id, false)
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
  if (isNative) await invoke<null>('ai_thread_delete', { space, id })
  else await (await web(space)).put(id, null, [])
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
  owe(thread)
  const held = writing.get(thread.id)
  if (held) {
    held.next = true
    held.thread = thread
    return held.done
  }
  const entry = { next: false, thread, done: Promise.resolve() }
  entry.done = (async () => {
    let written: boolean
    try {
      do {
        entry.next = false
        const latest = entry.thread
        written = await stillAnswering(latest.id)
        if (!written) continue
        await writeThread(latest)
        windows.say('thread-written', { id: latest.id })
      } while (again(entry) && !removed.has(thread.id))
      writing.delete(thread.id)
      if (!again(entry)) paid(thread.id, written)
    } catch (error) {
      writing.delete(thread.id)
      keepLater()
      throw error
    }
  })()
  writing.set(thread.id, entry)
  return entry.done
}
