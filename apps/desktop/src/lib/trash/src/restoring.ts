import { account, api, type SignIn } from '../../accounts/src/api'
import { sync } from '../../sync-store/src/api'
import { asked, folderOf, invoke, joinPath, KEPT_HOME, nameOf } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { protection } from '../../protect/src/api'
import type { TrashItem } from './trash.svelte'

async function spaceRoot(path: string): Promise<string> {
  const placed = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
  const at = placed ? path : joinPath(await invoke<string>('spaces_root'), path)
  const slashed = at.replace(/\\/g, '/')
  return nameOf(folderOf(slashed)) === KEPT_HOME ? joinPath(at, nameOf(slashed)) : at
}
async function outOfTrash({ ref }: TrashItem): Promise<string | null> {
  const back = await asked(() => invoke<string>('restore_trash', { id: ref }))
  if (back !== null) workspace.undone.forget(ref)
  return back
}
async function fileBack(item: TrashItem, kind: 'file' | 'folder'): Promise<void> {
  await workspace.puttingBack(item.from ?? '', kind, async () => {
    const at = await outOfTrash(item)
    if (at === null) return
    await workspace.loadSpaces()
    await workspace.fileCame(at, kind, undefined, item.ref)
  })
  await workspace.loadTree()
}
export async function restored(item: TrashItem, me: SignIn | null): Promise<void> {
  if (item.source === 'device') {
    if (item.kind !== 'space') {
      await fileBack(item, item.kind === 'folder' ? 'folder' : 'file')
      return
    }
    const back = await outOfTrash(item)
    if (back === null) return
    const at = await spaceRoot(back)
    if (item.from === undefined) await workspace.loadSpaces()
    else await workspace.spaceCameBack(await spaceRoot(item.from), at)
    await workspace.loadTree()
    await protection.unbury(item.ref, at, '')
    return
  }
  if (!me) return
  const was = item.note?.path ?? ''
  let landed = was
  if (item.kind === 'space') {
    await api.restoreSpace(me, item.ref)
    await account.loadSpaces()
  } else if (item.kind === 'folder') {
    landed = (await api.restoreFolder(me, item.ref)).folder.path || was
  } else {
    landed = (await api.restoreNote(me, item.ref)).note.path || was
  }
  const spaceId = item.note?.spaceId ?? item.ref
  const space = workspace.spaces.find((one) => sync.remoteIdFor(one.root) === spaceId)
  if (space) await protection.unbury(item.ref, space.root, landed, was)
  sync.nudge()
}
