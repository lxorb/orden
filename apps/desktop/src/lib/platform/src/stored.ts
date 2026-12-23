import { portProvided, sayNotice } from '@orden/contracts'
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
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export const stored = (key: string): unknown => parsed(storedText(key))
export function keep(key: string, value: string, quiet = false): boolean {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    if (!quiet) lost()
    return false
  }
}
interface Amending {
  naming?: (key: string, value: unknown) => unknown
  quiet?: boolean
}
export function amend(key: string, make: (was: () => unknown) => unknown, { naming, quiet }: Amending = {}): boolean {
  const text = JSON.stringify(
    make(() => stored(key)),
    naming,
  ) as string | undefined
  if (text === undefined) forget(key)
  return text === undefined || keep(key, text, quiet)
}
let told = false
function lost() {
  if (told) return
  told = portProvided('shell.notice')
  sayNotice('Storage would take no more, so some of what this machine knows is not kept.')
  log('warn', 'storage would take no more, so some of what this machine knows is not kept')
}
export function heardElsewhere(keys: readonly string[], heard: (key: string | null) => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => undefined
  }
  const hear = (event: StorageEvent) => {
    if (event.key === null || keys.includes(event.key)) heard(event.key)
  }
  window.addEventListener('storage', hear)
  return () => window.removeEventListener('storage', hear)
}
export function forget(key: string): void {
  try {
    localStorage.removeItem(key)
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
export function recordOf<T>(value: unknown, check: (one: unknown) => one is T): Record<string, T> {
  if (!isRecord(value)) return {}
  const out: Record<string, T> = {}
  for (const [key, one] of Object.entries(value)) {
    if (check(one)) out[key] = one
  }
  return out
}
export const isString = (value: unknown): value is string => typeof value === 'string'
export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
