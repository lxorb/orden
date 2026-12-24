import { syncStore, unawaited } from '@orden/contracts'
import { account, api, type RemoteSpace, type SpaceSetup } from '../../accounts/src/api'
import { InOrder, samePath } from '../../platform/src/api'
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
  const listed = () => account.spaces.find((one) => one.id === id)
  const before = listed()
  if (!signIn || !who || !before) return
  if (isTaken(root, before, who)) {
    await settleOrder(root, before)
    return
  }
  const order = asked.get(root) ?? new InOrder()
  asked.set(root, order)
  const newest = order.ask()
  const setup = await api.spaceSetup(signIn, id).catch(() => null)
  if (!setup || !newest() || !signIn.stands() || syncStore()?.remoteIdFor(root) !== id) return
  const role = listed()?.role
  if (!role || account.who !== who) return
  taken.set(root, stampOf({ id, role }, setup.updatedAt))
  await adoptKept(root, { ...setup, id, role }, who)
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
  await settleOrder(root, remote)
}
async function settleOrder(root: string, { role }: Seat): Promise<void> {
  if (role !== 'read' && samePath(root, workspace.activeSpace?.root)) await workspace.settleOrder(true)
}
