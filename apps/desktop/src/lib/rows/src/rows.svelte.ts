import { protection } from '../../protect/src/api'
import type { Row } from '@orden/bases'
import { untrack } from 'svelte'
import { links } from '../../link-index/src/api'
import type { SpaceLinks } from '@orden/scan/note'
import { invoke, inTime, isVault, breathe, readDisk, readText } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type OwnChange, RowsStore } from './store'

const store = new RowsStore({
  scan: (root) => invoke<SpaceLinks>('scan_links', { root }).catch(() => null),
  read: readText,
  open: () => ({
    root: links.rootOf(),
    scanned: () => links.scanned(),
    notes: () => links.held(),
  }),
  breathe,
  now: () => Date.now(),
  stamp: async (path) => {
    const read = await readDisk('file_stamp', { path })
    return read.kind === 'there' ? { mtime: read.value.modified, ctime: read.value.created ?? 0 } : null
  },
  vault: isVault,
  meta: (root, path) => workspace.itemMeta.itemsOf(root)[path] ?? null,
  list: () => false,
})
links.hearSaves((path, content, by) => store.saved(path, content, by))
workspace.itemMeta.hear((path) => store.described(path))
links.hearIndexed((root, scans) => store.indexed(root, scans))
workspace.fileOps.follow((op) => store.follow(op))
$effect.root(() => {
  $effect(() => {
    const spaces = workspace.shownSpaces.map(({ root, name }) => ({ root, name }))
    untrack(() => store.spacesAre(spaces))
  })
})
const READ_AT_MOST = 8000
export const rows = {
  of: (root?: string): readonly Row[] => store.of(root),
  shown: (root?: string): readonly Row[] =>
    protection.any ? store.openOf(root, (path) => protection.locked(path)) : store.of(root),
  at: (path: string): readonly Row[] => store.at(path),
  watchOwn: (listener: (change: OwnChange) => void): void => store.watchOwn(listener),
  settled: (listener: () => void): (() => void) => store.settled(listener),
  get ready(): boolean {
    return store.ready
  },
  whenRead: (): Promise<void> => store.whenRead(),
  readSoon: (): Promise<boolean> => inTime(store.whenRead(), READ_AT_MOST),
}
