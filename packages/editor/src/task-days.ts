import { dayNumber } from '@orden/markdown/days'

const languageOf = () => (typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined)
const momentOf = (iso: string, time = '00:00') => {
  const [year = 1970, month = 1, day = 1] = iso.split('-').map(Number)
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return new Date(year, month - 1, day, hours, minutes)
}
const said = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(languageOf(), options).format(momentOf(iso))
export const timeWords = (time: string): string =>
  new Intl.DateTimeFormat(languageOf(), { hour: 'numeric', minute: '2-digit' }).format(momentOf('2000-01-01', time))
export function dayWords(iso: string, today: string, time?: string): string {
  const ahead = dayNumber(iso) - dayNumber(today)
  let day: string
  if (ahead === 0) day = 'Today'
  else if (ahead === 1) day = 'Tomorrow'
  else if (ahead === -1) day = 'Yesterday'
  else if (ahead > 1 && ahead < 7) day = said(iso, { weekday: 'short' })
  else if (iso.slice(0, 4) === today.slice(0, 4)) day = said(iso, { day: 'numeric', month: 'short' })
  else day = said(iso, { day: 'numeric', month: 'short', year: 'numeric' })
  return time ? `${day} ${timeWords(time)}` : day
}
