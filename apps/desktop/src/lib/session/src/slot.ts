import { ifFree, locksHere, forget, keep, type KeyFor, windowNumber } from '../../platform/src/api'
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
  try {
    return Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '').filter(isSession)
  } catch {
    return []
  }
}
function remembered(): number | null {
  try {
    const said = sessionStorage.getItem(REMEMBERED)
    if (said === null) return null
    const slot = Number(said)
    return Number.isInteger(slot) && slot >= 0 ? slot : null
  } catch {
    return null
  }
}
function remember(slot: number) {
  try {
    sessionStorage.setItem(REMEMBERED, String(slot))
  } catch {
    // A slot that cannot be kept across a reload is found again by asking.
  }
}
export const LEAVING_GRACE = 10_000
const leavingMark = (slot: number): KeyFor<'orden:window-left'> => `orden:window-left:${slot}`
export function leftLately(slot: number, storage: Storage, now = Date.now()): boolean {
  const at = Number(storage.getItem(leavingMark(slot)))
  return at > 0 && now - at < LEAVING_GRACE
}
function holdingFrom(slot: number): number {
  forget(leavingMark(slot))
  remember(slot)
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => keep(leavingMark(slot), String(Date.now())))
  }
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
    } catch {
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
