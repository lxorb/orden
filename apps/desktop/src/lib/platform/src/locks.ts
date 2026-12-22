import { keep, storedText } from './stored'
import { waited } from './timing'

const ANSWERS_WITHIN = 2_000
const OR_ALMOST = 100
const ANSWERED = 'orden:locks-answered'
const answeredBefore = () => storedText(ANSWERED) === '1'
function answeredNow(): void {
  if (!answeredBefore()) keep(ANSWERED, '1', true)
}
export const locksHere = () => (globalThis.navigator as Navigator | undefined)?.locks
const probed = new WeakMap<LockManager, Promise<boolean>>()
export function locksWork(locks: LockManager | undefined = locksHere()): Promise<boolean> {
  if (!locks) return Promise.resolve(false)
  let answer = probed.get(locks)
  if (!answer) {
    answer = new Promise<boolean>((resolve) => {
      let waited = false
      const timer = setTimeout(() => {
        if (answeredBefore()) return
        waited = true
        setTimeout(() => resolve(false), OR_ALMOST)
      }, ANSWERS_WITHIN)
      const said = (works: boolean) => {
        clearTimeout(timer)
        if (works) answeredNow()
        resolve(works)
        if (waited && works) probed.set(locks, Promise.resolve(true))
      }
      try {
        locks
          .request(`orden:probe:${crypto.randomUUID()}`, { ifAvailable: true }, (lock) => {
            said(lock !== null)
            return undefined
          })
          .catch(() => said(false))
      } catch {
        said(false)
      }
    })
    probed.set(locks, answer)
  }
  return answer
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
export function stillHeld(name: string): () => Promise<boolean> {
  const locks = locksHere()
  if (!locks) return () => Promise.resolve(true)
  const first = heldBy(locks, name).catch(() => undefined)
  return () =>
    new Promise<boolean>((answer) => {
      const timer = setTimeout(() => answer(true), ANSWERS_WITHIN)
      void Promise.all([heldBy(locks, name), first])
        .then(([now, then]) => !then || now === then)
        .catch(() => true)
        .then((held) => {
          clearTimeout(timer)
          answer(held)
        })
    })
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
  lost?: () => void,
): Promise<unknown> {
  return locks.request(`orden:take:${key}`, async () => {
    if (!still() || (await heldBy(locks, key)) !== from) return false
    await new Promise<void>((taken) => {
      locks
        .request(key, { steal: true }, () => {
          taken()
          return then()
        })
        .catch(() => {
          taken()
          lost?.()
        })
    })
    return true
  })
}
export async function freed(name: string): Promise<void> {
  const locks = locksHere()
  if (!locks || !(await locksWork(locks))) return
  await new Promise<void>((done) => {
    let over = false
    const free = () => {
      over = true
      done()
    }
    try {
      locks.request(name, free).catch(free)
    } catch {
      free()
    }
    if (turnLine())
      watch(
        locks,
        name,
        () => !over,
        (from) => takeFrom(locks, name, from, () => !over, free),
      )
  })
}
let showWaiting: ((until: Promise<unknown>) => void) | null = null
export function whileWaiting(show: (until: Promise<unknown>) => void): void {
  showWaiting = show
}
export async function inTurn<T>(
  name: () => string,
  run: (turn: Turn) => Promise<T>,
  patience: number,
  hungAfter?: number,
  readsWithin = hungAfter,
): Promise<T> {
  const found = locksHere()
  const locks = found && (await locksWork(found)) ? found : undefined
  if (locks) turnLine()
  return new Promise<T>((resolve, reject) => {
    let key = ''
    let started = false
    let lost = false
    let over = false
    let late = false
    let writing = false
    let hung: ReturnType<typeof setTimeout> | undefined
    let begun = (): void => undefined
    const beginning = new Promise<void>((done) => (begun = done))
    let still = () => Promise.resolve(true)
    const turn: Turn = {
      write: async (work) => {
        if (!lost && held && !(await still())) lost = true
        if (lost) throw new TurnLost(turn)
        writing = true
        limit(hungAfter)
        const done = await (async () => work())().finally(() => {
          writing = false
          limit(readsWithin)
        })
        if (over) throw new TurnLost(turn)
        return done
      },
    }
    const limit = (wait: number | undefined) => {
      clearTimeout(hung)
      if (wait !== undefined && !over) hung = setTimeout(giveUp, wait)
    }
    const go = () => {
      if (started) return undefined
      started = true
      clearTimeout(patient)
      clearTimeout(watching)
      begun()
      limit(readsWithin)
      return (async () => run(turn))()
        .finally(() => clearTimeout(hung))
        .catch((error: unknown) => {
          if (over || !(error instanceof TurnLost && error.turn === turn)) throw error
          letGo()
          return inTurn(name, run, patience, hungAfter, late && readsWithin ? readsWithin * 2 : readsWithin)
        })
        .then(resolve, reject)
    }
    let held = false
    let release = (): void => undefined
    const granted = () => {
      if (started) return undefined
      held = true
      holding(key, 1)
      still = stillHeld(key)
      return new Promise<void>((freed) => {
        release = freed
        void go()?.finally(letGo)
      })
    }
    const letGo = () => {
      release()
      if (!held) return
      held = false
      holding(key, -1)
    }
    const taken = () => {
      if (held) lost = true
      letGo()
      void go()
    }
    const giveUp = () => {
      over = writing || late
      late = true
      lost = true
      letGo()
      if (over) reject(new Unanswered(key))
      else limit(READ_HUNG_AFTER)
    }
    const patient = setTimeout(() => {
      if (!heldHere.has(key) && turnLine()) showWaiting?.(beginning)
    }, patience)
    const watching = setTimeout(() => {
      if (locks && turnLine())
        watch(
          locks,
          key,
          () => !started,
          (from) =>
            takeFrom(
              locks,
              key,
              from,
              () => !started,
              granted,
              () => {
                if (held) taken()
              },
            ),
        )
    }, ASK_EVERY)
    try {
      key = name()
      if (locks) locks.request(key, granted).catch(taken)
      else void go()
    } catch {
      void go()
    }
  })
}
export function ifFree(locks: LockManager, name: string, work: () => Promise<unknown>): Promise<Held> {
  return new Promise((resolve) => {
    let answered = false
    const answer = (held: Held) => {
      answered = true
      clearTimeout(timer)
      resolve(held)
    }
    let timer = setTimeout(() => {
      if (!answeredBefore()) timer = setTimeout(() => answer('broken'), OR_ALMOST)
    }, ANSWERS_WITHIN)
    try {
      locks
        .request(name, { ifAvailable: true }, (lock) => {
          if (answered) return undefined
          answer(lock ? 'held' : 'taken')
          return lock ? work() : undefined
        })
        .catch(() => {
          if (!answered) answer('broken')
        })
    } catch {
      answer('broken')
    }
  })
}
export function heldForLife(name: string, run: () => Promise<unknown>, signal?: AbortSignal): void {
  let started = false
  const go = () => {
    if (started) return undefined
    started = true
    return run()
  }
  const locks = locksHere()
  if (!locks) {
    void go()
    return
  }
  void (async () => {
    let works = await locksWork(locks)
    if (!works) {
      await waited(ANSWERS_WITHIN)
      works = await locksWork(locks)
    }
    if (!works) {
      if (!signal?.aborted) void go()
      return
    }
    try {
      locks.request(name, signal ? { signal } : {}, go).catch(() => {
        if (!signal?.aborted && !started) void go()
      })
    } catch {
      if (!signal?.aborted) void go()
    }
  })()
}
export async function holdIfFree(name: string): Promise<(() => void) | null> {
  const locks = locksHere()
  if (!locks || !(await locksWork(locks))) return () => undefined
  let release = (): unknown => undefined
  const holding = new Promise((done) => (release = () => done(undefined)))
  const held = await ifFree(locks, name, () => holding)
  return held === 'taken' ? null : () => void release()
}
