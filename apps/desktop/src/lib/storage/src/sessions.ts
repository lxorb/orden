export const FIRST_SESSION = 'orden:workspace'
export type SessionKey = typeof FIRST_SESSION | `${typeof FIRST_SESSION}:${string}`
export const sessionOf = (slot: number): SessionKey => (slot === 0 ? FIRST_SESSION : `${FIRST_SESSION}:${slot}`)
export const isSession = (key: string): key is SessionKey => slotOf(key) !== null
export function slotOf(key: string): number | null {
  if (key === FIRST_SESSION) return 0
  const held = key.startsWith(`${FIRST_SESSION}:`) ? Number(key.slice(FIRST_SESSION.length + 1)) : 0
  return held > 0 && Number.isInteger(held) ? held : null
}
