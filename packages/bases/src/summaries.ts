import { msOf } from './dates'
import { compile, scopeFor } from './expr/compile'
import { mean, median, ofNumbers, stddev, sum } from './expr/numbers'
import { asDate, equal, extreme, settled, type Scope, type Val } from './expr/runtime'
import { held } from './plain'
import type { Context, Value } from './types'

type Values = readonly Val[]
const isEmpty = (value: Val) => value === null || value === '' || (Array.isArray(value) && value.length === 0)
const counting = (counts: (value: Val) => boolean) => (values: Values) => values.filter(counts).length
const datesIn = (values: Values) => values.map(asDate).filter((one) => one !== null)
const least = (values: readonly number[]) => values.reduce((low, one) => Math.min(low, one))
const most = (values: readonly number[]) => values.reduce((high, one) => Math.max(high, one))
const range = (values: readonly number[]) => (values.length ? most(values) - least(values) : null)
const SUMMARIES: Record<string, (values: Values, scope: Scope) => Val> = {
  Average: mean,
  Min: ofNumbers((all) => (all.length ? least(all) : null)),
  Max: ofNumbers((all) => (all.length ? most(all) : null)),
  Sum: sum,
  Range: (values, { context }) => {
    const numbers = ofNumbers(range)(values)
    const ms = numbers === null ? range(datesIn(values).map((day) => msOf(day, context.zone))) : null
    return ms === null ? numbers : { kind: 'duration', ms, months: 0 }
  },
  Median: median,
  Stddev: stddev,
  Earliest: (values, { context }) => extreme('min', datesIn(values), context.zone),
  Latest: (values, { context }) => extreme('max', datesIn(values), context.zone),
  Checked: counting((one) => one === true),
  Unchecked: counting((one) => one === false),
  Empty: counting(isEmpty),
  Filled: counting((one) => !isEmpty(one)),
  Unique: (values, scope) => {
    const seen: Val[] = []
    for (const one of values) if (!seen.some((other) => equal(other, one, scope))) seen.push(one)
    return seen.length
  },
}
export const DEFAULT_SUMMARIES = Object.keys(SUMMARIES)
export function summarize(name: string, values: Values, custom: Record<string, string>, context: Context): Value {
  const scope = scopeFor(null, context)
  const known = held(SUMMARIES, name)
  if (known) return settled(known(values, scope))
  const source = held(custom, name)
  if (source === undefined) return null
  try {
    return settled(compile(source)({ ...scope, locals: { values: [...values] } }))
  } catch {
    return null
  }
}
