import {
  isRecord,
  isString,
  isNative,
  inTurn,
  invoke,
  log,
  parsed,
  retrying,
  stands,
  windows,
} from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import {
  FIRST_MODE,
  jsonOf,
  topIn,
  type Effort,
  type Goal,
  type Mode,
  type Thread,
  type ThreadHead,
  type Turn,
} from '../../../ai-providers/src/api'
import { answerFreed, type Claim, claimAnswer, isPursued, whoAnswers } from './claims'
import { laterGoal } from './goals'
import { forgetLeft, leaveDeleted, leaveThread, leftBefore, otherWindowLeft, withLeft } from './left'
import { eachAlone, owes } from '../../../parting/src/api'
import { aliveIn, answeredLately, asWritten, headIn, headOf, threadIn } from './thread-file'
import { turns } from './turns.svelte'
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
interface Base {
  text: string | null
  elsewhere: boolean
  goal: string | undefined
  fields: Fields
}
const bases = new WeakMap<Thread, Base>()
export const renewals = { heard: (_thread: Thread): void => undefined, gone: (_id: string): void => undefined }
const turnsIn = (value: unknown): Map<string, string> =>
  new Map(threadIn(value, true)?.turns.map((turn) => [turn.id, JSON.stringify(turn)]))
function bothTurns(one: Thread, { thread: read, value }: File, base: string | null): Turn[] {
  const written = asWritten(one)
  const [was, theirs, ours] = [turnsIn(parsed(base)), turnsIn(value), turnsIn(copied(written))]
  const file = new Map(read.turns.map((turn) => [turn.id, turn]))
  const isNewHere = ({ id }: Turn) => !was.has(id) && !theirs.has(id)
  const isTheirs = ({ id }: Turn) => was.get(id) !== theirs.get(id)
  const mine = written.turns.flatMap((turn) => {
    if (isNewHere(turn)) return turn
    return isTheirs(turn) || ours.get(turn.id) === was.get(turn.id) ? (file.get(turn.id) ?? []) : turn
  })
  const end = mine.map(isNewHere).lastIndexOf(false) + 1
  const added = read.turns.filter((turn) => isTheirs(turn) && !ours.has(turn.id))
  return [...mine.slice(0, end), ...added, ...mine.slice(end)]
}
function renew(one: Thread, file: File): void {
  const { thread: read, text, elsewhere } = file
  const base = bases.get(one)
  const goal = read.goal?.state
  if (base?.text === text && base.elsewhere === elsewhere && base.goal === goal) return
  const isOwed = owed.has(one.id)
  const isVoid = !!base && !base.text
  const both = isOwed && !isVoid ? bothTurns(one, file, base?.text ?? null) : read.turns
  const fields = isOwed ? changedHere(one) : {}
  const isWritten = JSON.stringify(both) === JSON.stringify(read.turns)
  if (one !== read) {
    for (const name of Object.keys(one)) if (!(name in read)) Reflect.deleteProperty(one, name)
    Object.assign(one, read, { turns: both })
  }
  bases.set(one, { text, elsewhere, goal, fields: ownFields(one) })
  putFields(one, fields)
  if (isWritten && !Object.keys(changedHere(one)).length) paid(one.id, false)
  turns.step(one.id, { type: 'file', ids: askedIn(read), whole: isWritten })
  renewals.heard(one)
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
export function branchThread(thread: Thread, upTo: string, title?: string): Thread {
  const left = { goal: undefined, helpers: undefined, parent: undefined }
  const copy = threadIn(copied({ ...thread, ...thread.own, ...HERE_ONLY, ...left }))!
  const at = copy.turns.findIndex((one) => one.id === upTo)
  if (at >= 0) copy.turns = copy.turns.slice(0, at + 1)
  const now = Date.now()
  return {
    ...copy,
    id: crypto.randomUUID(),
    title: title ?? thread.title,
    created: now,
    updated: now,
  }
}
const KEEP_WAITS = { first: 30_000, most: 300_000 }
let answersOthers = false
function answerOthers(): void {
  if (answersOthers) return
  answersOthers = true
  windows.answers('thread-fields', async ({ id, fields }: { id: string; fields: Fields }) => {
    const thread = turns.isHeld(id) ? oneHere(id) : null
    if (!thread) return null
    putFields(thread, fields)
    await keepThread(thread)
    return !turns.isAway(id)
  })
}
type Fields = Record<string, unknown>
const CHOSEN = ['provider', 'model', 'effort', 'fast'] as const
export function putFields(thread: Thread, fields: Fields): void {
  const held = thread.own?.provider === undefined ? null : thread.own
  for (const [name, value] of Object.entries(fields)) {
    if (held && CHOSEN.some((one) => one === name)) Object.assign(held, { [name]: value ?? undefined })
    else if (!held || name !== 'usage') {
      if (thread.own) Reflect.deleteProperty(thread.own, name)
      if (value === null) Reflect.deleteProperty(thread, name)
      else Object.assign(thread, { [name]: name === 'goal' ? laterGoal(thread.goal, value as Goal) : value })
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
const heardOf = (kind: string) => (listener: (id: string) => void) =>
  windows.hear(kind, ({ id }) => {
    if (isString(id)) listener(id)
  })
export function otherWindowWrote(listener: (id: string) => void): void {
  heardOf('thread-written')(listener)
  otherWindowLeft(listener)
}
export function sayStopped(id: string): void {
  windows.say('thread-stopped', { id })
}
export const otherWindowStopped = heardOf('thread-stopped')
function goneElsewhere(id: string): void {
  if (removed.get(id) === null) return
  removed.set(id, null)
  paid(id, false)
  renewals.gone(id)
}
export function hearDeleted(): () => void {
  return windows.hear('thread-deleted', (said) => {
    const { id, space } = said
    if (!isString(id) || !isString(space)) return
    goneElsewhere(id)
    if (writing.has(id)) void deleted(space, id).catch(() => undefined)
  })
}
const HERE_ONLY = { own: undefined, answering: undefined }
const ownFields = (thread: Thread): Fields => copied({ ...thread, ...thread.own, ...HERE_ONLY, turns: undefined })
const wasFiled = (thread: Thread): boolean => isString(bases.get(thread)?.text)
export function leaveTo(thread: Thread): void {
  const text = wasFiled(thread) ? '' : null
  bases.set(thread, { text, elsewhere: false, goal: undefined, fields: ownFields(thread) })
  paid(thread.id, false)
}
function changedHere(thread: Thread): Fields {
  const fields = ownFields(thread)
  const read = bases.get(thread)?.fields ?? {}
  const gone = Object.keys(read).filter((name) => !(name in fields))
  return Object.fromEntries([
    ...Object.entries(fields).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(read[name])),
    ...gone.map((name) => [name, null] as const),
  ])
}
const listIn = (read: unknown): unknown[] => (Array.isArray(read) ? read : [])
interface Shelf {
  heads: () => Promise<unknown>
  read: (id: string) => Promise<string | null | undefined>
  put: (id: string, body: string | null, head: readonly unknown[]) => Promise<unknown>
}
export const askedIn = ({ turns, own }: Thread): string[] =>
  (own?.turns ?? turns).flatMap(({ draft }) => draft?.id ?? [])
class Hand {
  private constructor(
    private readonly claim: Claim,
    private readonly store: Shelf,
    readonly text: string | null,
  ) {}
  static async on(store: Shelf, id: string, lost?: () => void): Promise<Hand | null> {
    const claim = await claimAnswer(id, lost)
    if (!claim) return null
    try {
      return new Hand(claim, store, (await store.read(id)) ?? null)
    } catch (error) {
      claim.release()
      throw error
    }
  }
  async put(given: Thread): Promise<boolean> {
    if (!(await this.claim.still())) return false
    const thread = asWritten(given)
    const { id } = thread
    const [ids, text, fields] = [askedIn(thread), jsonOf(thread), ownFields(given)]
    await this.store.put(id, text, [{ ...headOf(thread), ...aliveIn(thread), state: thread.state }])
    bases.set(given, { text, elsewhere: false, goal: thread.goal?.state, fields })
    turns.step(id, { type: 'file', ids, whole: false })
    return true
  }
  release(): void {
    this.claim.release()
  }
}
interface Share {
  users: number
  lost: Set<() => void>
  hand: Promise<Hand | null>
}
const shares = new Map<string, Share>()
async function handOn(thread: Thread, lost: () => void): Promise<Hand | null> {
  const { id, space } = thread
  const hand = await Hand.on(await shelf(space), id, lost)
  try {
    const base = bases.get(thread)
    const isKnown = !hand?.text || (hand.text === base?.text && !base.elsewhere)
    const isGone = hand?.text === null && wasFiled(thread)
    const file = isKnown ? null : await fileOf(space, id)
    if (file) renew(thread, file)
    if (isGone) goneElsewhere(id)
    else if (!file?.elsewhere) return hand
  } catch (error) {
    hand?.release()
    throw error
  }
  hand?.release()
  return null
}
export interface Taken {
  put: () => Promise<boolean>
  release: () => void
}
export async function take(thread: Thread, lost: () => void = () => undefined): Promise<Taken | null> {
  const { id } = isHere(thread)
  const share = shares.get(id) ?? { users: 0, lost: new Set(), hand: Promise.resolve(null) }
  if (!share.users) {
    share.hand = handOn(thread, () => {
      drop()
      for (const run of share.lost) run()
    })
    shares.set(id, share)
  }
  const drop = () => shares.get(id) === share && shares.delete(id)
  share.users++
  share.lost.add(lost)
  let hand: Hand | null = null
  try {
    hand = await share.hand
  } finally {
    if (!hand) drop()
  }
  let isOver = false
  const release = () => {
    if (isOver) return
    isOver = true
    share.lost.delete(lost)
    if (--share.users) return
    drop()
    hand?.release()
  }
  return hand && { put: () => hand.put(thread), release }
}
async function landLeft(space: string, store: Shelf): Promise<void> {
  for (const left of leftBefore()) {
    const { id, value } = left
    const hand = (value.space ?? space) === space ? await Hand.on(store, id) : null
    if (!hand) continue
    try {
      const file = parsed(hand.text)
      if (value.deleted === true) {
        await store.put(id, null, [])
        removed.set(id, null)
        windows.say('thread-deleted', { id, space })
      } else if (!file && !value.space) continue
      else if (hand.text !== null || value.filed !== true) {
        const thread = threadIn(withLeft(file, left))
        if (thread) await hand.put(Object.assign(thread, { goal: laterGoal(threadIn(file)?.goal, thread.goal) }))
      }
      left.over()
    } finally {
      hand.release()
    }
  }
}
async function shelf(space: string): Promise<Shelf> {
  const store = await shelfOf(space)
  if (leftBefore().length)
    await inTurn(
      () => 'orden-ai-left',
      (turn) => turn.write(() => landLeft(space, store)),
    ).catch((error: unknown) => log('warn', `ai: a chat the page left stays where it is: ${String(error)}`))
  return store
}
async function shelfOf(space: string): Promise<Shelf> {
  if (isNative)
    return {
      heads: () => invoke('ai_threads_list', { space }),
      read: (id) => invoke('ai_thread_read', { space, id }),
      put: (id, body) =>
        body === null ? invoke('ai_thread_delete', { space, id }) : invoke('ai_thread_write', { space, id, body }),
    }
  const meta = await webMeta()
  const list = `ai-threads:${space}`
  const threadKey = (id: string) => `ai-thread:${space}:${id}`
  const headsIn = (raw: string | undefined) => listIn(parsed(raw ?? null))
  return {
    heads: async () => headsIn(await meta.get(list)),
    read: (id) => meta.get(threadKey(id)),
    put: (id, body, head) => {
      const others = (raw: string | undefined) => headsIn(raw).filter((one) => !isRecord(one) || one.id !== id)
      return meta.change(list, (raw) => JSON.stringify([...others(raw), ...head]), { [threadKey(id)]: body })
    },
  }
}
export async function listThreads(space: string): Promise<ThreadHead[]> {
  const lines = listIn(await (await shelf(space)).heads())
  const answering = await whoAnswers()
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
  return each.flat()
}
export async function findParents(space: string): Promise<number> {
  const threads = new Map<string, Thread & { helpers?: unknown }>()
  for (const head of await listThreads(space)) {
    const thread = await threadCopy(space, head.id).catch(() => null)
    if (thread) threads.set(thread.id, thread)
  }
  const holders = new Map<string, string[]>()
  for (const { id, helpers } of threads.values())
    for (const child of listIn(helpers).filter(isString)) {
      const above = holders.get(child) ?? []
      above.push(id)
      holders.set(child, above)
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
  const kept = isRecord(value) ? listIn(value.always).filter(isString) : []
  if (!kept.length || !isNative || turns.isAway(thread.id)) return
  const kinds = kept.map((one) => one.replace(OWN_PREFIX, ''))
  void invoke('agents_keep_always', { thread: thread.id, kinds })
    .then(async () => {
      const now = await threadText(thread.space, thread.id)
      const since = now !== text || owedThread(thread.id)
      if (!since) await keepThread(thread)
    })
    .catch(() => undefined)
}
export const threadText = async (space: string, id: string): Promise<string | null> =>
  (await (await shelf(space)).read(id)) ?? null
interface File {
  thread: Thread
  value: unknown
  text: string
  elsewhere: boolean
}
async function fileOf(space: string, id: string): Promise<File | null> {
  let over: string | null = null
  for (;;) {
    const text = await threadText(space, id)
    const value = parsed(text)
    if (!text || !isRecord(value)) return null
    const marked = isString(value.answering) && text !== over
    const at = marked ? (await whoAnswers())(id) : 'nowhere'
    const elsewhere = at === 'there' || (at === 'unknown' && answeredLately(value))
    if (!marked || elsewhere) {
      const thread = threadIn(value, elsewhere)
      if (thread?.goal?.state === 'pursuing' && !(await isPursued(id))) thread.goal.state = 'paused'
      return thread && { thread, value, text, elsewhere }
    }
    over = text
  }
}
export async function threadCopy(space: string, id: string): Promise<Thread | null> {
  const here = owed.get(id)?.thread
  if (here && !turns.isAway(id)) return copied(here)
  const file = await fileOf(space, id)
  if (file && here) putFields(file.thread, changedHere(here))
  return file?.thread ?? null
}
export async function readThread(space: string, id: string): Promise<Thread | null> {
  const kept = keeps.get(id) ?? 0
  const file = await fileOf(space, id)
  if (!file) {
    turns.step(id, { type: 'freed' })
    return null
  }
  const { thread, value, text, elsewhere } = file
  const wasAway = turns.isAway(id)
  keeps.set(id, keeps.get(id) ?? 0)
  const one = theOne(thread)
  if (!shares.has(id) && kept === keeps.get(id)) renew(one, file)
  turns.step(id, { type: elsewhere ? 'taken' : 'freed' })
  if (wasAway && !turns.isAway(id) && owed.has(id)) unawaited(keepThread(one).catch(() => undefined))
  carryAlways(value, text, one)
  return one
}
const keeps = new Map<string, number>()
export const isNew = (thread: Thread): boolean => !thread.turns.length && !keeps.has(thread.id)
const owed = new Map<string, { thread: Thread; then: ((written: boolean) => void)[] }>()
const keeping = retrying(
  () => {
    for (const done of keepOwed()) void done.catch(() => undefined)
    if (owed.size) keeping.again()
  },
  { waits: KEEP_WAITS },
)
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
  if (!owed.size) keeping.rest()
  for (const run of then) run(written)
}
owes('end', () => {
  eachAlone(owed.values(), ({ thread }) => {
    if (!removed.has(thread.id) && !turns.isAway(thread.id)) leaveThread(thread, wasFiled(thread))
  })
  eachAlone(removed, ([id, going]) => {
    if (going) leaveDeleted(id, going.space)
  })
})
export function owedThread(id: string): Thread | null {
  return turns.isAway(id) ? null : (owed.get(id)?.thread ?? null)
}
export function onceKept(id: string, run: (written: boolean) => void): boolean {
  return !!owed.get(id)?.then.push(run)
}
export async function latestThread(space: string, id: string): Promise<Thread | null> {
  return owedThread(id) ?? (await readThread(space, id))
}
export async function storedThread(space: string, id: string): Promise<Thread | null> {
  await writing.get(id)?.catch(() => undefined)
  return readThread(space, id)
}
export function keepOwed(): Promise<void>[] {
  return [...owed.values()].map(({ thread }) => writing.get(thread.id) ?? keepThread(thread))
}
const removed = new Map<string, { space: string; done: Promise<void> } | null>()
export const isDeleted = (id: string): boolean => removed.has(id)
export async function staysDeleted(id: string): Promise<boolean> {
  await removed.get(id)?.done.catch(() => undefined)
  return removed.has(id)
}
async function deleted(space: string, id: string): Promise<void> {
  await writing.get(id)?.catch(() => undefined)
  await (await shelf(space)).put(id, null, [])
}
export function deleteThread(space: string, id: string): Promise<void> {
  const done = deleted(space, id).then(
    () => {
      removed.set(id, null)
      paid(id, false)
      windows.say('thread-deleted', { id, space })
    },
    (error: unknown) => {
      removed.delete(id)
      forgetLeft(id)
      const left = owedThread(id)
      if (left) unawaited(keepThread(left).catch(() => undefined))
      throw error
    },
  )
  removed.set(id, { space, done })
  return done
}
const writing = new Map<string, Promise<void>>()
async function onceFreed({ space, id }: Thread): Promise<void> {
  if (!(await answerFreed(id))) return
  const one = await readThread(space, id)
  if (one && owed.has(id) && !turns.isAway(id)) await keepThread(one)
}
async function writeOwed(thread: Thread): Promise<void> {
  const { id, space } = thread
  let taken: Taken | null = null
  try {
    taken = await (turns.isAway(id) ? null : take(thread))
    if (!taken) {
      if (removed.has(id)) return
      const look = () => readThread(space, id).catch(() => null)
      await look()
      const fields = changedHere(thread)
      if (Object.keys(fields).length)
        unawaited(windows.ask('thread-fields', { id, fields }).then((isKept) => (isKept ? look() : null)))
      unawaited(onceFreed(thread).catch(() => undefined))
      keeping.again()
      return
    }
    let at: number | undefined
    do {
      at = keeps.get(id)
      if (!(await taken.put())) {
        keeping.again()
        return
      }
      windows.say('thread-written', { id })
    } while (keeps.get(id) !== at && !removed.has(id))
    writing.delete(id)
    if (keeps.get(id) === at) paid(id, true)
  } catch (error) {
    keeping.again()
    throw error
  } finally {
    writing.delete(id)
    taken?.release()
  }
}
export function keepThread(thread: Thread): Promise<void> {
  if (removed.has(thread.id)) {
    if (removed.get(thread.id)) owe(thread)
    return Promise.resolve()
  }
  isHere(thread)
  answerOthers()
  owe(thread)
  const done = writing.get(thread.id) ?? writeOwed(thread)
  writing.set(thread.id, done)
  return done
}
