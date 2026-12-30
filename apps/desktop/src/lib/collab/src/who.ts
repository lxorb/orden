import { account } from '../../accounts/src/api'
import { ACCENTS, accentIdFor } from '../../theme/src/api'
import { keep, storedText, isNative, systemName } from '../../platform/src/api'
import type { Who } from '../../collab-rooms/src/api'
import { browserName } from './browser'

const KEY = 'orden:device-colour'
export function deviceName(browser: string): string {
  if (!isNative) return browserName(navigator) ?? browser
  return systemName() ?? browser
}
function personName(): string | undefined {
  return account.name ?? undefined
}
export function personFace(): {
  id?: string
  face?: string | undefined
} {
  const id = account.known?.id ?? account.guest?.id
  return id ? { id, face: account.user?.avatar?.s } : {}
}
export function ownAccent(): string {
  const user = account.user
  return user ? accentIdFor(user.id) : deviceAccent()
}
export function deviceAccent(): string {
  const held = storedText(KEY)
  if (held && ACCENTS.some((accent) => accent.id === held)) return held
  const picked = ACCENTS[Math.floor(Math.random() * ACCENTS.length)]?.id ?? ACCENTS[0]?.id ?? ''
  keep(KEY, picked)
  return picked
}
export function whoHere(accent = deviceAccent()): Who {
  return { name: deviceName('Browser'), accent, person: personName(), ...personFace() }
}
