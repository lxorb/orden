import { isRecord } from '../../platform/src/api'

export type Said = Record<string, unknown>
export const list = (value: unknown): Said[] => (Array.isArray(value) ? value.filter(isRecord) : [])
export const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
export const oneLine = (value: unknown): string => (text(value) ?? '').replace(/\s+/g, ' ')
export function parsedJson(words: string): unknown {
  try {
    return JSON.parse(words) as unknown
  } catch {
    return undefined
  }
}
export const written = (value: unknown): string => (typeof value === 'string' ? value : '')
type Given<T> = { [K in keyof T]?: NonNullable<T[K]> }
export const given = <T extends object>(fields: T): Given<T> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => Boolean(value))) as Given<T>
