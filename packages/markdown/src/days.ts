const DAY = 86_400_000
export function civil(iso: string): { year: number; month: number; day: number } | null {
  const [, year = 0, month = 0, day = 0] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) ?? []).map(Number)
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month) ? { year, month, day } : null
}
export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()
export const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
export const isoOf = (year: number, month: number, day: number): string => `${pad(year, 4)}-${pad(month)}-${pad(day)}`
export const isoAt = (utc: Date): string => isoOf(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate())
const dayNumbers = new Map<string, number>()
const MOST_DAYS = 20_000
export function dayNumber(iso: string): number {
  const known = dayNumbers.get(iso)
  if (known !== undefined) return known
  const parts = civil(iso)
  const days = parts ? Date.UTC(parts.year, parts.month - 1, parts.day) / DAY : NaN
  if (dayNumbers.size >= MOST_DAYS) dayNumbers.clear()
  dayNumbers.set(iso, days)
  return days
}
export const fromDayNumber = (days: number): string => isoAt(new Date(days * DAY))
export const addDays = (iso: string, days: number): string => fromDayNumber(dayNumber(iso) + days)
export function addMonths(iso: string, months: number): string {
  const parts = civil(iso)
  if (!parts) return iso
  const index = parts.year * 12 + parts.month - 1 + months
  const year = Math.floor(index / 12)
  const month = index - year * 12 + 1
  return isoOf(year, month, Math.min(parts.day, daysInMonth(year, month)))
}
export const weekday = (iso: string): number => (((dayNumber(iso) + 4) % 7) + 7) % 7
export const todayOf = (now: Date = new Date()): string => isoOf(now.getFullYear(), now.getMonth() + 1, now.getDate())
