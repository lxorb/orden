import type { Entry } from './item'
import { EVERYWHERE, NOWHERE, type Reach } from './shell'
import type { Source } from './surfaces'
import type { SyncFileOp } from './sync-client'

export const HERE = Symbol('the space in front')
interface Theirs {
  readonly shared: string
  readonly vault: boolean
}
export type Into = string | typeof HERE | Theirs
export const pathOf = (from: Into): string | null => (typeof from === 'string' ? from : null)
export const reachOf = (from: Into, reach: Reach = EVERYWHERE): Reach => (typeof from === 'object' ? NOWHERE : reach)
export function sourceOf(from: Into): Source {
  if (typeof from === 'string') return { path: from }
  return from === HERE ? { note: { path: null } } : 'outside'
}
export const placeKey = (from: Into): string =>
  typeof from === 'object' ? `\0${from.shared}\n${String(from.vault)}` : (pathOf(from) ?? '')
interface TextChange {
  readonly from: number
  readonly to: number
  readonly insert: string
}
export interface OpenNote {
  readonly text: string
  readonly onDisk: string | null
  edited(changes: readonly TextChange[], text: string, wrote?: string): void
}
export type Saved =
  | { readonly kind: 'written'; readonly words: string }
  | { readonly kind: 'deferred' }
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'gone'; readonly why: string }
interface ChangeHow {
  readonly keep: boolean
  readonly at?: string
}
interface TextChanged {
  readonly kind: Saved['kind'] | 'left'
  readonly before: string
  readonly after: string
}
export interface WorkspaceNotesPort {
  documentAt(path: string): OpenNote | null
  leftOut(root: string): readonly string[]
  openAt(path: string, line: number): Promise<void>
  toggleTaskAt(path: string, line: number, hash?: string): Promise<void>
  settled(): Promise<void>
  changeText(path: string, make: (now: string) => string | null, how: ChangeHow): Promise<TextChanged>
}
export interface WorkspaceSpace {
  readonly id: string
  readonly name: string
  readonly root: string
}
interface WorkspaceTab {
  readonly kind: string
  readonly path: string | null
  readonly note: { readonly key: string; readonly shared?: string | null }
}
export interface SharedNote {
  readonly id: string
  readonly name: string
  readonly path: string
}
export interface WorkspaceViewPort {
  readonly spaces: readonly WorkspaceSpace[]
  readonly tabs: readonly WorkspaceTab[]
  readonly tree: Entry | null
  readonly activeRoot: string | null
  spacesKnown(): Promise<void>
  showSpace(id: string): Promise<void>
  openEntry(path: string): Promise<void>
  openShared(item: SharedNote, text: string): void
  showingShared(id: string): boolean
  sharedAs(id: string, name: string | null): void
  keepOwn(id: string, why: string): boolean
  follow(follower: (op: SyncFileOp) => unknown): () => void
}
export interface WorkspacePorts {
  readonly 'workspace.notes': WorkspaceNotesPort
  readonly 'workspace.view': WorkspaceViewPort
}
export const NO_WORKSPACE_NOTES: WorkspaceNotesPort = {
  documentAt: () => null,
  leftOut: () => [],
  openAt: () => Promise.resolve(),
  toggleTaskAt: () => Promise.resolve(),
  settled: () => Promise.resolve(),
  changeText: () => Promise.resolve({ kind: 'left', before: '', after: '' }),
}
export const NO_WORKSPACE_VIEW: WorkspaceViewPort = {
  spaces: [],
  tabs: [],
  tree: null,
  activeRoot: null,
  spacesKnown: () => Promise.resolve(),
  showSpace: () => Promise.resolve(),
  openEntry: () => Promise.resolve(),
  openShared: () => undefined,
  showingShared: () => false,
  sharedAs: () => undefined,
  keepOwn: () => false,
  follow: () => () => undefined,
}
