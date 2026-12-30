import { account, api, type SignIn } from '../../accounts/src/api'
import { sync } from '../../sync-store/src/api'
import { asked, folderOf, invoke, joinPath, KEPT_HOME, nameOf, placed, relativeTo } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { protection } from '../../protect/src/api'
import { heard } from './heard'
import type { TrashItem } from './trash.svelte'

async function spaceRoot(path: string): Promise<string> {
  const at = placed(path) ? path : joinPath(await invoke('spaces_root'), path)
  const slashed = at.replace(/\\/g, '/')
  return nameOf(folderOf(slashed)) === KEPT_HOME ? joinPath(at, nameOf(slashed)) : at
}
async function outOfTrash({ ref }: TrashItem): Promise<string | null> {
  const back = await asked(async () => {
    const at = await invoke('restore_trash', { id: ref })
    if (at === null) throw new Error('nothing to restore')
    return at
  })
  if (back !== null) workspace.undone.forget(ref)
  return back
}
async function fileBack(item: TrashItem, kind: 'file' | 'folder'): Promise<void> {
  const back = async () => {
    const at = await outOfTrash(item)
    if (at === null) return null
    await workspace.loadSpaces()
    await workspace.fileCame(at, kind, item.ref)
    return at
  }
  await workspace.undone.inTurn(() => workspace.puttingBack(item.from ?? '', kind, item.ref, back))
  await workspace.loadTree()
}
export async function restored(item: TrashItem, me: SignIn | null): Promise<void> {
  if (item.source === 'device') {
    if (item.kind !== 'space') {
      await fileBack(item, item.kind === 'folder' ? 'folder' : 'file')
      return
    }
    const from = item.from === undefined ? null : await spaceRoot(item.from)
    const at = await protection.returning(item.ref, from, from ?? '', 'folder', async () => {
      const back = await outOfTrash(item)
      if (back === null) return null
      const root = await spaceRoot(back)
      await protection.unbury(item.ref, root, '')
      return root
    })
    if (at === null) return
    await workspace.spaceCameBack(from ?? at, at, item.ref)
    await workspace.loadTree()
    return
  }
  if (!me) return
  const { note, kind, ref } = item
  const space = note?.spaceId ?? ref
  const rootNow = () => workspace.spaces.find((one) => sync.remoteIdFor(one.root) === space)?.root
  const was = note?.path ?? ''
  let landed = was
  if (kind === 'space') {
    await heard(api.restore(me, kind, ref))
    await account.loadSpaces()
  } else {
    const root = rootNow() ?? null
    await protection.returning(ref, root, joinPath(root ?? '', was), kind === 'folder' ? kind : 'file', async (to) => {
      const back = await heard(api.restore(me, kind, ref))
      landed = back ? ((back.note ?? back.folder)?.path ?? was) : relativeTo(root ?? '', to)
      return joinPath(root ?? '', landed)
    })
  }
  const root = rootNow()
  if (root) await protection.unbury(ref, root, landed, was)
  sync.nudge({ space })
}
