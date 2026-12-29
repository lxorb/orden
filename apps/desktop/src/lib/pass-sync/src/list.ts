import { sought } from '@orden/markdown/words'
import { nameOf } from '@orden/pass/fields'
import type { Flag } from '@orden/pass/monitor'
import type { Content, Folder, Item, Vault } from '@orden/pass/types'
import { hostOf } from '@orden/pass/urls'

export type Scope =
  | { kind: 'all' }
  | { kind: 'vault'; vault: string; folder: string | null }
  | { kind: 'trash' }
  | { kind: 'shared-with-me' }
  | { kind: 'shared-by-me' }
export interface Flagged {
  kind: 'flagged'
  flag: Flag
  ids: readonly string[]
}
export const TYPE_FILTERS = ['all', 'login', 'card', 'note', 'identity', 'other'] as const
export type TypeFilter = (typeof TYPE_FILTERS)[number]
export const SORTS = ['recent', 'title', 'newest', 'oldest'] as const
export type Sort = (typeof SORTS)[number]
export interface Listed {
  pinned: Item[]
  rows: Item[]
  counts: Record<TypeFilter, number>
}
function filterOf({ content }: Item): TypeFilter {
  return TYPE_FILTERS.find((one) => one === content.kind) ?? 'other'
}
export function subtreeOf(folders: readonly Folder[], root: string): Set<string> {
  const inside = new Set([root])
  for (const id of inside) {
    for (const folder of folders) if (folder.parent === id) inside.add(folder.id)
  }
  return inside
}
function inScope(scope: Scope | Flagged, vaults: readonly Vault[]): (item: Item) => boolean {
  const byId = new Map(vaults.map((vault) => [vault.id, vault]))
  const live = (item: Item) => item.trashed === null
  switch (scope.kind) {
    case 'all':
      return live
    case 'trash':
      return (item) => item.trashed !== null
    case 'flagged':
      return (item) => live(item) && scope.ids.includes(item.id)
    case 'vault': {
      const folders = byId.get(scope.vault)?.folders ?? []
      const inside = scope.folder === null ? null : subtreeOf(folders, scope.folder)
      return (item) =>
        live(item) &&
        item.vault === scope.vault &&
        (inside === null || (item.folder !== null && inside.has(item.folder)))
    }
    case 'shared-with-me':
      return (item) => live(item) && byId.get(item.vault)?.role !== 'owner'
    case 'shared-by-me':
      return (item) => {
        const vault = byId.get(item.vault)
        return live(item) && vault?.role === 'owner' && vault.shared
      }
  }
}
function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  )
}
function lastFour(number: string): string {
  return number.replace(/\D/g, '').slice(-4)
}
function searchedOf(content: Content): string[] {
  const words = [content.title, firstLine(content.note)]
  switch (content.kind) {
    case 'login':
      words.push(content.username, content.email)
      for (const website of content.websites) words.push(hostOf(website.url) ?? '')
      break
    case 'card':
      words.push(lastFour(content.number))
      break
    case 'identity':
      words.push(nameOf(content.values), content.values.email ?? '')
      break
    case 'wifi':
      words.push(content.ssid)
      break
    case 'note':
    case 'custom':
    case 'ssh':
      break
  }
  return words.filter((word) => word !== '').map(sought)
}
function matchesQuery(query: string): (item: Item) => boolean {
  const wanted = sought(query).split(/\s+/).filter(Boolean)
  if (!wanted.length) return () => true
  return (item) => {
    const searched = searchedOf(item.content)
    return wanted.every((word) => searched.some((one) => one.includes(word)))
  }
}
const recency = (item: Item) => Math.max(item.modified, item.used ?? 0)
const ORDERS: Record<Sort, (a: Item, b: Item) => number> = {
  recent: (a, b) => recency(b) - recency(a),
  title: (a, b) =>
    a.content.title.localeCompare(b.content.title, undefined, { sensitivity: 'base' }) || b.created - a.created,
  newest: (a, b) => b.created - a.created,
  oldest: (a, b) => a.created - b.created,
}
export function listed(
  items: readonly Item[],
  vaults: readonly Vault[],
  scope: Scope | Flagged,
  filter: TypeFilter,
  sort: Sort,
  query: string,
): Listed {
  const within = items.filter(inScope(scope, vaults)).filter(matchesQuery(query))
  const of = (one: TypeFilter) => (one === 'all' ? within : within.filter((item) => filterOf(item) === one))
  const counts = Object.fromEntries(TYPE_FILTERS.map((one) => [one, of(one).length])) as Listed['counts']
  const rows = of(scope.kind === 'flagged' ? 'all' : filter).sort(ORDERS[sort])
  const pinned = scope.kind === 'trash' || scope.kind === 'flagged' ? [] : rows.filter((item) => item.pinned)
  return { pinned, rows, counts }
}
export function subtitleOf(item: Item): string {
  const content = item.content
  switch (content.kind) {
    case 'login':
      return content.username || content.email
    case 'card': {
      const four = lastFour(content.number)
      return four ? `•••• ${four}` : content.holder
    }
    case 'note':
    case 'custom':
      return firstLine(content.note)
    case 'identity':
      return nameOf(content.values) || (content.values.email ?? '')
    case 'ssh':
      return content.publicKey.trim().split(/\s+/)[0] ?? ''
    case 'wifi':
      return content.ssid
  }
}
