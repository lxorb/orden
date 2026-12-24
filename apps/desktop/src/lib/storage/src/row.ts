export interface Row {
  readonly text: string | null
  readonly at: number
}
export type Rows = ReadonlyMap<string, Row>
type Get = (name: string) => string | null
const COUNT = 'orden-count:'
const TOGETHER = 'orden-together:'
export const NEVER: Row = { text: null, at: 0 }
export const isOurs = (name: string): boolean => name.startsWith(COUNT) || name.startsWith(TOGETHER)
export const keysCounted = (names: readonly string[]): string[] =>
  names.filter((name) => name.startsWith(COUNT)).map((name) => name.slice(COUNT.length))
export const groupsIn = (names: readonly string[]): string[] =>
  names.filter((name) => name.startsWith(TOGETHER)).map((name) => name.slice(TOGETHER.length))
export const rowIn = (get: Get, key: string): Row => ({ text: get(key), at: Number(get(COUNT + key)) || NEVER.at })
export function next(get: Get, texts: ReadonlyMap<string, string | null>): Rows {
  const at = [...texts.keys()].reduce((most, key) => Math.max(most, rowIn(get, key).at), NEVER.at) + 1
  return new Map([...texts].map(([key, text]) => [key, { text, at }]))
}
export interface Owed {
  readonly row: Row
  readonly whence: 'said' | 'found'
}
export function lands({ row, whence }: Owed, there: Row): Row {
  if (there.at < row.at) return row
  return whence === 'found' ? there : { ...row, at: there.at + 1 }
}
type Texts = readonly (readonly [name: string, text: string | null])[]
export const counted = (key: string, { at }: Row): Texts => [[COUNT + key, String(at)]]
const setsOne = ([key, row]: readonly [string, Row]): Texts =>
  row.text === null ? [[key, null], ...counted(key, row)] : [...counted(key, row), [key, row.text]]
export function sets(rows: Rows, whole: string): Texts {
  const each = [...rows].flatMap(setsOne)
  return rows.size > 1 ? [[TOGETHER + whole, JSON.stringify([...rows])], ...each] : each
}
export const settles = (whole: string): Texts => [[TOGETHER + whole, null]]
const puts = (there: Row, here: Row): boolean =>
  there.at > here.at || (there.at === here.at && there.text !== here.text)
export function putsBack(names: readonly string[], get: Get, table: Rows): Texts {
  const together = groupsIn(names).flatMap((whole) => JSON.parse(get(TOGETHER + whole) ?? '[]') as [string, Row][])
  const newest = new Map<string, Row>()
  for (const [key, row] of [...table, ...together]) if (row.at > (newest.get(key) ?? NEVER).at) newest.set(key, row)
  return [...newest].filter(([key, row]) => puts(row, rowIn(get, key))).flatMap(setsOne)
}
