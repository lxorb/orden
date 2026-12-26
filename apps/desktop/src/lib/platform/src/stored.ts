import './former-keys'
import { sayNotice } from '@orden/contracts'
import { keepTogether as together, storage, storedKeys as kept, whenRefused } from '../../storage/src/api'
import type { StoredKey } from './keys'
import { log } from './log'

export function parsed(text: string | null, change?: (key: string, value: unknown) => unknown): unknown {
  if (text === null) return null
  try {
    return JSON.parse(text, change) as unknown
  } catch {
    return null
  }
}
export function storedText(key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}
export const stored = (key: string): unknown => parsed(storedText(key))
export const keepTogether = (texts: ReadonlyMap<StoredKey, string | null>): void => together(texts)
export function storedKeys(): string[] {
  try {
    return kept()
  } catch {
    return []
  }
}
export function keep(key: StoredKey, value: string, quiet = false): boolean {
  try {
    storage.setItem(key, value)
    return true
  } catch (error) {
    if (!quiet) lost(error)
    return false
  }
}
interface Amending {
  naming?: (key: string, value: unknown) => unknown
  quiet?: boolean
}
export function amend(
  key: StoredKey,
  make: (was: () => unknown) => unknown,
  { naming, quiet }: Amending = {},
): boolean {
  const text = JSON.stringify(
    make(() => stored(key)),
    naming,
  ) as string | undefined
  if (text === undefined) forget(key)
  return text === undefined || keep(key, text, quiet)
}
let told = false
function lost(error: unknown) {
  if (told) return
  told = true
  sayNotice('Storage would take no more, so some of what this machine knows is not kept.')
  log('warn', `storage would take no more, so some of what this machine knows is not kept: ${String(error)}`)
}
export const tellRefused = (): void => whenRefused(lost)
export function heardElsewhere(
  keys: readonly string[] | ((key: string) => boolean),
  heard: (key: string | null) => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => undefined
  }
  const asked = typeof keys === 'function' ? keys : (key: string) => keys.includes(key)
  const hear = (event: StorageEvent) => {
    if (event.key === null || asked(event.key)) heard(event.key)
  }
  window.addEventListener('storage', hear)
  return () => window.removeEventListener('storage', hear)
}
export function forget(key: string): void {
  try {
    storage.removeItem(key)
  } catch {
    // Nothing to do and nobody to tell.
  }
}
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
export function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value.every((one) => typeof one === 'string') ? value : null
}
export const recordOf = <T>(value: unknown, check: (one: unknown) => one is T): Record<string, T> =>
  Object.fromEntries(Object.entries(asRecord(value)).filter((one): one is [string, T] => check(one[1])))
export const isString = (value: unknown): value is string => typeof value === 'string'
export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
