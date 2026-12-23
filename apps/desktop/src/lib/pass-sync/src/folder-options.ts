import type { Folder } from '@orden/pass/types'

interface PlacedFolder extends Folder {
  depth: number
}
export function foldersInOrder(folders: readonly Folder[]): PlacedFolder[] {
  const known = new Set(folders.map((one) => one.id))
  const under = (parent: string | null, depth: number): PlacedFolder[] =>
    folders
      .filter((one) => (one.parent !== null && known.has(one.parent) ? one.parent : null) === parent)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .flatMap((one) => [{ ...one, depth }, ...under(one.id, depth + 1)])
  return under(null, 0)
}
