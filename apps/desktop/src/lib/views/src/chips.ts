import { onClock, type Value, isDate, isDuration, isLink } from '@orden/bases'
import { localNumber, shownName } from '../../platform/src/api'
import { dayWords } from '@orden/editor/task-days'

function minutesText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${localNumber(rest)}m`
  return rest ? `${localNumber(hours)}h ${localNumber(rest)}m` : `${localNumber(hours)}h`
}
export function valueText(value: Value, today: string): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') return localNumber(value)
  if (typeof value === 'boolean') return value ? '✓' : ''
  if (Array.isArray(value))
    return value
      .map((one) => valueText(one, today))
      .filter(Boolean)
      .join(', ')
  if (isDate(value)) {
    const here = onClock(value)
    return dayWords(here.iso, today, here.time?.slice(0, 5))
  }
  if (isDuration(value)) return minutesText(Math.round(value.ms / 60_000))
  if (isLink(value)) return value.display ?? shownName(value.target.split('/').pop() ?? value.target)
  if ('kind' in value && 'name' in value && typeof value.name === 'string') return value.name
  if ('kind' in value && 'src' in value && typeof value.src === 'string') return value.src
  return ''
}
const TONES = ['danger red 1', 'warning orange 2', 'yellow 3', 'success green 4', 'info cyan 5', 'purple 6']
const COLOURS = new Map(
  TONES.flatMap((names, at) => names.split(' ').map((name) => [name, `var(--canvas-${at + 1})`] as const)),
)
export const toneColour = (tone = ''): string | null => COLOURS.get(tone) ?? null
