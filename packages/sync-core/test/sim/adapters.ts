import type { Times } from '../../src/diverge'
import type { EntryKind } from '../../src/wire'
import type { ItemMeta } from '../../src/meta'

export type Route = 'ops' | 'feed' | 'pull' | 'push' | 'keep'
export interface EntryView {
  id: string
  kind: EntryKind
  parent: string | null
  name: string
  pos?: string
  meta?: ItemMeta
}
export interface View {
  entries: EntryView[]
  texts: Record<string, string>
  away?: string[]
  heard?: number
}
export interface AccountView extends View {
  versions: string[]
  aliases?: Record<string, string>
  gone?: string[]
}
export interface AccountAdapter {
  heldAt?(id: string, seq: number): string
  handle(device: string, route: Route, body: Uint8Array): Promise<Uint8Array>
  told?: (hears: (device: string) => boolean) => void
  view(): Promise<AccountView>
  hiddenFrom?(device: string, id: string): boolean
}
export type Link = (route: Route, body: Uint8Array) => Promise<Uint8Array | null>
export type Pick = number | string
export function picked<T>(
  list: readonly T[],
  pick: Pick,
  pathOf: (one: T) => string | null | undefined,
): T | undefined {
  if (typeof pick === 'string') return list.find((one) => pathOf(one) === pick)
  return list[Math.min(list.length - 1, Math.floor(pick * list.length))]
}
export function pathsIn(entries: readonly EntryView[]): (id: string) => string {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const pathOf = (id: string, below: readonly string[] = []): string => {
    const entry = byId.get(id)
    if (!entry || below.includes(id)) return '?'
    return entry.parent === null ? entry.name : `${pathOf(entry.parent, [...below, id])}/${entry.name}`
  }
  return (id) => pathOf(id)
}
export type Action =
  | { t: 'type'; note: Pick; at: number; words: string }
  | { t: 'cut'; note: Pick; at: number; length: number }
  | { t: 'drop-paragraph'; note: Pick; at: number }
  | { t: 'create'; folder: Pick | null; name: string; words: string }
  | { t: 'mkdir'; folder: Pick | null; name: string }
  | { t: 'rename'; target: Pick; name: string }
  | { t: 'move'; target: Pick; folder: Pick | null }
  | { t: 'delete'; target: Pick }
  | { t: 'restore'; id: string }
  | { t: 'place'; target: Pick; at: number }
  | { t: 'append-day'; name: string; words: string }
  | { t: 'edit-file'; note: Pick; at: number; words: string; cut: number }
  | { t: 'save' }
export interface Held {
  id: string
  base: string
  local: string
  remote: string
  times: Times
}
export interface Classification {
  id: string
  base: string
  local: string
  remote: string
  times: Times
  held: boolean
}
export type Answer = 'mine' | 'theirs' | 'both'
export interface DeviceAdapter {
  readonly id: string
  readonly running: boolean
  act(action: Action): Promise<void>
  pass(link: Link, told?: boolean): Promise<void>
  poked?(): void
  held(): readonly Held[]
  answer(id: string, choice: Answer): Promise<void>
  quit(): Promise<void>
  crash(): Promise<void>
  launch(): Promise<void>
  view(): Promise<View>
  binnedWith(id: string): readonly string[]
  classified(): Classification[]
  filed?(): Promise<{ missing: string[]; stray: string[] }>
  signOut?(): Promise<void>
  files?(): Record<string, string | null>
  owes?(): Promise<readonly string[]>
}
