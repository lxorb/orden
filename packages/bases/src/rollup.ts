import { bare, isNoteProperty } from './plain'

export const ROLLUPS = [
  'count',
  'filled',
  'unique',
  'sum',
  'average',
  'median',
  'min',
  'max',
  'range',
  'checked',
  'percent',
] as const
export type Rollup = (typeof ROLLUPS)[number]
export interface RollupSpec {
  relation: string
  property?: string
  calc: Rollup
}
const MEMBER = String.raw`(?:\.([A-Za-z_]\w*)|\[("(?:[^"\\]|\\.)*")\])`
const PROPERTIES = String.raw`value\.asFile\(\)\.properties${MEMBER}`
const SOURCE = new RegExp(`^(note|formula)${MEMBER}$`)
const SHAPE = new RegExp(String.raw`^list\((note|formula)${MEMBER}\)(?:\.map\(${PROPERTIES}\))?`)
const REVERSE = new RegExp(String.raw`^file\.backlinks\.filter\(list\(${PROPERTIES}\)\.contains\(file\)\)$`)
export const member = (object: string, key: string): string =>
  /^[A-Za-z_]\w*$/.test(key) ? `${object}.${key}` : `${object}[${JSON.stringify(key)}]`
const named = (plain: string | undefined, quoted: string | undefined): string | undefined =>
  plain ?? (quoted === undefined ? undefined : String(JSON.parse(quoted)))
export function propertySource(column: string): string {
  if (column.startsWith('formula.')) return member('formula', column.slice(8))
  return isNoteProperty(column) ? member('note', bare(column)) : column
}
export function columnIn(source: string): string {
  const [, object, plain, quoted] = SOURCE.exec(source) ?? []
  return object ? `${object}.${named(plain, quoted) ?? ''}` : source
}
export function rollupFormula({ relation, property, calc }: RollupSpec): string {
  const notes = `list(${propertySource(relation)})`
  if (calc === 'count' || property === undefined) return `${notes}.length`
  const values = `${notes}.map(${member('value.asFile().properties', property)})`
  const numbers = `${values}.filter(value.isType("number"))`
  const present = `${values}.filter(value != null && value != "")`
  const checked = `${values}.filter(value == true).length`
  const total = `${numbers}.reduce(acc + value, 0)`
  const least = `${present}.sort()[0]`
  const most = `${present}.sort().reverse()[0]`
  const median = `${numbers}.sort()[((${numbers}.length - 1) / 2).floor()] + ${numbers}.sort()[(${numbers}.length / 2).floor()]`
  return {
    filled: `${present}.length`,
    unique: `${present}.unique().length`,
    sum: total,
    average: `if(${numbers}.length, ${total} / ${numbers}.length, null)`,
    median: `if(${numbers}.length, (${median}) / 2, null)`,
    min: least,
    max: most,
    range: `${most} - ${least}`,
    checked,
    percent: `if(${values}.length, ${checked} / ${values}.length, 0)`,
  }[calc]
}
export function readRollup(formula: string): RollupSpec | null {
  const found = SHAPE.exec(formula.replace(/^if\(/, '').trim())
  if (!found) return null
  const relation = `${found[1]}.${named(found[2], found[3]) ?? ''}`
  const property = named(found[4], found[5])
  const specs = ROLLUPS.map((calc): RollupSpec => ({ relation, ...(property !== undefined && { property }), calc }))
  return specs.find((spec) => rollupFormula(spec) === formula.trim()) ?? null
}
export function reverseFormula(property: string): string {
  return `file.backlinks.filter(list(${member('value.asFile().properties', bare(property))}).contains(file))`
}
export function readReverse(formula: string): string | null {
  const found = REVERSE.exec(formula.trim())
  return found && (named(found[1], found[2]) ?? null)
}
