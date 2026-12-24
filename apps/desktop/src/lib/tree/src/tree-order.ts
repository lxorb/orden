import type { Entry } from '@orden/contracts'

type Shown = Pick<Entry, 'name' | 'is_dir'>
const READING = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const EXACTLY = new Intl.Collator(undefined, { numeric: true })
export function byName(one: string, other: string): number {
  const said = READING.compare(one, other)
  if (said !== 0) return said
  const exact = EXACTLY.compare(one, other)
  if (exact !== 0) return exact
  return one < other ? -1 : one > other ? 1 : 0
}
interface Row {
  readonly name: string
  readonly is_dir: boolean
}
function byDefault(one: Row, other: Row): number {
  if (one.is_dir !== other.is_dir) return one.is_dir ? -1 : 1
  return byName(one.name, other.name)
}
function placesIn(listed: readonly string[]): Map<string, number> {
  const at = new Map<string, number>()
  for (const [index, name] of listed.entries()) if (!at.has(name)) at.set(name, index)
  return at
}
export function ordered<T extends Shown>(children: readonly T[], listed: readonly string[]): T[] {
  const at = placesIn(listed)
  const place = (entry: Shown) => at.get(entry.name) ?? Infinity
  return [...children].sort((one, other) => place(one) - place(other) || byDefault(one, other))
}
export const shownNames = (children: readonly Shown[], listed: readonly string[]): string[] =>
  ordered(children, listed).map((one) => one.name)
export function orderedTree(tree: Entry, listOf: (folder: string) => readonly string[]): Entry {
  const here = ordered(tree.children, listOf(tree.path))
  const children = here.map((child) => (child.is_dir ? orderedTree(child, listOf) : child))
  const same = children.length === tree.children.length && children.every((child, at) => child === tree.children[at])
  return same ? tree : { ...tree, children }
}
export function renamedIn(listed: readonly string[], from: string, to: string): string[] | null {
  if (!listed.includes(from)) return null
  const out: string[] = []
  for (const name of listed) {
    const now = name === from ? to : name
    if (!out.includes(now)) out.push(now)
  }
  return out
}
function sortedFrom(rows: readonly Row[], at: number): boolean {
  for (let index = at + 1; index < rows.length; index++) {
    const before = rows[index - 1]
    const row = rows[index]
    if (before && row && byDefault(before, row) > 0) return false
  }
  return true
}
export function trimmed(children: readonly Entry[], names: readonly string[]): string[] {
  const of = new Map(children.map((one) => [one.name, one]))
  const rows = names.map((name) => of.get(name) ?? { name, is_dir: false })
  let at = rows.length
  while (at > 0 && sortedFrom(rows, at - 1)) at -= 1
  return names.slice(0, at)
}
export function movedTo(names: readonly string[], moving: readonly string[], at: number): string[] {
  const going = names.filter((name) => moving.includes(name))
  if (!going.length) return [...names]
  const kept = names.filter((name) => !going.includes(name))
  const before = names.slice(0, Math.max(0, at)).filter((name) => !going.includes(name)).length
  return [...kept.slice(0, before), ...going, ...kept.slice(before)]
}
export function stepped(names: readonly string[], name: string, by: number): string[] | null {
  const at = names.indexOf(name)
  if (at < 0) return null
  if (at + by < 0 || at + by >= names.length) return null
  return movedTo(names, [name], by < 0 ? at + by : at + by + 1)
}
export function placedBeside(
  children: readonly Entry[],
  listed: readonly string[],
  moving: readonly string[],
  target: string,
  after: boolean,
): string[] {
  const displayed = shownNames(children, listed)
  const at = displayed.indexOf(target)
  if (at < 0) return trimmed(children, displayed)
  return trimmed(children, movedTo(displayed, moving, after ? at + 1 : at))
}
