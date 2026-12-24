import type { IconNode } from 'lucide'
import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
import History from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
import ImageIcon from 'lucide/dist/esm/icons/image.mjs'
import ImageOff from 'lucide/dist/esm/icons/image-off.mjs'
import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
import Shield from 'lucide/dist/esm/icons/shield.mjs'
import ShieldOff from 'lucide/dist/esm/icons/shield-off.mjs'
import Bot from 'lucide/dist/esm/icons/bot.mjs'
import { portOf, pressLoaded } from '@orden/contracts'
import { COVER_KEY } from '@orden/markdown/cover'
import { showUpdates } from '../../history/src/api'
import { links } from '../../link-index/src/api'
import { pageLock } from '../../page-lock/src/api'
import { isMarkdownPath } from '../../platform/src/api'
import { protectEntries } from '../../protect-ui/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { LOCK_MARK } from '../../ui-kit/src/api'
import { noteCovers, workspace } from '../../workspace/src/api'
import { lockKeeping } from './focus-back'

export interface Row {
  id: string
  icon: IconNode
  label: string
  checked?: boolean
  run: () => void
}
const PROTECT_ICONS: Record<string, IconNode> = { lock: KeyRound, agents: Bot, unprotect: ShieldOff }
export function noteHeadRows(path: string, kind: string, typed: boolean, done: (run: () => void) => () => void): Row[] {
  const writes = canWriteAt(path)
  const held = pageLock.state(path)
  const archiving = portOf('archive')
  const out: Row[] = []
  const row = (id: string, icon: IconNode, label: string, run: () => void) =>
    out.push({ id, icon, label, run: done(run) })
  row('history', History, 'Version history', () => showUpdates())
  if (kind === 'note' && isMarkdownPath(path) && writes && held !== 'archived') {
    const covered = links.coverOf(path) !== null || workspace.itemMeta.valueOf(path, COVER_KEY) !== null
    const cover = (act: 'chooseCover' | 'removeCover') => () =>
      void pressLoaded(noteCovers).then((one) => one[act](path))
    row('cover', ImageIcon, covered ? 'Change cover' : 'Set cover', cover('chooseCover'))
    if (covered) row('uncover', ImageOff, 'Remove cover', cover('removeCover'))
  }
  if (held === 'locked')
    out.push({ id: 'page-lock', icon: LOCK_MARK, label: 'Unlock page', run: () => void pageLock.unlock(path) })
  else if (pageLock.lockable(path))
    out.push({ id: 'page-lock', icon: LockOpen, label: 'Lock page', run: () => lockKeeping(path, typed) })
  if (writes && archiving.ok) {
    const { value } = archiving
    if (held === 'archived') row('unarchive', ArchiveRestore, 'Unarchive', () => void value.unarchive(path))
    else row('archive', Archive, 'Archive', () => void value.archive([path]))
  }
  for (const { id, label, checked, run } of protectEntries(path)) {
    const icon = PROTECT_ICONS[id] ?? Shield
    if (checked === undefined) row(`protect-${id}`, icon, label, run)
    else out.push({ id: `protect-${id}`, icon, label, checked, run })
  }
  return out
}
