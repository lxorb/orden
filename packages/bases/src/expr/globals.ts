import { msOf, readDate } from '../dates'
import { BasesError } from '../errors'
import { held } from '../plain'
import { type Args, first } from './methods'
import { spendText } from './pattern'
import {
  extreme,
  fileOf,
  fileRow,
  isDate,
  isDuration,
  isLink,
  linkTo,
  nowOf,
  readDuration,
  Ref,
  Rendered,
  type Scope,
  text,
  truthy,
  type Val,
} from './runtime'

const ESCAPED = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
])
const targetOf = (value: Val): string =>
  fileRow(value)?.file.path ??
  (isLink(value)
    ? value.target
    : text(value)
        .replace(/^!?\[\[|\]\]$/g, '')
        .replace(/\|.*$/, ''))
function read(args: Args): Val {
  const value = first(args)
  if (typeof value === 'string') spendText(value.length)
  return value
}
const TABLE: Record<string, (args: Args, scope: Scope) => Val> = {
  if: (args) => args[truthy(first(args)) ? 1 : 2]?.() ?? null,
  now: (_, { context }) => nowOf(context),
  today: (_, { context }) => ({ kind: 'date', iso: context.today }),
  date: (args) => {
    const value = read(args)
    return value === null || isDate(value) ? value : readDate(text(value))
  },
  duration: (args) => {
    const value = read(args)
    const span = isDuration(value) ? value : readDuration(text(value))
    if (!span) throw new BasesError(`"${text(value)}" is not a duration`)
    return span
  },
  number: (args, { context }) => {
    const value = read(args)
    if (typeof value === 'number' || typeof value === 'boolean') return Number(value)
    if (isDate(value)) return msOf(value, context.zone)
    if (isDuration(value)) return value.ms
    const words = text(value).trim()
    if (words === '' || Number.isNaN(Number(words))) throw new BasesError(`"${text(value)}" is not a number`)
    return Number(words)
  },
  list: (args) => {
    const value = read(args)
    return Array.isArray(value) ? value : value === null ? [] : [value]
  },
  link: (args) => linkTo(targetOf(read(args)), args[1]?.()),
  file: (args, scope) => {
    const value = read(args)
    if (value instanceof Ref && value.of === 'file') return value
    const row = fileOf(isLink(value) ? value : targetOf(value), scope)
    return row && new Ref('file', row)
  },
  image: (args) => new Rendered({ kind: 'image', src: targetOf(read(args)) }),
  icon: (args) => new Rendered({ kind: 'icon', name: text(read(args)) }),
  html: (args) => new Rendered({ kind: 'html', html: text(read(args)) }),
  escapeHTML: (args) => text(read(args)).replace(/[&<>"']/g, (char) => ESCAPED.get(char) ?? char),
  max: (args, { context }) =>
    extreme(
      'max',
      args.map((arg) => arg()),
      context.zone,
    ),
  min: (args, { context }) =>
    extreme(
      'min',
      args.map((arg) => arg()),
      context.zone,
    ),
  random: (_, { context }) => (context.random ?? Math.random)(),
}
export const GLOBALS = new Set(Object.keys(TABLE))
export const globalNamed = (name: string) => held(TABLE, name)
