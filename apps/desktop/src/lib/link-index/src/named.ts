import { foldName } from '@orden/markdown/links'
import { nameOf, pathKeyAs } from '../../platform/src/api'

interface FilesNamed {
  whole: ReadonlyMap<string, readonly string[]>
  last: ReadonlyMap<string, readonly string[]>
  keyed: ReadonlyMap<string, readonly string[]>
}
const byFiles = new WeakMap<readonly string[], FilesNamed>()
export function grouped<Item>(items: readonly Item[], keysOf: (item: Item) => Iterable<string>): Map<string, Item[]> {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    for (const key of keysOf(item)) {
      const held = groups.get(key)
      if (held) held.push(item)
      else groups.set(key, [item])
    }
  }
  return groups
}
export function filesByName(files: readonly string[]): FilesNamed {
  const known = byFiles.get(files)
  if (known) return known
  const named = {
    whole: grouped(files, (path) => [foldName(path)]),
    last: grouped(files, (path) => [foldName(nameOf(path))]),
    keyed: grouped(files, (path) => [pathKeyAs(path, true)]),
  }
  byFiles.set(files, named)
  return named
}
