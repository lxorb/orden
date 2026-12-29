import { account } from '../../accounts/src/api'
import { askedOf, homeOf, keepHomes, leftBy } from '../../left-spaces/src/api'
import { invoke, nameOf } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { freeName, type HoldsSpaces, leavesList, livesAt, refused } from './space-changes'
import type { Space } from './workspace.svelte'

export async function chooseFolder(ws: HoldsSpaces, space: Space): Promise<void> {
  const { name, root, removed } = space
  const from = await (await import('@tauri-apps/plugin-dialog')).open({ directory: true })
  if (typeof from !== 'string') return
  const chosen = await freeName(ws, nameOf(root))
    .then((free) => invoke('space_from', { path: root, name: free, from }))
    .catch(refused)
  if (!chosen) return
  await livesAt(ws, space, { name, path: chosen.path })
  const who = account.accountId
  if (who && removed) keepHomes(who, [{ root: chosen.path, spaceId: removed }])
  await sync.folderChosen(chosen.path)
  await (ws.activeSpaceId === space.id ? ws.loadTree() : ws.showSpace(space.id))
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
