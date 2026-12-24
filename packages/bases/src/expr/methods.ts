import { formatDate, msOf, onClock, relative } from '../dates'
import { BasesError } from '../errors'
import { held } from '../plain'
import type { DateValue, LinkValue, Row, ValueRecord } from '../types'
import { mean, median, stddev, sum } from './numbers'
import { readPattern, spend, spendText } from './pattern'
import {
  equal,
  extreme,
  fileOf,
  isDate,
  isLink,
  isObject,
  kindOf,
  linkTo,
  nowOf,
  plainTarget,
  pointsAt,
  Ref,
  type Scope,
  sorted,
  text,
  textsOf,
  truthy,
  type Val,
} from './runtime'

type Arg = (locals?: Record<string, Val>) => Val
export type Args = readonly Arg[]
type Methods<T> = Record<string, (on: T, args: Args, scope: Scope) => Val>
export const all = (args: Args) => args.map((arg) => arg())
export const first = (args: Args): Val => args[0]?.() ?? null
const words = (args: Args) => text(first(args))
function numberFor(method: string, value: Val): number {
  if (typeof value !== 'number') throw new BasesError(`${method}() takes a number`)
  return value
}
function bounds(args: Args): [number, number | undefined] {
  const [start = null, end = null] = all(args)
  return [numberFor('slice', start ?? 0), end === null ? undefined : numberFor('slice', end)]
}
function stepOf(method: string, [step]: Args): Arg {
  if (!step) throw new BasesError(`${method}() takes an expression`)
  return step
}

