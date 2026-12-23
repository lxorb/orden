import { syncStore, workspaceView, unawaited } from '@orden/contracts'
import type { SharedItem } from '../../accounts/src/api'
import { account } from '../../accounts/src/api'
import { insideSpace, keep, spaceHolding, storedText, waited } from '../../platform/src/api'
import { sharedWithYou } from './sharing.svelte'
import { openWithin } from './shared-tree'
import { joining } from './joining.svelte'

const LOOK = 150
const PATIENCE = 20_000
const TREE_AT_MOST = 2000
const SHOWN = 'orden:link-shown'
function keptAt(item: SharedItem): string | null {
  const space = keptSpace(item.space.id)
  const path = space ? insideSpace(space.root, item.path) : null
  return path && syncStore()?.idOf(path) === item.id ? path : null
}
async function appearing<T>(look: () => T | null, meanwhile?: () => Promise<unknown>): Promise<T | null> {
  const until = Date.now() + PATIENCE
  let found = look()
  while (!found && Date.now() < until) {
    await meanwhile?.()
    await waited(LOOK)
    found = look()
  }
  return found
}
async function openWhereKept(item: SharedItem): Promise<boolean> {
  if (!account.user) return false
  const holds = () => account.spaces.some((one) => one.id === item.space.id)
  if (!holds()) await account.loadSpaces().catch(() => undefined)
  if (!holds()) return false
  const path = await appearing(
    () => keptAt(item),
    async () => {
      const store = syncStore()
      if (store?.engineReady && !store.passing) await store.pass()
    },
  )
  if (!path) return false
  const view = workspaceView()
  const space = spaceHolding(view.spaces, path)
  if (space) await view.showSpace(space.id)
  await view.openEntry(path)
  return true
}
async function openNote(item: SharedItem, wanted: string | null) {
  if (wanted && wanted !== item.id && (await openWithin(sharedWithYou, item, wanted))) return
  await sharedWithYou.open(item)
}
async function openShown(item: SharedItem, wanted: string | null) {
  const tree = sharedWithYou.treeOf(item)
  await openNote(item, wanted)
  await Promise.race([tree, waited(TREE_AT_MOST)])
}
function keptSpace(id: string) {
  const store = syncStore()
  return workspaceView().spaces.find((one) => store?.remoteIdFor(one.root) === id) ?? null
}
export async function landInSpace(id: string): Promise<void> {
  await account.loadSpaces().catch(() => undefined)
  const store = syncStore()
  if (store) unawaited(store.pass().catch(() => false))
  const space = await appearing(() => keptSpace(id))
  if (space) await workspaceView().showSpace(space.id)
}
function hold(token: string, root: string) {
  joining.link = { token, root }
  keep(SHOWN, `${token} ${root}`)
}
export async function landOn(item: SharedItem, token: string | null = null, wanted: string | null = null) {
  if (await openWhereKept(item)) {
    joining.leave()
    return
  }
  await sharedWithYou.load()
  await openShown(item, wanted)
  if (token) hold(token, item.id)
}
export async function backTo(token: string, wanted: string | null): Promise<boolean> {
  const [kept, root] = (storedText(SHOWN) ?? '').split(' ')
  if (kept !== token || !root || !account.signedIn) return false
  await sharedWithYou.load()
  const item = sharedWithYou.items.find((one) => one.id === root)
  if (!item) return false
  await openShown(item, wanted)
  hold(token, root)
  return true
}
export async function backToTheFile(): Promise<void> {
  if (account.user || account.spaces.length) return
  const [only, ...more] = sharedWithYou.items
  if (only && !more.length) await openShown(only, null)
}
