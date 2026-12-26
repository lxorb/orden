import { log } from './log'

const usable = new WeakMap<LockManager, Promise<LockManager | undefined>>()
const barred = (error: unknown) => error instanceof DOMException && error.name === 'SecurityError'
let showWaiting: ((until: Promise<unknown>) => void) | null = null
export function whileWaiting(show: (until: Promise<unknown>) => void): void {
  showWaiting = show
}
async function probed(locks: LockManager): Promise<LockManager | undefined> {
  try {
    await locks.request(`orden:probe:${crypto.randomUUID()}`, { ifAvailable: true }, () => undefined)
    return locks
  } catch (error) {
    return barred(error) ? undefined : locks
  }
}
function asked(locks: LockManager): Promise<LockManager | undefined> {
  const answered = probed(locks)
  const overdue = setTimeout(() => {
    log('warn', 'locks: no answer for 10 s, so what needs one waits')
    showWaiting?.(answered)
  }, 10_000)
  return answered.finally(() => clearTimeout(overdue))
}
export const lockManager = () => (globalThis.navigator as Navigator | undefined)?.locks
export function locksHere(locks = lockManager()): Promise<LockManager | undefined> {
  if (!locks) return Promise.resolve(undefined)
  const known = usable.get(locks) ?? asked(locks)
  usable.set(locks, known)
  return known
}
export type Held = 'held' | 'taken' | 'broken'
export interface Turn {
  write<T>(work: () => T | Promise<T>): Promise<T>
}
class TurnLost extends Error {
  constructor(readonly turn: Turn) {
    super('another window took this turn')
  }
}
export class Unanswered extends Error {
  override name = 'Unanswered'
  constructor(turn: string) {
    super(`${turn} did not answer in time, so only a new read says what was written`)
  }
}
const ASK_EVERY = 1_000
export const TURN_HUNG_AFTER = 30_000
const READ_HUNG_AFTER = 300_000
const SILENT_FOR = 15
const heldHere = new Map<string, number>()
const answers = new Map<string, Set<() => void>>()
let line: BroadcastChannel | null | undefined
function turnLine(): BroadcastChannel | null {
  if (line !== undefined) return line
  try {
    line = typeof BroadcastChannel === 'function' ? new BroadcastChannel('orden:turns') : null
  } catch {
    line = null
  }
  if (line)
    line.onmessage = ({ data }: MessageEvent<unknown>) => {
      const { ask, alive } = (data ?? {}) as { ask?: unknown; alive?: unknown }
      if (typeof ask === 'string' && heldHere.has(ask)) said({ alive: ask })
      if (typeof alive === 'string') for (const heard of answers.get(alive) ?? []) heard()
    }
  return line
}
function said(message: unknown): void {
  try {
    turnLine()?.postMessage(message)
  } catch {
    // A channel gone with the page asks nobody.
  }
}
function holding(key: string, by: number): void {
  const left = (heldHere.get(key) ?? 0) + by
  if (left > 0) heldHere.set(key, left)
  else heldHere.delete(key)
}
export function answerFor(name: string): () => void {
  turnLine()
  holding(name, 1)
  let held = true
  return () => {
    if (held) holding(name, -1)
    held = false
  }
}
async function heldBy(locks: LockManager, key: string): Promise<string | undefined> {
  const { held = [] } = await locks.query()
  return held.find((one) => one.name === key)?.clientId
}
export function stillHeld(locks: LockManager, name: string): () => Promise<boolean> {
  const by = () => heldBy(locks, name).catch(() => undefined)
  const first = by()
  return async () => {
    const [now, then] = await Promise.all([by(), first])
    return !then || now === then
  }
}
function watch(locks: LockManager, key: string, waiting: () => boolean, take: (from: string) => Promise<unknown>) {
  let silent = 0
  let from: string | undefined
  const alive = () => (silent = 0)
  const heard = answers.get(key) ?? new Set()
  answers.set(key, heard.add(alive))
  const ask = async () => {
    if (!waiting()) {
      heard.delete(alive)
      if (!heard.size) answers.delete(key)
      return
    }
    said({ ask: key })
    if (heldHere.has(key)) alive()
    silent += 1
    if (silent === 1) from = await heldBy(locks, key).catch(() => undefined)
    if (silent > SILENT_FOR && !(from && (await take(from).catch(() => false)))) silent = 0
    setTimeout(() => void ask(), ASK_EVERY)
  }
  void ask()
}
function takeFrom(
  locks: LockManager,
  key: string,
  from: string,
  still: () => boolean,
  then: () => unknown,
  lost: () => void,
): Promise<unknown> {
  return locks.request(`orden:take:${key}`, async () => {
    if ((await heldBy(locks, key)) !== from || !still()) return false
    await new Promise<void>((taken) => {
      locks
        .request(key, { steal: true }, () => {
          taken()
          return then()
        })
        .catch(() => {
          taken()
          lost()
        })
    })
    return true
  })
}
export type TurnState =
  | { readonly at: 'waiting' }
  | { readonly at: 'running'; readonly stand: 'held' | 'lockless' | 'lost' | 'late'; readonly writes: number }
  | { readonly at: 'over'; readonly answered: boolean }
