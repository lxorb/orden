import type { SpaceChange } from '../../../crate/src/api'

export interface InternalEntry {
  key: string | null
  made: number
  modified: number
  size: number
}
export interface Named {
  path: string
  entry: InternalEntry
}
export const idOf = (key: string | null): string | null => key?.replace(/~.*$/, '') ?? null
export function parentsOf(rel: string): string[] {
  const out: string[] = []
  for (let at = rel.lastIndexOf('/'); at > 0; at = rel.lastIndexOf('/', at - 1)) {
    out.push(rel.slice(0, at))
  }
  return out
}
const identity = ({ key, made }: InternalEntry) => idOf(key) ?? made
const byPath = (all: Iterable<Named>) => new Map([...all].map(({ path, entry }) => [path, entry]))
const inOrder = (all: ReadonlyMap<string, InternalEntry>) =>
  [...all].sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
export function changesBetween(before: Iterable<Named>, after: Iterable<Named>): SpaceChange[] {
  const was = byPath(before)
  const now = byPath(after)
  const gone = new Map<string, InternalEntry>()
  const wanted = new Map<string, InternalEntry>()
  const changes: SpaceChange[] = []
  const judge = (path: string) => {
    const there = was.get(path)
    const entry = now.get(path)
    const stays = there && entry && idOf(there.key) === idOf(entry.key)
    if (there && !stays) gone.set(path, there)
    else gone.delete(path)
    if (entry && !stays) wanted.set(path, entry)
    else wanted.delete(path)
  }
  for (const path of new Set([...was.keys(), ...now.keys()])) judge(path)
  const put = (path: string, entry: InternalEntry) => {
    was.set(path, entry)
    judge(path)
  }
  const taken = (top: string) => {
    const own = was.get(top)
    const under: [string, InternalEntry][] = own?.key
      ? [[top, own]]
      : [...was].filter(([path]) => path === top || path.startsWith(`${top}/`))
    for (const [path] of under) {
      was.delete(path)
      judge(path)
    }
    return under
  }
  const listed = (path: string, { key, size, modified: mtime }: InternalEntry) => ({
    path,
    dir: !key,
    size,
    mtime,
    id: idOf(key),
  })
  const come = (path: string, entry: InternalEntry) => {
    changes.push({ kind: 'created', ...listed(path, entry) })
    put(path, entry)
  }
  while (gone.size) {
    const names = new Map(
      inOrder(gone)
        .reverse()
        .map(([path, entry]) => [identity(entry), path]),
    )
    const next = inOrder(wanted).find(
      ([path, entry]) => names.has(identity(entry)) && ![path, ...parentsOf(path)].some((one) => gone.has(one)),
    )
    if (next) {
      const [to, entry] = next
      const from = names.get(identity(entry)) ?? ''
      for (const folder of parentsOf(to).reverse()) {
        const there = wanted.get(folder)
        if (there) come(folder, there)
      }
      changes.push({ kind: 'renamed', from, ...listed(to, entry) })
      for (const [path, one] of taken(from)) put(to + path.slice(from.length), one)
      continue
    }
    const inTheWay = inOrder(gone).find(([path]) => wanted.has(path))
    for (const [path, { key }] of inTheWay ? [inTheWay] : inOrder(gone)) {
      if (!gone.has(path)) continue
      changes.push({ kind: 'removed', path, dir: !key, id: idOf(key) })
      taken(path)
    }
  }
  for (const [path, entry] of inOrder(now)) {
    const there = was.get(path)
    if (!there) come(path, entry)
    else if (entry.modified !== there.modified || entry.size !== there.size)
      changes.push({ kind: 'modified', ...listed(path, entry) })
  }
  return changes
}
