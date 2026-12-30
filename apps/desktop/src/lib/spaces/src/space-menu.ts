import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import UserPen from 'lucide/dist/esm/icons/user-pen.mjs'
import { onceLoaded, pressLoaded, settingsWindow, unawaited } from '@orden/contracts'
import { DIVIDER, type MenuEntry, trim } from '../../ui-kit/src/api'
import { canTrustAgain, isShared, roleOf, trustAgain } from '../../sharing/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { deleteSpace, spaceArchiving } from './api'

const nicknames = onceLoaded(() => import('../../accounts-ui/src/api'))
async function moveSpace(id: string, beforeId: string | null) {
  if (!(await workspace.moveSpace(id, beforeId))) return
  const { sync } = await import('../../sync-store/src/api')
  unawaited(sync.pushSpaceOrder())
}
function neighbour(space: Space, by: -1 | 1): Space | null {
  const shown = workspace.shownSpaces
  const at = shown.findIndex((one) => one.id === space.id)
  const next = at < 0 ? undefined : shown[at + by]
  return next && workspace.sharedRoot(next.root) === workspace.sharedRoot(space.root) ? next : null
}
const canNudge = (space: Space, by: -1 | 1): boolean => roleOf(space.root) === 'owner' && neighbour(space, by) !== null
async function nudgeSpace(space: Space, by: -1 | 1) {
  const next = neighbour(space, by)
  if (!next) return
  await (by === -1 ? moveSpace(space.id, next.id) : moveSpace(next.id, space.id))
}
export function spaceMenu(space: Space, leave: () => void): MenuEntry[] {
  const theirs = roleOf(space.root) !== 'owner'
  const after = (run: () => unknown) => () => {
    leave()
    void run()
  }
  const row = (offered: boolean, label: string, icon: typeof Archive, run: () => void): MenuEntry[] =>
    offered ? [{ label, icon, run }] : []
  const away = workspace.shownSpaces.length > 1 && !workspace.archivedSpaces.has(space.root)
  const archive = after(() => pressLoaded(spaceArchiving).then((one) => one.archiveSpace(space)))
  const nickname = after(() => pressLoaded(nicknames).then((one) => one.nameHere(space)))
  const settings = after(() => settingsWindow().show('space', space.root))
  const trust = after(() => trustAgain(space))
  return trim([
    ...row(true, 'Settings', Settings, settings),
    ...row(canTrustAgain(space), 'Trust this space again', ShieldCheck, trust),
    ...row(theirs || isShared(space.root), 'Nickname', UserPen, nickname),
    DIVIDER,
    ...row(canNudge(space, -1), 'Move up', ArrowUp, () => void nudgeSpace(space, -1)),
    ...row(canNudge(space, 1), 'Move down', ArrowDown, () => void nudgeSpace(space, 1)),
    DIVIDER,
    ...row(away, 'Archive', Archive, archive),
    {
      label: theirs ? 'Leave space' : 'Delete space',
      icon: theirs ? LogOut : Trash2,
      danger: true,
      run: after(() => deleteSpace(space)),
    },
  ])
}
