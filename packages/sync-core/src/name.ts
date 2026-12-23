export const LONGEST_NAME = 255
export function isName(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > LONGEST_NAME) return false
  if (value === '.' || value === '..') return false
  return !value.includes('/') && !value.includes('\u0000')
}
