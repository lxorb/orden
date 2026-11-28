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
export interface Row {
  readonly name: string
  readonly is_dir: boolean
}
export function byDefault(one: Row, other: Row): number {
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
export function withoutName(listed: readonly string[], name: string): string[] | null {
  if (!listed.includes(name)) return null
  return listed.filter((one) => one !== name)
}
