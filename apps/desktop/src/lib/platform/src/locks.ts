import { keep, storedText } from './stored'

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
  readonly lost: boolean
}
const ASK_EVERY = 1_000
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
async function heldBy(locks: LockManager, key: string): Promise<string | undefined> {
  const { held = [] } = await locks.query()
  return held.find((one) => one.name === key)?.clientId
}
let showWaiting: ((until: Promise<unknown>) => void) | null = null
export function whileWaiting(show: (until: Promise<unknown>) => void): void {
  showWaiting = show
}
export async function inTurn<T>(name: () => string, run: (turn: Turn) => Promise<T>, patience: number): Promise<T> {
  const locks = locksHere()
  const turn = { lost: false }
  if (!locks || !(await locksWork(locks))) return run(turn)
  turnLine()
  return new Promise<T>((resolve, reject) => {
    let key = ''
    let started = false
    let begun = (): void => undefined
    const beginning = new Promise<void>((done) => (begun = done))
    const go = () => {
      if (started) return undefined
      started = true
      clearTimeout(timer)
      begun()
      return (async () => run(turn))().then(resolve, reject)
    }
    let held = false
    const granted = () => {
      const running = go()
      if (!running) return undefined
      held = true
      holding(key, 1)
      return running.finally(letGo)
    }
    const letGo = () => {
      if (!held) return
      held = false
      holding(key, -1)
    }
    const lost = () => {
      if (held) turn.lost = true
      letGo()
      void go()
    }
    const take = (from: string) =>
      locks.request(`orden:take:${key}`, async () => {
        if (started || (await heldBy(locks, key)) !== from) return false
        await new Promise<void>((taken) => {
          locks
            .request(key, { steal: true }, () => {
              taken()
              return granted()
            })
            .catch(() => {
              taken()
              if (held) lost()
            })
        })
        return true
      })
    const watch = () => {
      if (!turnLine()) return
      showWaiting?.(beginning)
      let silent = 0
      let from: string | undefined
      const alive = () => (silent = 0)
      const heard = answers.get(key) ?? new Set()
      answers.set(key, heard.add(alive))
      void beginning.then(() => {
        heard.delete(alive)
        if (!heard.size) answers.delete(key)
      })
      const waiting = () => !started
      const ask = async () => {
        said({ ask: key })
        silent += 1
        if (silent === 1) from = await heldBy(locks, key).catch(() => undefined)
        if (silent > SILENT_FOR && !(from && (await take(from).catch(() => false)))) silent = 0
        if (waiting()) setTimeout(() => void ask(), ASK_EVERY)
      }
      void ask()
    }
    const timer = setTimeout(() => {
      if (heldHere.has(key)) void go()
      else watch()
    }, patience)
    try {
      key = name()
      locks.request(key, granted).catch(lost)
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
      await new Promise((later) => setTimeout(later, ANSWERS_WITHIN))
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
