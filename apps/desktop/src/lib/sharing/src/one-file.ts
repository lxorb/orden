import { syncStore, workspaceView, unawaited } from '@orden/contracts'
import type { SharedItem } from '../../accounts/src/api'
import { account } from '../../accounts/src/api'
import { found, insideSpace, keep, quietly, spaceHolding, storedText, waited } from '../../platform/src/api'
import { sharedWithYou } from './sharing.svelte'
import { openWithin } from './shared-tree'

const LOOKS = { first: 150, most: 2_000 }
const STORE_AT_MOST = 20_000
const TREE_AT_MOST = 2000
const SHOWN = 'orden:link-shown'
function keptSpace(id: string) {
  const store = syncStore()
  return workspaceView().spaces.find((one) => store?.remoteIdFor(one.root) === id) ?? null
}
function keptAt(item: SharedItem): string | null {
  const space = keptSpace(item.space.id)
  const path = space ? insideSpace(space.root, item.path) : null
  return path && syncStore()?.idOf(path) === item.id ? path : null
}
async function broughtHere<T>(look: () => T | null, within = Infinity): Promise<T | null> {
  const ended = new AbortController()
  const passed = async () => (await syncStore()?.pass()) === true || null
  unawaited(
    found(passed, { waits: LOOKS, within: STORE_AT_MOST, signal: ended.signal })
      .catch(quietly)
      .then((through) => (through ? waited(STORE_AT_MOST) : undefined))
      .then(() => ended.abort()),
  )
  const here = await found(look, { waits: LOOKS, within, signal: ended.signal })
  ended.abort()
  return here
}
async function openWhereKept(item: SharedItem): Promise<boolean> {
  if (!account.user) return false
  const holds = () => account.space(item.space.id) !== undefined
  if (!holds()) await account.loadSpaces().catch(quietly)
  if (!holds()) return false
  const path = await broughtHere(() => keptAt(item), STORE_AT_MOST)
  if (!path) return false
  const view = workspaceView()
  const space = spaceHolding(view.spaces, path)
  if (space) await view.showSpace(space.id)
  await view.openEntry(path)
  return true
}
async function openShown(item: SharedItem, token: string, wanted: string | null): Promise<string> {
  const tree = sharedWithYou.treeOf(item)
  const within = wanted && wanted !== item.id && (await openWithin(sharedWithYou, item, wanted))
  if (!within) await sharedWithYou.show(item)
  await Promise.race([tree, waited(TREE_AT_MOST)])
  keep(SHOWN, `${token} ${item.id}`)
  return item.id
}
export async function landInSpace(id: string): Promise<boolean> {
  await account.loadSpaces().catch(quietly)
  const space = await broughtHere(() => keptSpace(id))
  if (space) await workspaceView().showSpace(space.id)
  return !!space
}
export async function landOn(item: SharedItem, token: string, wanted: string | null): Promise<string | null> {
  if (await openWhereKept(item)) return null
  sharedWithYou.knows(item)
  const root = await openShown(item, token, wanted)
  unawaited(sharedWithYou.load())
  return root
}
export async function backTo(token: string, wanted: string | null): Promise<string | null> {
  const [kept, root] = (storedText(SHOWN) ?? '').split(' ')
  if (kept !== token || !root || !account.signedIn) return null
  await sharedWithYou.load()
  const item = sharedWithYou.items.find((one) => one.id === root)
  return item ? await openShown(item, token, wanted) : null
}
export async function backToTheFile(): Promise<void> {
  if (account.user || account.spaces.length) return
  const [only, ...more] = sharedWithYou.items
  if (only && !more.length) await sharedWithYou.open(only)
}
