import type { Entry } from '@orden/contracts'
import { spacesAhead } from './ahead'
import { account } from '../../accounts/src/api'
import { identifier, samePath, invoke, isDesktop, isNative, stored } from '../../platform/src/api'
import { listedWith } from '../../web-backend/src/api'
import type { Naming, Space } from './workspace.svelte'
import type { Tab } from '../../documents/src/api'

export interface HoldsSpaces {
  spaces: Space[]
  activeSpaceId: string | null
  tree: Entry | null
  naming: Naming | null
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
  persist(): void
}
async function withKept(ahead: { name: string; path: string }[]): Promise<{ name: string; path: string }[]> {
  if (!isDesktop) return ahead
  return await listedWith(ahead).catch(() => ahead)
}
export async function loadSpaces(ws: HoldsSpaces) {
  let found: { name: string; path: string }[] | null = null
  let before = ws.spaces
  for (let round = 0; round < 3; round += 1) {
    before = ws.spaces
    const ahead = await spacesAhead()
    found = ahead
      ? await withKept(ahead)
      : await invoke<{ name: string; path: string }[]>('list_spaces').catch(() => null)
    if (!found) return
    if (ws.spaces === before) break
  }
  if (!found) return
  if (stored('orden:spaces-deleted')) found = await (await import('./space-deleted')).undeleted(ws.spaces, found)
  const who = account.user?.id ?? null
  let named = (entry: { name: string; path: string }) => entry.name
  if (!isNative && who !== null) {
    const { homeOf, leftByAnother } = await import('../../left-spaces/src/api')
    const all = found
    named = (entry) => {
      const home = homeOf(entry.path, who)
      const theirs = home === null ? undefined : account.spaces.find((one) => one.id === home)
      if (!theirs || theirs.name === entry.name) return entry.name
      const held = all.some((one) => sameName(one.name, theirs.name) && leftByAnother(one.path, who))
      return held ? theirs.name : entry.name
    }
    found = found.filter((one) => !leftByAnother(one.path, who))
  }
  const had = new Set(before.map((space) => space.root))
  const has = new Set(ws.spaces.map((space) => space.root))
  const listed = new Set(found.map((entry) => entry.path))
  found = [
    ...found.filter((entry) => has.has(entry.path) || !had.has(entry.path)),
    ...ws.spaces
      .filter((space) => !had.has(space.root) && !listed.has(space.root))
      .map((space) => ({ name: space.name, path: space.root })),
  ]
  const byRoot = new Map(ws.spaces.map((space) => [space.root, space]))
  const rank = new Map(ws.spaces.map((space, index) => [space.root, index]))
  const at = (root: string) => rank.get(root) ?? Number.MAX_SAFE_INTEGER
  ws.spaces = found
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => at(a.entry.path) - at(b.entry.path) || a.index - b.index)
    .map(({ entry }) => {
      const name = named(entry)
      const kept = byRoot.get(entry.path)
      if (!kept) return { id: ws.formerId(entry.path) ?? identifier(), name, root: entry.path }
      return kept.name === name ? kept : { ...kept, name }
    })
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
  const moving = ws.spaces.find((space) => space.id === id)
  if (!moving || id === beforeId) return false
  const rest = ws.spaces.filter((space) => space.id !== id)
  const at = beforeId ? rest.findIndex((space) => space.id === beforeId) : rest.length
  if (at < 0) return false
  const next = [...rest.slice(0, at), moving, ...rest.slice(at)]
  if (sameOrder(ws, next)) return false
  ws.spaces = next
  ws.persist()
  return true
}
function sameOrder(ws: HoldsSpaces, next: readonly Space[]): boolean {
  return next.every((space, index) => space.id === ws.spaces[index]?.id)
}
export function applySpaceOrder(ws: HoldsSpaces, roots: string[]): boolean {
  const at = (root: string) => {
    const index = roots.findIndex((one) => samePath(one, root))
    return index < 0 ? Number.MAX_SAFE_INTEGER : index
  }
  const next = ws.spaces
    .map((space, index) => ({ space, index }))
    .sort((a, b) => at(a.space.root) - at(b.space.root) || a.index - b.index)
    .map((entry) => entry.space)
  if (sameOrder(ws, next)) return false
  ws.spaces = next
  ws.persist()
  return true
}
export const TABS_KEY = 'orden:space-tabs'
export const tabSets = { fetched: false }
export async function selectSpace(ws: HoldsSpaces, id: string) {
  if (tabSets.fetched || ws.tabs.length) {
    const { sets } = await import('./sets.svelte')
    return sets.toSpace(id)
  }
  ws.activeSpaceId = id
  ws.clearSelection()
  await ws.loadTree()
  ws.persist()
}
