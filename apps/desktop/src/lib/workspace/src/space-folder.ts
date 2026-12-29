import { account } from '../../accounts/src/api'
import { askedOf, homeOf, keepHomes, leftBy } from '../../left-spaces/src/api'
import { invoke, nameOf } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { type HoldsSpaces, leavesList, livesAt, refused } from './space-changes'
import type { Space } from './workspace.svelte'

export async function chooseFolder(ws: HoldsSpaces, space: Space): Promise<void> {
  const { id, name, root, removed } = space
  const from = await (await import('@tauri-apps/plugin-dialog')).open({ directory: true })
  if (typeof from !== 'string') return
  const held = ws.heldSpaces.filter((one) => one.id !== id).map((one) => nameOf(one.root))
  const chosen = await invoke('space_from', { name: nameOf(root), held, from }).catch(refused)
  if (!chosen) return
  await livesAt(ws, space, { name, path: chosen.path })
  const who = account.accountId
  if (who && removed) keepHomes(who, [{ root: chosen.path, spaceId: removed }])
  await sync.folderChosen(chosen.path)
  await (ws.activeSpaceId === id ? ws.loadTree() : ws.showSpace(id))
}
export async function removeSpace(ws: HoldsSpaces, space: Space): Promise<void> {
  const { id, root } = space
  const who = account.accountId ?? leftBy(root)
  const removed = sync.remoteIdFor(root) ?? homeOf(root, who) ?? askedOf(root, who) ?? ''
  await leavesList(ws, space, () =>
    ws.changeSpaces((all) => all.map((one) => (one.id === id ? { ...one, removed } : one))),
  )
  await sync.spaceRemoved(root)
}
