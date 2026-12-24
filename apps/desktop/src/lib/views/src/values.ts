import { isDate, onClock, type Value } from '@orden/bases'

export function dayIn(value: Value | undefined): string | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  return isDate(value) ? onClock(value).iso : null
}
