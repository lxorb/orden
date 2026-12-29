import type { Entry } from '@orden/contracts'
import { keptAhead, spacesAhead } from './ahead'
import { account } from '../../accounts/src/api'
import { identifier, samePath, invoke, isNative, stored } from '../../platform/src/api'
import { homeOf, leftByAnother } from '../../left-spaces/src/api'
import { listedWith } from '../../web-backend/src/api'
import type { Space } from './workspace.svelte'
import type { Tab } from '../../documents/src/api'

export interface HoldsSpaces {
  readonly spaces: readonly Space[]
  readonly heldSpaces: readonly Space[]
  changeSpaces(make: (all: Space[]) => Space[]): void
  activeSpaceId: string | null
  tree: Entry | null
  readonly notes: Entry[]
  readonly tabs: Tab[]
  setsRead: unknown
  readonly archivedSpaces: { has(root: string): boolean; set(root: string, archived: boolean): boolean }
  fileMoved(from: string, to: string, kind: 'space'): Promise<void>
  fileGone(path: string, kind: 'space', back?: string): Promise<void>
  holdingUnder(path: string, run: () => Promise<void>): Promise<void>
  close(id: string): void
  twinOf(id: string): Tab | null
  formerId(root: string): string | null
  clearSelection(): void
  loadTree(): Promise<void>
}
export function isAnothers(root: string): boolean {
  const who = account.accountId
  return !isNative && who !== null && leftByAnother(root, who)
}
async function aheadAs(listed: readonly Space[]): Promise<{ name: string; path: string }[] | null> {
  const ahead = await spacesAhead()
  const found = ahead && (await listedWith(ahead, await keptAhead()).catch(() => null))
  const roots = new Set(listed.map((one) => one.root))
  return found?.length === roots.size && found.every((one) => roots.has(one.path)) ? found : null
}
export async function loadSpaces(ws: HoldsSpaces) {
  let found: { name: string; path: string }[] | null = null
  let before = ws.spaces
  for (let round = 0; round < 3; round += 1) {
    before = ws.spaces
    found = (await aheadAs(before)) ?? (await invoke('list_spaces').catch(() => null))
    if (!found) return
    if (ws.spaces === before) break
  }
  if (!found) return
  if (stored('orden:spaces-deleted')) found = await (await import('./space-deleted')).undeleted(ws.spaces, found)
  const who = account.accountId
  let named = (entry: { name: string; path: string }) => entry.name
  if (!isNative && who !== null) {
    const all = found
    named = (entry) => {
      const home = homeOf(entry.path, who)
      const theirs = account.space(home)
      if (!theirs || theirs.name === entry.name) return entry.name
      const held = all.some((one) => sameName(one.name, theirs.name) && isAnothers(one.path))
      return held ? theirs.name : entry.name
    }
    found = found.filter((one) => !isAnothers(one.path))
  }
  const had = new Set(before.map((space) => space.root))
  const listed = new Map<string, Space>()
  for (const entry of found) {
    const id = ws.formerId(entry.path) ?? identifier()
    listed.set(entry.path, { id, name: named(entry), root: entry.path })
  }
  ws.changeSpaces((all) => {
    const held = new Set(all.map((space) => space.root))
    const kept = all.filter(({ root }) => listed.has(root) || !had.has(root))
    const made = [...listed.values()].filter(({ root }) => !held.has(root) && !had.has(root))
    return [
      ...kept.map((space) => {
        const name = listed.get(space.root)?.name ?? space.name
        return name === space.name ? space : { ...space, name }
      }),
      ...made,
    ]
  })
  await showHeld(ws)
}
export async function showHeld(ws: HoldsSpaces) {
  const gone = ws.activeSpaceId
  const open = ws.spaces.find((space) => space.id === gone)
  if (open) {
    if (ws.tree && !samePath(ws.tree.path, open.root)) await ws.loadTree()
    return
  }
  const next = firstShown(ws)
  if (gone === null || next === null || !tabSets.fetched) {
    ws.activeSpaceId = next
    return
  }
  const { sets } = await import('./sets.svelte')
  await sets.toSpace(next)
  await sets.gone(gone)
}
export const sameName = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase()
export const firstShown = (ws: HoldsSpaces): string | null =>
  (ws.spaces.find((one) => !ws.archivedSpaces.has(one.root)) ?? ws.spaces[0])?.id ?? null
export const ownFirst = <One extends { root: string }>(
  list: readonly One[],
  shared: (root: string) => boolean,
): One[] => [...list.filter((one) => !shared(one.root)), ...list.filter((one) => shared(one.root))]
export function moveSpace(ws: HoldsSpaces, id: string, beforeId: string | null): boolean {
  return reorder(ws, (all) => {
    const moving = all.filter((space) => space.id === id)
    const rest = all.filter((space) => space.id !== id)
    const at = beforeId ? rest.findIndex((space) => space.id === beforeId) : rest.length
    return at < 0 ? all : [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  })
}
function reorder(ws: HoldsSpaces, make: (all: Space[]) => Space[]): boolean {
  const before = ws.spaces
  ws.changeSpaces(make)
  return ws.spaces.some((space, index) => space.id !== before[index]?.id)
}
export function applySpaceOrder(ws: HoldsSpaces, roots: string[]): boolean {
  const at = (root: string) => {
    const index = roots.findIndex((one) => samePath(one, root))
    return index < 0 ? Number.MAX_SAFE_INTEGER : index
  }
  return reorder(ws, (all) => [...all].sort((a, b) => at(a.root) - at(b.root)))
}
export const TABS_KEY = 'orden:space-tabs'
export const tabSets = { fetched: false }
export async function showSpace(ws: HoldsSpaces, id: string) {
  if (tabSets.fetched || ws.tabs.length) {
    const { sets } = await import('./sets.svelte')
    return sets.toSpace(id)
  }
  ws.activeSpaceId = id
  ws.clearSelection()
  await ws.loadTree()
}