export type TurnEvent = 'granted' | 'lockless' | 'refused' | 'lost' | 'write' | 'wrote' | 'limit' | 'done'
export const WAITING: TurnState = { at: 'waiting' }
export function next(state: TurnState, event: TurnEvent): TurnState {
  if (state.at === 'over') return state
  if (state.at === 'waiting') {
    if (event === 'refused') return { at: 'over', answered: false }
    if (event !== 'granted' && event !== 'lockless') return state
    return { at: 'running', stand: event === 'granted' ? 'held' : 'lockless', writes: 0 }
  }
  const { stand, writes } = state
  switch (event) {
    case 'granted':
    case 'lockless':
    case 'refused':
      return state
    case 'lost':
      return stand === 'held' ? { ...state, stand: 'lost' } : state
    case 'write':
      return stand === 'held' || stand === 'lockless' ? { ...state, writes: writes + 1 } : state
    case 'wrote':
      return { ...state, writes: writes - 1 }
    case 'limit':
      return writes || stand === 'late' ? { at: 'over', answered: false } : { ...state, stand: 'late' }
    case 'done':
      return { at: 'over', answered: true }
  }
}
const phaseOf = (state: TurnState) =>
  state.at !== 'running' ? state.at : state.writes ? 'writing' : state.stand === 'late' ? 'late' : 'reading'
