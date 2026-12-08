import { Kept, region } from '../../platform/src/api'

const WEEK_STARTS = [1, 6, 0] as const
export type WeekStart = (typeof WEEK_STARTS)[number]
export const WEEK_CHOICES: readonly { start: WeekStart | null; label: string }[] = [
  { start: null, label: 'System' },
  { start: 1, label: 'Monday' },
  { start: 6, label: 'Saturday' },
  { start: 0, label: 'Sunday' },
]
export function weekStartOf(value: unknown): WeekStart | null | undefined {
  return value === null ? null : WEEK_STARTS.find((one) => one === value)
}
const kept = /* @__PURE__ */ new Kept<WeekStart | null>('orden:week-start', (saved) => weekStartOf(saved) ?? null)
export const weekChosen = (): WeekStart | null => kept.value
export function chooseWeekStart(start: WeekStart | null): void {
  if (start === kept.value) return
  kept.value = start
  kept.write()
}
export function weekStartIn(locale: string): number {
  try {
    const said = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    const first = said.getWeekInfo?.().firstDay ?? said.weekInfo?.firstDay
    return first === undefined ? 1 : first % 7
  } catch {
    return 1
  }
}
export const weekStart = (): number => kept.value ?? weekStartIn(region())
