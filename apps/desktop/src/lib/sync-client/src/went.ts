import { kindOfName } from '@orden/sync-core'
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
function wentTo(
  lost: readonly Stood[],
  found: readonly Stood[],
  lostFolder: (path: string) => boolean,
  foundFolder: (path: string) => boolean,
): Went[] {
  const now = once(found, (one) => one.hash)
  const files: Went[] = []
  const folders = new Map<string, Went>()
  for (const [hash, { path: from }] of once(lost, (one) => one.hash)) {
    const to = now.get(hash)?.path
    if (to === undefined) continue
    const file: Went = { from, to }
    let top = file
    while (nameOf(top.from) === nameOf(top.to) && lostFolder(folderOf(top.from)) && foundFolder(folderOf(top.to)))
      top = { from: folderOf(top.from), to: folderOf(top.to) }
    files.push(file)
    if (top !== file) folders.set(`${top.from}\u0000${top.to}`, top)
  }
  const whole = once([...once([...folders.values()], (one) => one.from).values()], (one) => one.to)
  return [...[...whole.values()].sort((a, b) => a.from.length - b.from.length), ...files]
}
export async function wentAway(
  core: Core,
  space: SpaceState,
  unseen: readonly EntryRow[],
  strangers: ReadonlyMap<string, { dir: boolean }>,
): Promise<Went[]> {
  const kinds = new Set(unseen.map((one) => one.kind))
  const found: Stood[] = []
  for (const [path, { dir }] of strangers) {
    const kind = kindOfName(path)
    if (dir || !kinds.has(kind)) continue
    const full = space.full(path)
    if (!holdsDocument(kind)) {
      const hash = (await space.disk.sizeOf(full)) ? await space.disk.hashOf(full) : null
      if (hash) found.push({ path, hash: `${kind} ${hash}` })
      continue
    }
    const seen = await space.disk.look(full)
    if (seen.kind !== 'text' || !seen.text.trim()) continue
    found.push({ path, hash: `${kind} ${await core.world.digest(unixLines(seen.text))}` })
  }
  const lost = unseen.flatMap(({ kind, local_path: path, written_hash: hash }) =>
    kind !== 'folder' && hash ? [{ path, hash: `${kind} ${hash}` }] : [],
  )
  const folders = (ones: readonly string[]) => {
    const keys = new Set(ones.map((path) => space.key(path)))
    return (path: string) => keys.has(space.key(path))
  }
  return wentTo(
    lost,
    found,
    folders(unseen.flatMap((one) => (one.kind === 'folder' ? [one.local_path] : []))),
    folders([...strangers].flatMap(([path, { dir }]) => (dir ? [path] : []))),
  )
}
