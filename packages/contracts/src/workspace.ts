import type { Entry } from './item'
import type { SyncFileOp } from './sync-client'

export const HERE = Symbol('the space in front')
export type Into = string | typeof HERE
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
  showSpace(id: string): Promise<void>
  renameSpace(id: string, name: string): Promise<void>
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
  showSpace: () => Promise.resolve(),
  renameSpace: () => Promise.resolve(),
  openEntry: () => Promise.resolve(),
  openShared: () => undefined,
  showingShared: () => false,
  sharedAs: () => undefined,
  keepOwn: () => false,
  follow: () => () => undefined,
}
