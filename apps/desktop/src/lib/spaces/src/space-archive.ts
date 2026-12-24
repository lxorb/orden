import type { SpaceMade } from '@orden/contracts'
import { account, AccountOwed, type AccountSettings, heardSettings } from '../../accounts/src/api'
import { stored } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { type Space, workspace } from '../../workspace/src/api'

const OWED_KEY = 'orden:archived-spaces-owed'
const idsIn = ({ archivedSpaces: said }: AccountSettings): string[] | null =>
  Array.isArray(said) ? said.filter((id): id is string => typeof id === 'string') : null
const heard = () => idsIn(heardSettings() ?? {})
const owed = new AccountOwed(
  OWED_KEY,
  ['archivedSpaces'],
  () => void reconcile(),
  (left) => {
    for (const root of [...workspace.archivedSpaces.roots]) workspace.archivedSpaces.set(root, false)
    const ids = new Set(idsIn(left))
    for (const space of withIds()) if (ids.has(space.id)) workspace.archivedSpaces.set(space.root, true)
    void workspace.leaveArchived()
  },
)
function withIds(): SpaceMade[] {
  return workspace.spaces.flatMap(({ root }) => {
    const id = sync.spaceIdKept(root)
    return id === null ? [] : [{ id, root }]
  })
}
const owedBefore = () => stored(OWED_KEY) === true
export async function archiveSpace(space: Space): Promise<void> {
  const shown = workspace.shownSpaces
  const at = shown.findIndex((one) => one.id === space.id)
  const next = shown[at + 1] ?? shown[at - 1]
  if (at < 0 || !next) return
  if (workspace.activeSpaceId === space.id) await workspace.showSpace(next.id)
  if (workspace.archivedSpaces.set(space.root, true)) tell()
}
export function unarchiveSpace(space: Space): void {
  if (workspace.archivedSpaces.set(space.root, false)) tell()
}
export function archivedSpaces(): Space[] {
  return workspace.spaces.filter((one) => workspace.archivedSpaces.has(one.root))
}
export async function receive(remote: AccountSettings): Promise<void> {
  if (owed.receive(remote)) await listed()
}
export async function listed(): Promise<void> {
  if (owedBefore()) tell()
  else if (!owed.standing) await reconcile()
  else if (account.me) await owed.settle(account.me)
}
async function reconcile(): Promise<void> {
  const ids = heard()
  if (ids === null || owed.standing || owedBefore()) return
  for (const { id, root } of withIds()) {
    const away = ids.includes(id)
    const last = workspace.shownSpaces.length < 2 && !workspace.archivedSpaces.has(root)
    if (!away || !last) workspace.archivedSpaces.set(root, away)
  }
  await workspace.leaveArchived()
}
export function made(spaces: readonly SpaceMade[]): void {
  if (spaces.some(({ root }) => workspace.archivedSpaces.has(root))) tell(spaces)
}
function tell(fresh: readonly SpaceMade[] = []): void {
  const mine = [...withIds(), ...fresh]
  const theirs = (heard() ?? []).filter((id) => !mine.some((one) => one.id === id))
  const archived = mine.filter((one) => workspace.archivedSpaces.has(one.root)).map((one) => one.id)
  owed.send({ archivedSpaces: [...theirs, ...archived] })
}
