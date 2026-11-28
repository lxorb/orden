import { dayOf } from '../../platform/src/api'

const two = (part: number) => String(part).padStart(2, '0')
export function noteId(at: Date = new Date()): string {
  return `${dayOf(at).replaceAll('-', '')}${two(at.getHours())}${two(at.getMinutes())}`
}
