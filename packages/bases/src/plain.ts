export type Plain = Record<string, unknown>
export const isPlain = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
export const held = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined
export const word = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined
export const readsAsNumber = (words: string): boolean =>
  Number.isFinite(Number(words)) && String(Number(words)) === words
export const mapped = <T, U>(
  record: Readonly<Record<string, T>>,
  change: (value: T, key: string) => U,
): Record<string, U> => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value, key)]))
export const plainAt = (value: unknown): Plain => (isPlain(value) ? value : {})
export const wordsAt = (value: unknown): Record<string, string> => mapped(plainAt(value), (one) => word(one) ?? '')
export const escaped = (words: string): string => words.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
export const rest = (value: Plain, known: readonly string[]): Plain =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !known.includes(key)))
export const present = (entries: readonly [string, unknown][]): Plain =>
  Object.fromEntries(
    entries.filter(([, value]) => {
      if (value === undefined) return false
      if (isPlain(value)) return Object.keys(value).length > 0
      if (Array.isArray(value)) return value.length > 0
      return true
    }),
  )
export const bare = (property: string): string => (property.startsWith('note.') ? property.slice(5) : property)
export const isNoteProperty = (property: string): boolean => !/^(file|formula|task|this|button)\./.test(property)
