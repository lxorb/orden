import { protection } from '../../protect/src/api'
import type { Row } from '@orden/bases'
import { untrack } from 'svelte'
import { links } from '../../link-index/src/api'
import { inTime, breathe } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type OwnChange, RowsStore } from './store'

const store = new RowsStore({
  read: (root) => links.readOf(root),
  notes: (root) => links.notesIn(root),
  breathe,
  meta: (root, path) => workspace.itemMeta.itemsOf(root)[path] ?? null,
})
links.hearShown((root) => store.shown(root))
links.hearOwn((root, note, was, cause) => store.changedHere(root, note, was, cause))
links.hearMoves((from, to, own, folder) => store.moving(from, to, own, folder))
workspace.itemMeta.hear((path) => store.described(path))
$effect.root(() => {
  $effect(() => {
    const spaces = workspace.shownSpaces.map(({ root, name }) => ({ root, name }))
    untrack(() => store.spacesAre(spaces))
  })
})
const READ_AT_MOST = 8000
export const rows = {
  of: (root: string): readonly Row[] => store.of(root),
  shown: (root: string): readonly Row[] =>
    protection.any ? store.openOf(root, (path) => protection.locked(path)) : store.of(root),
  at: (path: string): Row | undefined => store.at(path),
  watchOwn: (listener: (change: OwnChange) => void): void => store.watchOwn(listener),
  settled: (listener: () => void): (() => void) => store.settled(listener),
  get ready(): boolean {
    return store.ready
  },
  whenRead: (): Promise<void> => store.whenRead(),
  readSoon: (): Promise<boolean> => inTime(store.whenRead(), READ_AT_MOST),
}
