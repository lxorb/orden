import { kindOfName } from '@orden/sync-core'
import type { Listed } from '@orden/contracts'
import type { Core } from './core'
import { holdsDocument, unixLines } from './kinds'
import { folderOf, joined, nameOf, rerooted, type SpaceState } from './places'
import type { EntryRow } from './store'

export interface Went {
  from: string
  to: string
}
export interface Goer extends Went {
  entry: EntryRow
}
export function inOrder(space: SpaceState, goers: readonly Goer[]): Goer[] {
  const waits = goers.filter(({ to }) => space.heldAt(to))
  const aside = ({ entry: { id, kind }, to }: Goer) => joined(folderOf(to), `.${id}.${kind === 'note' ? 'md' : kind}`)
  return [
    ...waits.map((one) => ({ ...one, to: aside(one) })),
    ...goers.filter(({ to }) => !space.heldAt(to)),
    ...waits.map((one) => ({ ...one, from: aside(one) })),
  ]
}
interface Stood {
  path: string
  hash: string
}
function once<T>(ones: readonly T[], of: (one: T) => string): Map<string, T> {
  const seen = new Set<string>()
  const out = new Map<string, T>()
  for (const one of ones) {
    const key = of(one)
    if (seen.has(key)) out.delete(key)
    else out.set(key, one)
    seen.add(key)
  }
  return out
}
const saidBy = ({ kind, written_hash: hash }: EntryRow) => (hash ? `${kind} ${hash}` : '')
const sizesOf = (entries: Iterable<EntryRow>) => new Set([...entries].map((one) => one.size))
type Sizes = ReturnType<typeof sizesOf>
async function saidAt(core: Core, space: SpaceState, path: string, size: number, sizes: Sizes): Promise<string | null> {
  const kind = kindOfName(path)
  if (!holdsDocument(kind)) {
    if (!size || (!sizes.has(size) && !sizes.has(null))) return ''
    const hash = await space.disk.hashOf(space.full(path))
    return hash && `${kind} ${hash}`
  }
  const seen = await space.disk.look(space.full(path))
  if (seen.kind !== 'text') return null
  return seen.text.trim() ? `${kind} ${await core.world.digest(unixLines(seen.text))}` : ''
}
export async function displaced(core: Core, space: SpaceState, told: ReadonlyMap<string, number>): Promise<boolean> {
  const held = [...space.entries.values()].filter((one) => one.local_path && one.written_hash)
  const [sizes, had] = [sizesOf(held), new Set(held.map(saidBy))]
  for (const [path, size] of held.length ? told : []) {
    const said = await saidAt(core, space, path, size, sizes)
    const alike = said && had.delete(said) ? held.filter((one) => saidBy(one) === said) : []
    for (const one of alike) if ((await saidAt(core, space, one.local_path, size, sizes)) !== said) return true
  }
  return false
}
export async function wentAway(
  core: Core,
  space: SpaceState,
  unseen: readonly EntryRow[],
  strangers: ReadonlyMap<string, Listed>,
  changed: ReadonlyMap<string, Listed>,
): Promise<{ went: Went[]; unknown: string[] }> {
  const out = new Set([...unseen, ...[...changed.keys()].flatMap((path) => space.heldAt(path) ?? [])])
  const kinds = new Set([...out].map((one) => one.kind))
  const sizes = sizesOf(out)
  const found: Stood[] = []
  const unknown: string[] = []
  for (const [path, { dir, size }] of [...strangers, ...changed]) {
    if (dir || !kinds.has(kindOfName(path))) continue
    const holder = changed.has(path) ? space.heldAt(path) : null
    const hash = await saidAt(core, space, path, size, sizes)
    if (holder && (hash === null || hash === saidBy(holder))) out.delete(holder)
    else if (hash === null) unknown.push(path)
    else if (hash) found.push({ path, hash })
  }
  const gone = [...out].filter((one) => one.kind !== 'folder')
  const now = once(found, (one) => one.hash)
  const files = new Map<string, string>()
  for (const [hash, { local_path: path }] of once(gone, saidBy)) {
    const to = now.get(hash)?.path
    if (to !== undefined) files.set(path, to)
  }
  const here = new Map([...strangers].map(([path, { dir }]) => [space.key(path), dir]))
  const away = new Set(unseen.flatMap((one) => (one.kind === 'folder' ? [space.key(one.local_path)] : [])))
  const wholeFolder = ({ from, to }: Went) => {
    const inside = gone.filter((one) => one.local_path.startsWith(`${from}/`))
    const along = inside.filter(
      ({ local_path: path }) =>
        here.get(space.key(rerooted(path, from, to))) === false || files.get(path)?.startsWith(`${to}/`),
    )
    const held = [...strangers].filter(([path, { dir }]) => !dir && path.startsWith(`${to}/`))
    return along.length * 2 > Math.max(inside.length, held.length)
  }
  const folders = new Map<string, Went>()
  for (let [from, to] of files) {
    while (nameOf(from) === nameOf(to)) {
      from = folderOf(from)
      to = folderOf(to)
      if (!away.has(space.key(from)) || !here.get(space.key(to))) break
      folders.set(`${from}\u0000${to}`, { from, to })
    }
  }
  const whole = [...folders.values()].filter(wholeFolder)
  const alone = once([...once(whole, (one) => one.from).values()], (one) => one.to)
  const went = [
    ...[...alone.values()].sort((a, b) => a.from.length - b.from.length),
    ...[...files].map(([from, to]) => ({ from, to })),
  ]
  return { went, unknown }
}
