type Held = 'mod' | 'ctrl' | 'meta' | 'alt' | 'shift'
const HELD: readonly (readonly [RegExp, Held])[] = [
  [/^mod$/i, 'mod'],
  [/^(cmd|meta|m)$/i, 'meta'],
  [/^(ctrl|control|c)$/i, 'ctrl'],
  [/^(alt|option|a)$/i, 'alt'],
  [/^(shift|s)$/i, 'shift'],
]
const DOUBLED = /^\s*(mod|ctrl|meta|alt|shift)\s+\1\s*$/i
const NAMED = /^[A-Z][A-Za-z0-9]*$/
const PRINTED = /^(?:\P{Cc}|[^\s\p{Cc}!-~]{1,4})$/u
const LONGEST_KEY = 40
const MOST_KEYS = 400
export const COMMAND_ID = /^(?=.{1,64}$)[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/
export const APP_KEY = 'default'
export const isPrinted = (key: string): boolean => PRINTED.test(key)
export const doubledKey = (text: string): string | null => DOUBLED.exec(text)?.[1]?.toLowerCase() ?? null
export function keyParts(text: string): { held: Held[]; key: string } | null {
  const parts = text.split(/-(?!$)/)
  const key = parts.pop()
  const held = parts.flatMap((part) => HELD.find(([named]) => named.test(part))?.[1] ?? [])
  return key && held.length === parts.length ? { held, key } : null
}
export function isKey(text: string): boolean {
  if (text.length > LONGEST_KEY) return false
  const key = keyParts(text)?.key ?? ''
  return isPrinted(key) || NAMED.test(key) || doubledKey(text) !== null
}
export function keysIn(value: object): Record<string, string | null> {
  const fits = Object.entries(value).filter((one): one is [string, string | null] => {
    const [id, key] = one as [string, unknown]
    return COMMAND_ID.test(id) && (key === null || (typeof key === 'string' && (key === APP_KEY || isKey(key))))
  })
  return Object.fromEntries(fits.slice(0, MOST_KEYS))
}
