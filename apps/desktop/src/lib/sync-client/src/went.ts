import { kindOfName } from '@orden/sync-core'
import type { Listed } from '@orden/contracts'
import type { Core } from './core'
import { holdsDocument, unixLines } from './kinds'
import { folderOf, nameOf, type SpaceState } from './places'
import type { EntryRow } from './store'

interface Went {
  from: string
  to: string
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
export async function wentAway(
  core: Core,
  space: SpaceState,
  unseen: readonly EntryRow[],
  strangers: ReadonlyMap<string, Listed>,
): Promise<{ went: Went[]; unsure: string[] }> {
  const gone = unseen.filter((one) => one.kind !== 'folder')
  const kinds = new Set(gone.map((one) => one.kind))
  const sizes = new Set(gone.map((one) => one.size))
  const found: Stood[] = []
  const unread: { path: string; kind: string; size: number }[] = []
  for (const [path, { dir, size }] of strangers) {
    const kind = kindOfName(path)
    if (dir || !kinds.has(kind)) continue
    const full = space.full(path)
    if (!holdsDocument(kind)) {
      if (!size || !(sizes.has(size) || sizes.has(null))) continue
      const hash = await space.disk.hashOf(full)
      if (hash) found.push({ path, hash: `${kind} ${hash}` })
      else unread.push({ path, kind, size })
      continue
    }
    const seen = await space.disk.look(full)
    if (seen.kind === 'unread') unread.push({ path, kind, size })
    if (seen.kind !== 'text' || !seen.text.trim()) continue
    found.push({ path, hash: `${kind} ${await core.world.digest(unixLines(seen.text))}` })
  }
  const lost = gone.flatMap(({ kind, local_path: path, written_hash: hash }) =>
    hash ? [{ path, hash: `${kind} ${hash}` }] : [],
  )
  const now = once(found, (one) => one.hash)
  const files = new Map<string, string>()
  for (const [hash, { path }] of once(lost, (one) => one.hash)) {
    const to = now.get(hash)?.path
    if (to !== undefined) files.set(path, to)
  }
  const here = new Map([...strangers].map(([path, { dir }]) => [space.key(path), dir]))
  const away = new Set(unseen.flatMap((one) => (one.kind === 'folder' ? [space.key(one.local_path)] : [])))
  const wholeFolder = ({ from, to }: Went) => {
    const inside = gone.filter((one) => one.local_path.startsWith(`${from}/`))
    const along = inside.filter(
      ({ local_path: path }) =>
        here.get(space.key(`${to}${path.slice(from.length)}`)) === false || files.get(path)?.startsWith(`${to}/`),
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
  const left = gone.filter((one) => !files.has(one.local_path))
  const unsure = unread.flatMap(({ path, kind, size }) => {
    const maybe = left.filter((one) => one.kind === kind && (one.size ?? size) === size)
    return maybe.length ? [path, ...maybe.map((one) => one.local_path)] : []
  })
  return { went, unsure }
}