const tagKey = (tag: string) => tag.replace(/^#/, '').toLowerCase()
function hasTag(tags: readonly string[], args: Args): boolean {
  const keys = tags.map(tagKey)
  return all(args).some((one) => {
    const key = tagKey(text(one))
    return keys.some((tag) => tag === key || tag.startsWith(`${key}/`))
  })
}
function linksTo(row: Row, other: Val, scope: Scope): boolean {
  const file = fileOf(other, scope)
  if (file) return row.file.links.some((link) => pointsAt(link, file.path, row, scope.context))
  const target = isLink(other) ? other.target : other
  if (typeof target !== 'string') return false
  const wanted = plainTarget(target)
  return row.file.links.some((link) => plainTarget(link) === wanted)
}
const ANY: Methods<Val> = {
  isTruthy: truthy,
  isType: (on, args) => kindOf(on) === words(args).toLowerCase(),
  toString: text,
}
const FILE: Methods<Row> = {
  asLink: ({ file }, args) => linkTo(file.path, first(args), true),
  hasLink: (row, args, scope) => linksTo(row, first(args), scope),
  hasProperty: ({ note }, args) => Object.hasOwn(note, words(args)),
  hasTag: ({ file }, args) => hasTag(file.tags, args),
  inFolder: ({ file }, args) => {
    const folder = words(args).replace(/^\/+|\/+$/g, '')
    return folder === '' || file.folder === folder || file.folder.startsWith(`${folder}/`)
  },
}
const TASK: Methods<Row> = { hasTag: ({ task }, args) => hasTag(task?.tags ?? [], args) }
const STRING: Methods<string> = {
  contains: (on, args) => on.includes(words(args)),
  containsAll: (on, args) =>
    all(args)
      .map(text)
      .every((one) => on.includes(one)),
  containsAny: (on, args) =>
    all(args)
      .map(text)
      .some((one) => on.includes(one)),
  startsWith: (on, args) => on.startsWith(words(args)),
  endsWith: (on, args) => on.endsWith(words(args)),
  isEmpty: (on) => on === '',
  lower: (on) => on.toLowerCase(),
  upper: (on) => on.toUpperCase(),
  title: (on) => on.replace(/(^|\s)(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase()),
  trim: (on) => on.trim(),
  reverse: (on) => Array.from(on).reverse().join(''),
  repeat: (on, args) => {
    const times = Math.max(0, numberFor('repeat', first(args)))
    spendText(on.length * times)
    return on.repeat(times)
  },
  slice: (on, args) => on.slice(...bounds(args)),
  replace: (on, args) => {
    const [pattern = null, replacement = null] = all(args)
    const by = text(replacement)
    spendText(on.length * by.length)
    if (!(pattern instanceof RegExp)) return on.replaceAll(text(pattern), () => by)
    return readPattern(pattern, on, () => on.replace(new RegExp(pattern), by))
  },
  split: (on, args) => {
    const [by = null, limit = null] = all(args)
    const parts = by instanceof RegExp ? readPattern(by, on, () => on.split(by)) : on.split(text(by))
    spend(parts.length)
    return limit === null ? parts : parts.slice(0, numberFor('split', limit))
  },
}
const NUMBER: Methods<number> = {
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  round: (on, args) => {
    const scale = 10 ** (args.length ? numberFor('round', first(args)) : 0)
    return Math.round(on * scale) / scale
  },
  toFixed: (on, args) => on.toFixed(numberFor('toFixed', first(args) ?? 0)),
  isEmpty: () => false,
}
function flattened(list: readonly Val[], out: Val[] = []): Val[] {
  spend(list.length)
  for (const one of list) {
    if (Array.isArray(one)) flattened(one, out)
    else out.push(one)
  }
  return out
}
const LIST: Methods<readonly Val[]> = {
  contains: (on, args, scope) => {
    const wanted = first(args)
    return on.some((one) => equal(one, wanted, scope))
  },
  containsAll: (on, args, scope) => all(args).every((wanted) => on.some((one) => equal(one, wanted, scope))),
  containsAny: (on, args, scope) => all(args).some((wanted) => on.some((one) => equal(one, wanted, scope))),
  isEmpty: (on) => on.length === 0,
  filter: (on, args) => {
    const keep = stepOf('filter', args)
    return on.filter((value, index) => truthy(keep({ value, index })))
  },
  map: (on, args) => {
    const each = stepOf('map', args)
    return on.map((value, index) => each({ value, index }))
  },
  reduce: (on, args) => {
    const step = stepOf('reduce', args)
    return on.reduce<Val>((acc, value, index) => step({ value, index, acc }), args[1]?.() ?? null)
  },
  flat: (on) => flattened(on),
  join: (on, args) => {
    const by = text(first(args) ?? ',')
    spendText(by.length * on.length)
    return textsOf(on).join(by)
  },
  reverse: (on) => [...on].reverse(),
  sort: (on, _, { context }) => sorted(on, context.zone),
  unique: (on, _, scope) => {
    spend((on.length * on.length) / 64)
    return on.filter((one, at) => on.findIndex((other) => equal(one, other, scope)) === at)
  },
  slice: (on, args) => on.slice(...bounds(args)),
  sum,
  mean,
  average: mean,
  median,
  stddev,
  min: (on, _, { context }) => extreme('min', on, context.zone),
  max: (on, _, { context }) => extreme('max', on, context.zone),
}
const DATE: Methods<DateValue> = {
  date: ({ iso }) => ({ kind: 'date', iso }),
  format: (on, args) => formatDate(on, text(first(args) ?? 'YYYY-MM-DD')),
  time: (on) => formatDate(on, 'HH:mm:ss'),
  relative: (on, _, { context }) => relative(msOf(on), msOf(nowOf(context))),
  isEmpty: () => false,
}
const LINK: Methods<LinkValue> = {
  asFile: (on, _, scope) => {
    const row = fileOf(on, scope)
    return row && new Ref('file', row)
  },
  linksTo: (on, args, scope) => {
    const row = fileOf(on, scope)
    return row !== null && linksTo(row, first(args), scope)
  },
}
const OBJECT: Methods<ValueRecord> = {
  isEmpty: (on) => Object.keys(on).length === 0,
  keys: (on) => Object.keys(on),
  values: (on) => Object.values(on),
}
const PATTERN: Methods<RegExp> = {
  matches: (on, args) => {
    const value = words(args)
    return readPattern(on, value, () => new RegExp(on.source, on.flags.replace('g', '')).test(value))
  },
}
const BOOLEAN: Methods<boolean> = { isEmpty: () => false }

export function callMethod(on: Val, name: string, args: Args, scope: Scope): Val {
  const from = <T>(methods: Methods<T>, one: T): Val | undefined => held(methods, name)?.(one, args, scope)
  const inText = (one: string) => {
    spend(1)
    spendText(one.length)
    return from(STRING, one)
  }
  const own = (): Val | undefined => {
    if (on === null) return name === 'isEmpty' ? true : null
    if (on instanceof RegExp) return from(PATTERN, on)
    if (on instanceof Ref) {
      if (on.of === 'note') return from(OBJECT, on.row.note)
      return from(on.of === 'task' ? TASK : FILE, on.row)
    }
    if (typeof on === 'string') return inText(on)
    if (typeof on === 'number') return from(NUMBER, on)
    if (typeof on === 'boolean') return from(BOOLEAN, on)
    if (Array.isArray(on)) {
      spend(1 + on.length)
      return from(LIST, on)
    }
    if (isDate(on)) return from(DATE, onClock(on, scope.context.zone))
    if (isLink(on)) return held(LINK, name) ? from(LINK, on) : inText(on.target)
    return isObject(on) ? from(OBJECT, on) : undefined
  }
  const value = from(ANY, on) ?? own()
  if (value === undefined) throw new BasesError(`${kindOf(on)} has no ${name}()`)
  return value
}
