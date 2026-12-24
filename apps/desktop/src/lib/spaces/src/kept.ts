import { syncStore, unawaited } from '@orden/contracts'
import { account, api, type RemoteSpace, type SpaceSetup } from '../../accounts/src/api'
import { InOrder, quietly, samePath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { adoptVault } from './vault'

type Seat = Pick<RemoteSpace, 'id' | 'role'>
type Kept = Seat & SpaceSetup
const asked = new Map<string, InOrder>()
const taken = new Map<string, string>()
const stampOf = ({ id, role }: Seat, updatedAt: number) => JSON.stringify([id, role, updatedAt])
function isTaken(root: string, listed: RemoteSpace, who: string): boolean {
  const { folderIcons, graphSettings, sorting, excluded, arranged, archive } = workspace
  return (
    taken.get(root) === stampOf(listed, listed.updatedAt) &&
    [folderIcons, graphSettings, sorting, excluded, arranged, archive].every((one) => one.settled(root, who))
  )
}
export async function fetchKept(root: string, id: string): Promise<void> {
  const { signIn, who } = account
  const before = account.space(id)
  if (!signIn || !who || !before) return
  if (isTaken(root, before, who)) {
    await settleOrder(root, before)
    return
  }
  const order = asked.get(root) ?? new InOrder()
  asked.set(root, order)
  const newest = order.ask()
  const setup = await api.spaceSetup(signIn, id).catch(quietly)
  if (!setup || !newest() || !signIn.stands() || syncStore()?.remoteIdFor(root) !== id) return
  const role = account.space(id)?.role
  if (!role || account.who !== who) return
  if (await adoptKept(root, { ...setup, id, role }, who)) taken.set(root, stampOf({ id, role }, setup.updatedAt))
}
export async function adoptKept(root: string, remote: Kept, who: string): Promise<boolean> {
  const read = remote.role === 'read'
  const { folderIcons, graphSettings, sorting, excluded, arranged, archive } = workspace
  for (const kept of [folderIcons, graphSettings, sorting, excluded]) unawaited(kept.adopt(root, remote, who, read))
  const [told] = await Promise.all([
    adoptVault(root, remote),
    arranged.adopt(root, remote, who, read),
    archive.adopt(root, remote, who, read),
  ])
  await settleOrder(root, remote)
  return told
}
async function settleOrder(root: string, { role }: Seat): Promise<void> {
  if (role !== 'read' && samePath(root, workspace.activeSpace?.root)) await workspace.settleOrder(true)
}
