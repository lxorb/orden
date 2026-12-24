import { syncStore, unawaited } from '@orden/contracts'
import { account, api, type RemoteSpace, type SpaceSetup } from '../../accounts/src/api'
import { InOrder, samePath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { adoptVault } from './vault'

type Kept = Pick<RemoteSpace, 'id' | 'role'> & SpaceSetup
const asked = new Map<string, InOrder>()
export async function fetchKept(root: string, id: string): Promise<void> {
  const { signIn } = account
  if (!signIn) return
  const order = asked.get(root) ?? new InOrder()
  asked.set(root, order)
  const newest = order.ask()
  const setup = await api.spaceSetup(signIn, id).catch(() => null)
  if (!setup || !newest() || !signIn.stands() || syncStore()?.remoteIdFor(root) !== id) return
  const { who, spaces } = account
  const role = spaces.find((one) => one.id === id)?.role
  if (who && role) await adoptKept(root, { ...setup, id, role }, who)
}
export async function adoptKept(root: string, remote: Kept, who: string): Promise<void> {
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
