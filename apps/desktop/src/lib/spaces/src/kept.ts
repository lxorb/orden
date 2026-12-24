import { unawaited } from '@orden/contracts'
import type { RemoteSpace } from '../../accounts/src/api'
import { samePath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { adoptVault } from './vault'

export async function adoptKept(root: string, remote: RemoteSpace, who: string): Promise<void> {
  const read = remote.role === 'read'
  const { folderIcons, graphSettings, sorting, excluded, arranged, archive } = workspace
  for (const kept of [folderIcons, graphSettings, sorting, excluded]) unawaited(kept.adopt(root, remote, who, read))
  await Promise.all([
    arranged.adopt(root, remote, who, read),
    archive.adopt(root, remote, who, read),
    adoptVault(root, remote),
  ])
  if (!read && samePath(root, workspace.activeSpace?.root)) await workspace.settleOrder(true)
}
