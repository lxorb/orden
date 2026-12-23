export function optionalIn<T>(value: unknown, read: (one: unknown) => T | null): T | null | undefined {
  if (value === undefined || value === null) return null
  return read(value) ?? undefined
}
export function jsonOf(value: unknown): string | null {
  return value === null ? null : JSON.stringify(value)
}
