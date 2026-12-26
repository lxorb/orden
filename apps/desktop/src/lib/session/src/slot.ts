import { isLeaving, owes } from '../../parting/src/api'
import {
  after,
  heardElsewhere,
  ifFree,
  livingWindows,
  locksHere,
  log,
  onePerKey,
  forget,
  keep,
  type KeyFor,
  storedKeys,
  storedText,
  windowNumber,
  quietly,
  tried,
} from '../../platform/src/api'
import { readSession, type Session } from './session'

export const FIRST_SESSION = 'orden:workspace'
const REMEMBERED = 'orden:window-slot'
const UNLOCKED = 1e6
const ownSlot = (window: number) => window && UNLOCKED + window
const RELOAD_AT_MOST = 1_500
const slotLock = (slot: number) => `orden:window:${slot}`
export type SessionKey = typeof FIRST_SESSION | KeyFor<typeof FIRST_SESSION>
export const sessionOf = (slot: number): SessionKey => (slot === 0 ? FIRST_SESSION : `${FIRST_SESSION}:${slot}`)
export const isSession = (key: string): key is SessionKey => slotOf(key) !== null
export function slotOf(key: string): number | null {
  if (key === FIRST_SESSION) return 0
  const held = key.startsWith(`${FIRST_SESSION}:`) ? Number(key.slice(FIRST_SESSION.length + 1)) : 0
  return held > 0 && Number.isInteger(held) ? held : null
}
export function sessionKeys(): SessionKey[] {
  return storedKeys().filter(isSession)
}
function remembered(): number | null {
  const said = tried(() => sessionStorage.getItem(REMEMBERED))
  if (said === null) return null
  const slot = Number(said)
  return Number.isInteger(slot) && slot >= 0 ? slot : null
}
function remember(slot: number) {
  try {
    sessionStorage.setItem(REMEMBERED, String(slot))
  } catch (error: unknown) {
    quietly(error)
  }
}
export const LEAVING_GRACE = 10_000
export const CLOSED = 1
const leavingMark = (slot: number): KeyFor<'orden:window-left'> => `orden:window-left:${slot}`
const leftAt = (slot: number): number => Number(storedText(leavingMark(slot)))
function graceLeft(left: number, now: number): number {
  const came = performance.getEntriesByType('navigation').at(0) as PerformanceNavigationTiming | undefined
  const since = now - left
  return came?.type !== 'navigate' && Math.abs(since) < LEAVING_GRACE ? LEAVING_GRACE - since : 0
}
export async function ofThoseGone(
  slots: Iterable<number>,
  mine: number,
  starting: boolean,
  take: (slot: number) => Promise<void>,
  locks?: LockManager,
  now = Date.now(),
): Promise<number> {
  const telling = await locksHere(locks)
  const living = new Set((await livingWindows()).map(ownSlot))
  let soonest = 0
  const again = (wait: number) => (soonest = Math.min(soonest || wait, wait))
  for (const slot of slots) {
    if (slot === mine || living.has(slot)) continue
    if (!telling && (mine !== 0 || slot < UNLOCKED)) continue
    const left = leftAt(slot)
    if (!starting && left !== CLOSED) continue
    const wait = graceLeft(left, now)
    if (wait) {
      again(wait)
      continue
    }
    let working: Promise<void> | undefined
    const work = async () => {
      if (starting || leftAt(slot) === CLOSED) await (working = take(slot))
    }
    if (telling) {
      const patient = left ? { signal: AbortSignal.timeout(LEAVING_GRACE) } : undefined
      const held = await ifFree(telling, slotLock(slot), work, patient)
      if (patient && held !== 'held') again(LEAVING_GRACE)
    }
    await (telling ? working : work())?.catch((error: unknown) => {
      log('warn', `window ${slot}: what it left stays - ${String(error)}`)
    })
  }
  return soonest
}
export function looksForLeft(take: (starting: boolean) => Promise<number>): (starting: boolean) => Promise<void> {
  const inTurn = onePerKey()
  const look = (starting: boolean) =>
    inTurn('left', async () => {
      const wait = isLeaving() ? 0 : await take(starting)
      if (wait) after(() => void look(starting), wait)
    })
  heardElsewhere(
    (key) => key.startsWith('orden:window-left:'),
    () => void look(false),
  )
  return look
}
function holdingFrom(slot: number): number {
  forget(leavingMark(slot))
  remember(slot)
  let comesBack = !('onpageswap' in globalThis)
  if (typeof window !== 'undefined') {
    window.addEventListener('pageswap', ({ activation }) => (comesBack = activation !== null))
  }
  owes('gone', () => keep(leavingMark(slot), String(comesBack ? Date.now() : CLOSED)))
  return slot
}
const forever = () => new Promise<never>(() => undefined)
function ownAgain(locks: LockManager, slot: number): Promise<boolean> {
  return new Promise((resolve) => {
    const giving = new AbortController()
    let answered = false
    const timer = setTimeout(() => {
      answered = true
      giving.abort()
      resolve(false)
    }, RELOAD_AT_MOST)
    const refused = () => {
      clearTimeout(timer)
      resolve(false)
    }
    try {
      locks
        .request(slotLock(slot), { signal: giving.signal }, () => {
          if (answered) return undefined
          clearTimeout(timer)
          resolve(true)
          return forever()
        })
        .catch(refused)
    } catch (error: unknown) {
      quietly(error)
      refused()
    }
  })
}
export function freshWindow(first: unknown): Session | null {
  const session = readSession(first)
  if (!session) return null
  const { spaces, activeSpace, panel, right, rightPanel, lastRight, known } = session
  return {
    spaces,
    activeSpace,
    panel,
    ...(right ? { right } : {}),
    ...(rightPanel ? { rightPanel } : {}),
    ...(lastRight ? { lastRight } : {}),
    ...(known ? { known } : {}),
  }
}
export async function takeSlot(asked?: LockManager): Promise<number> {
  const mine = windowNumber()
  const locks = await locksHere(asked)
  if (locks) {
    const again = remembered()
    if (again !== null && (await ownAgain(locks, again))) return holdingFrom(again)
    for (let slot = mine ? 1 : 0, held = 'taken'; held !== 'broken'; slot += 1) {
      held = await ifFree(locks, slotLock(slot), forever)
      if (held === 'held') return holdingFrom(slot)
    }
  }
  return holdingFrom(ownSlot(mine))
}