type Ended<T> = { readonly value: T } | { readonly late: boolean }
function oneTurn<T>(
  locks: LockManager | undefined,
  key: string,
  run: (turn: Turn) => Promise<T>,
  patience: number | undefined,
  writing: number | undefined,
  reading: number | undefined,
): Promise<Ended<T>> {
  const limits = { waiting: undefined, reading, writing, late: READ_HUNG_AFTER, over: undefined }
  return new Promise((resolve, reject) => {
    let state = WAITING
    let still = () => Promise.resolve(true)
    let letGo = (): void => undefined
    let clock: ReturnType<typeof setTimeout> | undefined
    let begun = (): void => undefined
    const beginning = new Promise<void>((done) => (begun = done))
    const waiting = () => state.at === 'waiting'
    const tell = (event: TurnEvent): boolean => {
      const was = state
      state = next(was, event)
      if (state === was) return false
      if (state.at !== 'running' || state.stand !== 'held') letGo()
      if (event !== 'lost') {
        clearTimeout(clock)
        const most = limits[phaseOf(state)]
        if (most !== undefined) clock = setTimeout(() => tell('limit'), most)
      }
      if (state.at === 'over' && !state.answered) reject(new Unanswered(key))
      if (was.at === 'waiting') leftTheLine()
      return true
    }
    const leftTheLine = () => {
      clearTimeout(patient)
      clearTimeout(watching)
      begun()
      if (state.at === 'running') begin()
    }
    const begin = () => {
      const turn: Turn = {
        write: async (work) => {
          if (state.at === 'running' && state.stand === 'held' && !(await still())) tell('lost')
          if (!tell('write')) throw new TurnLost(turn)
          const done = await (async () => work())().finally(() => tell('wrote'))
          if (state.at === 'over' && !state.answered) throw new TurnLost(turn)
          return done
        },
      }
      void (async () => run(turn))()
        .then(
          (value): Ended<T> => ({ value }),
          (error: unknown): Ended<T> => {
            if (!(error instanceof TurnLost && error.turn === turn)) throw error
            return { late: phaseOf(state) === 'late' }
          },
        )
        .finally(() => tell('done'))
        .then(resolve, reject)
    }
    const granted = () => {
      if (!waiting()) return undefined
      const quiet = answerFor(key)
      if (locks) still = stillHeld(locks, key)
      return new Promise<void>((free) => {
        letGo = () => {
          quiet()
          free()
        }
        tell('granted')
      })
    }
    const patient =
      patience === undefined
        ? undefined
        : setTimeout(() => {
            if (!heldHere.has(key) && turnLine()) showWaiting?.(beginning)
          }, patience)
    const watching = setTimeout(() => {
      if (!locks || !turnLine()) return
      watch(locks, key, waiting, (from) => takeFrom(locks, key, from, waiting, granted, () => tell('lost')))
    }, ASK_EVERY)
    if (locks) void (async () => locks.request(key, granted))().catch(() => tell('lost') || tell('refused'))
    else tell('lockless')
  })
}
export async function inTurn<T>(
  name: () => string,
  run: (turn: Turn) => Promise<T>,
  patience?: number,
  writing?: number,
  reading = writing,
): Promise<T> {
  const ended = await oneTurn(await locksHere(), name(), run, patience, writing, reading)
  if ('value' in ended) return ended.value
  return inTurn(name, run, patience, writing, ended.late && reading ? reading * 2 : reading)
}
export const freed = (name: string): Promise<void> =>
  inTurn(
    () => name,
    () => Promise.resolve(),
  )
export function ifFree(
  locks: LockManager,
  name: string,
  work: () => Promise<unknown>,
  how: LockOptions = { ifAvailable: true },
): Promise<Held> {
  return new Promise((resolve) => {
    void (async () =>
      locks.request(name, how, (lock) => {
        resolve(lock ? 'held' : 'taken')
        return lock ? work() : undefined
      }))().catch(() => resolve('broken'))
  })
}
export function heldForLife(name: string, run: () => Promise<unknown>, signal?: AbortSignal): void {
  const go = async () => {
    if (!signal?.aborted) await run()
  }
  void (async () => {
    const locks = await locksHere()
    await (locks ? locks.request(name, signal ? { signal } : {}, go) : go())
  })().catch(() => undefined)
}
export async function heldUntilTaken(name: string, held: () => void, steal: boolean): Promise<void> {
  const forLife = () => {
    held()
    return new Promise<never>(() => undefined)
  }
  const locks = await locksHere()
  if (!locks) return forLife()
  await locks.request(name, { steal }, forLife).catch(() => undefined)
}
async function hold(name: string, options: LockOptions): Promise<(() => void) | null> {
  const { signal } = options
  const over = new Promise<undefined>((done) => {
    if (signal?.aborted) done(undefined)
    signal?.addEventListener('abort', () => done(undefined), { once: true })
  })
  const locks = await Promise.race([locksHere(), over])
  if (signal?.aborted) return null
  if (!locks) return () => undefined
  return new Promise((resolve, reject) => {
    void (async () =>
      locks.request(name, options, (lock) => {
        if (lock) return new Promise<void>((release) => resolve(release))
        resolve(null)
        return undefined
      }))().catch(reject)
  })
}
export const holdIfFree = (name: string) => hold(name, { ifAvailable: true })
export const holdWhenFree = (name: string, signal?: AbortSignal) =>
  hold(name, signal ? { signal } : {}).catch(() => null)
