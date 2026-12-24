import { pad } from '@orden/markdown/days'
import { OPENS_MARKUP } from '@orden/markdown/words'
import { tried } from '../../platform/src/api'

const LITERAL = new RegExp(`\\\\(?!\\\\*${OPENS_MARKUP.source})|[[\\]]`, 'g')
export const linkWords = (text: string): string => text.replace(LITERAL, (one) => `\\${one}`)
const MARKS: Record<string, string> = { '%': '%25', '#': '%23', ' ': '%20', '(': '%28', ')': '%29', '^': '%5E' }
export const linkPath = (path: string): string => path.replace(/[%# ()^]/g, (one) => MARKS[one] ?? one)
export const decoded = (target: string): string => tried(() => decodeURIComponent(target)) ?? target
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
export const monthOf = (name = ''): number => MONTHS.findIndex((one) => one.toLowerCase() === name.toLowerCase()) + 1
export function clockTime(said: string, minute = '00', half = ''): string | null {
  const hour = Number(said)
  const later = /pm/i.test(half) && hour < 12 ? 12 : /am/i.test(half) && hour === 12 ? -12 : 0
  return hour + later > 23 || Number(minute) > 59 ? null : `${pad(hour + later)}:${minute}`
}
