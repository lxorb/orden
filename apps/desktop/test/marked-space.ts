import type { ItemMeta, MetaPatch } from '@orden/sync-core'
import { keptAway } from '../src/lib/away/src/api'
import { FileActions } from '../src/lib/file-undo/src/api'
import type { HoldsNotes as Holds } from '../src/lib/workspace/src/note-text'
import type { MarksNotes } from '../src/lib/workspace/src/setext'
import { disk } from './machine'

export type HoldsNotes = Holds & MarksNotes
export const SPACE = '/space'
export const signedOut = () => false
export const signedIn = () => true
export const marked: Record<string, MetaPatch>[] = []
export function space(
  notes: Record<string, string>,
  items: Record<string, ItemMeta> = {},
  describes = true,
): HoldsNotes {
  for (const [path, text] of Object.entries(notes)) disk.files.set(path, text)
  return {
    itemMeta: {
      describes: () => describes,
      fromEngine: () => Promise.resolve(),
      itemsOf: () => items,
      setMany: (_: string, patches: Record<string, MetaPatch>) => {
        marked.push(patches)
      },
    },
    activeSpace: { id: 's', name: 'Space', root: SPACE },
    notes: Object.keys(notes).map((path) => ({ path })),
    documents: [],
    documentAt: () => null,
    undone: new FileActions(),
    tags: [],
    loadTree: () => Promise.resolve(),
    persist: () => undefined,
  } as unknown as HoldsNotes
}
export function nothingMarked() {
  keptAway.clear()
  disk.reset()
  marked.length = 0
}
