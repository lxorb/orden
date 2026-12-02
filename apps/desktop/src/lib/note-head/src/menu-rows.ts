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
import { portOf } from '@orden/contracts'
import { COVER_KEY } from '@orden/markdown/cover'
import { showUpdates } from '../../history/src/api'
import { links } from '../../link-index/src/api'
import { pageLock } from '../../page-lock/src/api'
import { isMarkdownPath } from '../../platform/src/api'
import { canWriteAt, LOCK_MARK, protectEntries } from '../../sharing/src/api'
import { noteCovers, workspace } from '../../workspace/src/api'
import { lockKeeping, unlockKeeping } from './focus-back'

export interface Row {
  id: string
  icon: IconNode
  label: string
  checked?: boolean
  toggles?: boolean
  run: () => void
}
const PROTECT_ICONS: Record<string, IconNode> = {
  protect: Shield,
  lock: KeyRound,
  agents: Bot,
  unprotect: ShieldOff,
}
export function noteHeadRows(
  path: string,
  kind: string,
  at: { paneId: string; typed: boolean },
  done: (run: () => void) => () => void,
): Row[] {
  const writes = canWriteAt(path)
  const held = pageLock.state(path)
  const archived = held === 'archived'
  const out: Row[] = [{ id: 'history', icon: History, label: 'Version history', run: done(() => showUpdates()) }]
  if (kind === 'note' && isMarkdownPath(path) && writes && !archived) {
    const covered = links.coverOf(path) !== null || workspace.itemMeta.valueOf(path, COVER_KEY) !== null
    out.push({
      id: 'cover',
      icon: ImageIcon,
      label: covered ? 'Change cover' : 'Set cover',
      run: done(() => void noteCovers().then((one) => one.chooseCover(path))),
    })
    if (covered) {
      out.push({
        id: 'uncover',
        icon: ImageOff,
        label: 'Remove cover',
        run: done(() => void noteCovers().then((one) => one.removeCover(path))),
      })
    }
  }
  if (held === 'locked') {
    out.push({
      id: 'page-lock',
      icon: LOCK_MARK,
      label: 'Unlock page',
      run: () => void unlockKeeping(path, at.paneId, { now: false }),
    })
  } else if (pageLock.lockable(path)) {
    out.push({ id: 'page-lock', icon: LockOpen, label: 'Lock page', run: () => lockKeeping(path, at.typed) })
  }
  const archiving = portOf('archive')
  if (writes && archiving.ok) {
    out.push(
      archived
        ? {
            id: 'unarchive',
            icon: ArchiveRestore,
            label: 'Unarchive',
            run: done(() => void archiving.value.unarchive(path)),
          }
        : { id: 'archive', icon: Archive, label: 'Archive', run: done(() => void archiving.value.archive([path])) },
    )
  }
  for (const entry of protectEntries(path)) {
    if (entry.id === 'lock-all') continue
    const toggles = entry.id === 'agents'
    out.push({
      id: `protect-${entry.id}`,
      icon: PROTECT_ICONS[entry.id] ?? Shield,
      label: entry.id === 'lock' ? 'Lock with password' : entry.label,
      ...(toggles ? { toggles, checked: entry.checked === true } : {}),
      run: toggles ? entry.run : done(entry.run),
    })
  }
  return out
}
