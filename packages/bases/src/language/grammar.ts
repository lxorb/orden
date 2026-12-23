import type { Named } from '../day-names'
import type { Rule } from '../recurrence'

export interface Grammar {
  lang: string
  today: readonly string[]
  tomorrow: readonly string[]
  dayAfter: readonly (readonly string[])[]
  yesterday: readonly string[]
  weekdays: Named<number>
  shortDays: ReadonlySet<string>
  context: ReadonlySet<string>
  months: Named<number>
  next: ReadonlySet<string>
  coming: ReadonlySet<string>
  week: ReadonlySet<string>
  month: ReadonlySet<string>
  year: ReadonlySet<string>
  endOfMonth: readonly (readonly string[])[]
  weekend: readonly (readonly string[])[]
  within: ReadonlySet<string>
  units: Named<Rule['unit']>
  numbers: Named<number>
  dayWords: ReadonlySet<string>
  deadlineWords: ReadonlySet<string>
  timeWords: ReadonlySet<string>
  meridiem: Named<'am' | 'pm'>
  oclock: ReadonlySet<string>
  times: Named<string>
  partsOfDay: Named<string>
  every: ReadonlySet<string>
  everyDone: ReadonlySet<string>
  other: ReadonlySet<string>
  last: ReadonlySet<string>
  rules: Named<string>
  ofTheMonth: readonly (readonly string[])[]
  starting: ReadonlySet<string>
  until: ReadonlySet<string>
  workdays: ReadonlySet<string>
  weekends: ReadonlySet<string>
  ordinal: RegExp
  ordinals: Named<number>
  articles: ReadonlySet<string>
  monthFirst: boolean
}
