import { quietly } from '../../platform/src/api'
import { portOf } from '@orden/contracts'
import { readWebFile } from '@orden/scan/shortcut'
import { account, api } from '../../accounts/src/api'
import { canWriteAt, canWriteIn } from '../../sharing/src/api'
import { sync } from '../../sync-store/src/api'
import { prompt } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

export const LOCKED_KEY = 'locked'
export type PageState = 'locked' | 'archived' | null
const KINDS: readonly [RegExp, string][] = [
  [/\.(md|markdown|mdown|mkd)$/i, 'note'],
  [/\.pages$/i, 'notebook'],
  [/\.canvas$/i, 'canvas'],
  [/\.(url|webloc)$/i, 'page'],
]
const kindOf = (path: string): string | null => KINDS.find(([ending]) => ending.test(path))?.[1] ?? null
function state(path: string | null | undefined): PageState {
  if (!path || kindOf(path) === null) return null
  if (workspace.keepsArchived(path)) return 'archived'
  return workspace.itemMeta.valueOf(path, LOCKED_KEY) === 'true' ? 'locked' : null
}
function told(path: string, kind: 'locked' | 'unlocked') {
  const { me } = account
  const id = sync.tracked(path)?.id
  if (me && id) void api.tellNoteActivity(me, id, kind).catch(quietly)
}
async function unlock(path: string, how: { ask?: boolean } = {}): Promise<boolean> {
  const now = state(path)
  if (now === null) return true
  if (how.ask) {
    const undo = now === 'archived' ? 'Unarchive' : 'Unlock'
    const sure = await prompt.confirm('names', { title: `${undo} this ${kindOf(path) ?? 'note'}?`, confirmLabel: undo })
    if (!sure) return false
  }
  if (now === 'archived') {
    const archive = portOf('archive')
    if (!archive.ok) return false
    await archive.value.unarchive(path)
    return true
  }
  workspace.itemMeta.set(path, { [LOCKED_KEY]: null })
  told(path, 'unlocked')
  return true
}
export const pageLock = {
  state,
  lockable: (path: string | null | undefined): boolean =>
    !!path && kindOf(path) !== null && state(path) !== 'archived' && canWriteAt(path),
  lock(path: string): void {
    if (state(path) !== null || !pageLock.lockable(path)) return
    workspace.itemMeta.set(path, { [LOCKED_KEY]: 'true' })
    told(path, 'locked')
  },
  unlock,
  editable: (
    note: { path: string | null; shared: string | null; reads?: boolean; waits?: string | null } | null | undefined,
  ): boolean => !note?.waits && canWriteIn(note) && state(note?.path) === null,
  strayed(tab: { kind: string; path: string | null; address?: string | undefined; doc: string }): boolean {
    if (tab.kind !== 'web' || !tab.path || !tab.address || state(tab.path) === null) return false
    const saved = readWebFile(tab.path, tab.doc)?.url
    return !!saved && saved !== tab.address
  },
}
