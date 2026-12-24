import { account, api, type SignIn, turnedDown } from '../../accounts/src/api'
import { sync } from '../../sync-store/src/api'
import { asked, folderOf, invoke, joinPath, KEPT_HOME, nameOf, placed, Unanswered } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { protection } from '../../protect/src/api'
import type { TrashItem } from './trash.svelte'

async function spaceRoot(path: string): Promise<string> {
  const at = placed(path) ? path : joinPath(await invoke<string>('spaces_root'), path)
  const slashed = at.replace(/\\/g, '/')
  return nameOf(folderOf(slashed)) === KEPT_HOME ? joinPath(at, nameOf(slashed)) : at
}
async function outOfTrash({ ref }: TrashItem): Promise<string | null> {
  const back = await asked(() => invoke<string>('restore_trash', { id: ref }))
  if (back !== null) workspace.undone.forget(ref)
  return back
}
async function fileBack(item: TrashItem, kind: 'file' | 'folder'): Promise<void> {
  await workspace.puttingBack(item.from ?? '', kind, item.ref, async () => {
    const at = await outOfTrash(item)
    if (at === null) return null
    await workspace.loadSpaces()
    await workspace.fileCame(at, kind, item.ref)
    return at
  })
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
  const rootNow = () => workspace.spaces.find((one) => sync.remoteIdFor(one.root) === (note?.spaceId ?? ref))?.root
  const was = note?.path ?? ''
  let landed = was
  if (kind === 'space') {
    await api.restore(me, kind, ref)
    await account.loadSpaces()
  } else {
    const root = rootNow() ?? null
    await protection.returning(ref, root, joinPath(root ?? '', was), kind === 'folder' ? kind : 'file', async () => {
      const back = await api.restore(me, kind, ref).catch((error: unknown) => {
        if (turnedDown(error)) throw error
        throw new Unanswered('the account')
      })
      const put = (back?.note ?? back?.folder)?.path
      if (put) landed = put
      return joinPath(root ?? '', landed)
    })
  }
  const root = rootNow()
  if (root) await protection.unbury(ref, root, landed, was)
  sync.nudge()
}
