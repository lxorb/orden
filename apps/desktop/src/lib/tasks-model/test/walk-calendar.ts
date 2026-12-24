const DAY = 86_400_000
const MONTHS = 'January February March April May June July August September October November December'.split(' ')
const WEEKDAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
const at = (day: string) => new Date(`${day}T00:00:00Z`)
const plus = (day: string, days: number) => new Date(at(day).getTime() + days * DAY).toISOString().slice(0, 10)
const weekOf = (day: string) => Math.floor((at(day).getTime() / DAY + 3) / 7)
const monthOf = (day: string) => at(day).getUTCFullYear() * 12 + at(day).getUTCMonth()
const lengthOf = (day: string) =>
  new Date(Date.UTC(at(day).getUTCFullYear(), at(day).getUTCMonth() + 1, 0)).getUTCDate()
const daysApart = (from: string, to: string) => (at(to).getTime() - at(from).getTime()) / DAY

interface Said {
  every: number
  unit: 'day' | 'week' | 'month' | 'year'
  fits: (day: string, from: string) => boolean
  whenDone: boolean
  until: string
  times: number
}
function onDays(words: string): Said['fits'] | null {
  const dates = words.split(' and ').map((one) => (one === 'last' ? 31 : Number(/^(\d+)(st|nd|rd|th)$/.exec(one)?.[1])))
  if (dates.every(Boolean)) return (day) => dates.some((one) => Math.min(one, lengthOf(day)) === at(day).getUTCDate())
  const [, nth, name = ''] = /^(\d|last)\w* (\w+)$/.exec(words) ?? []
  if (!nth) return null
  return (day) => {
    const date = at(day).getUTCDate()
    const place = nth === 'last' ? date > lengthOf(day) - 7 : Math.ceil(date / 7) === Number(nth)
    return place && WEEKDAYS[at(day).getUTCDay()] === name
  }
}
function read(repeat: string): Said {
  const times = / for (\d+) time/.exec(repeat)?.[1]
  const whenDone = repeat.endsWith(' when done')
  const until = / until (\w+) (\d+), (\d+)/.exec(repeat)
  const rule = repeat.replace(/ (when done|for \d+ times?|until \w+ \d+, \d+)/g, '')
  const last = until
    ? `${String(until[3])}-${String(MONTHS.indexOf(until[1] ?? '') + 1).padStart(2, '0')}-${String(until[2]).padStart(2, '0')}`
    : '9999-12-31'
  const rest = { whenDone, until: last, times: times ? Number(times) : Infinity }
  const sameDay: Said['fits'] = (day, from) => Math.min(at(from).getUTCDate(), lengthOf(day)) === at(day).getUTCDate()
  if (rule === 'every weekday') {
    return { ...rest, every: 1, unit: 'week', fits: (day) => at(day).getUTCDay() % 6 !== 0 }
  }
  const counted = /^every (?:(\d+) )?(day|week|month|year)s?(?: on (?:the )?(.+))?$/.exec(rule)
  if (counted) {
    const [, every = '1', unit, on] = counted
    const said = { ...rest, every: Number(every), unit: unit as Said['unit'] }
    if (unit === 'day') return { ...said, fits: () => true }
    if (unit === 'week') {
      const days = on?.split(', ')
      return {
        ...said,
        fits: (day, from) => (days ?? [WEEKDAYS[at(from).getUTCDay()]]).includes(WEEKDAYS[at(day).getUTCDay()]),
      }
    }
    const fits = on === undefined ? sameDay : onDays(on)
    if (fits && unit === 'month') return { ...said, fits }
    if (unit === 'year' && on === undefined) {
      return { ...said, fits: (day, from) => at(day).getUTCMonth() === at(from).getUTCMonth() && sameDay(day, from) }
    }
  }
  const [, name = '', on = ''] = /^every (\w+) on the (.+)$/.exec(rule) ?? []
  const fits = onDays(on)
  if (!MONTHS.includes(name) || !fits) throw new Error(`the walk cannot read "${repeat}"`)
  return { ...rest, every: 1, unit: 'year', fits: (day) => MONTHS[at(day).getUTCMonth()] === name && fits(day, day) }
}
export interface Dated {
  repeat: string
  start: string | null
  deadline: string | null
}
export function movedOn({ repeat, start, deadline }: Dated, today: string): Omit<Dated, 'repeat'> | null {
  const { every, unit, fits, whenDone, until, times } = read(repeat)
  if (times <= 1) return null
  const dates = [deadline, start].filter((one) => one !== null)
  const own = dates.find((one) => one <= until && fits(one, one)) ?? dates[0] ?? today
  const from = whenDone ? today : own
  const periods = (day: string) => {
    if (unit === 'day') return daysApart(from, day)
    if (unit === 'week') return weekOf(day) - weekOf(from)
    const months = monthOf(day) - monthOf(from)
    return unit === 'month' ? months : Math.floor(monthOf(day) / 12) - Math.floor(monthOf(from) / 12)
  }
  for (
    let day = plus(from > today ? from : today, 1);
    day <= until && daysApart(from, day) < 1600;
    day = plus(day, 1)
  ) {
    if (periods(day) % every !== 0 || !fits(day, from)) continue
    const by = daysApart(own, day)
    const to = (one: string | null) => (one === null ? null : plus(one, by))
    return dates.length ? { start: to(start), deadline: to(deadline) } : { start: day, deadline: null }
  }
  return null
}
