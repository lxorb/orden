import { owes } from '../../parting/src/api'
import {
  heardElsewhere,
  ifFree,
  locksHere,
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
export const UNLOCKED = 1e6
export const ownSlot = (window: number) => window && UNLOCKED + window
const RELOAD_AT_MOST = 1_500
export const slotLock = (slot: number) => `orden:window:${slot}`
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
export const whenOneLeaves = (look: () => void) => heardElsewhere((key) => key.startsWith('orden:window-left:'), look)
export const leftAt = (slot: number): number => Number(storedText(leavingMark(slot)))
export function graceLeft(left: number, now: number): number {
  const came = performance.getEntriesByType('navigation').at(0) as PerformanceNavigationTiming | undefined
  const since = now - left
  return came?.type !== 'navigate' && Math.abs(since) < LEAVING_GRACE ? LEAVING_GRACE - since : 0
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
