import type { Entry } from './item'
import type { SyncFileOp } from './sync-client'

export interface TextChange {
  readonly from: number
  readonly to: number
  readonly insert: string
}
export interface OpenNote {
  readonly text: string
  readonly onDisk: string | null
  flush(): void
  edited(changes: readonly TextChange[], text: string, written?: boolean): void
}
export type Saved =
  | { readonly kind: 'written'; readonly words: string }
  | { readonly kind: 'deferred' }
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'gone'; readonly why: string }
export interface WorkspaceNotesPort {
  readonly activeRoot: string | null
  documentAt(path: string): OpenNote | null
  leftOut(root: string): readonly string[]
  openAt(path: string, line: number): Promise<void>
  toggleTaskAt(path: string, line: number, hash?: string): Promise<void>
  settled(): Promise<void>
  saveNow(note: OpenNote, path: string, first?: () => Promise<unknown>): Promise<Saved>
}
export interface WorkspaceSpace {
  readonly id: string
  readonly name: string
  readonly root: string
}
export interface WorkspaceTab {
  readonly path: string | null
  readonly note: { readonly key: string }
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
  reload(path: string, text: string): void
  openShared(item: SharedNote, text: string): void
  showingShared(id: string): boolean
  closeShared(id: string): void
  follow(follower: (op: SyncFileOp) => unknown): () => void
}
export interface WorkspacePorts {
  readonly 'workspace.notes': WorkspaceNotesPort
  readonly 'workspace.view': WorkspaceViewPort
}
export const NO_WORKSPACE_NOTES: WorkspaceNotesPort = {
  activeRoot: null,
  documentAt: () => null,
  leftOut: () => [],
  openAt: () => Promise.resolve(),
  toggleTaskAt: () => Promise.resolve(),
  settled: () => Promise.resolve(),
  saveNow: () => Promise.resolve({ kind: 'gone', why: 'no workspace' }),
}
export const NO_WORKSPACE_VIEW: WorkspaceViewPort = {
  spaces: [],
  tabs: [],
  tree: null,
  activeRoot: null,
  showSpace: () => Promise.resolve(),
  renameSpace: () => Promise.resolve(),
  openEntry: () => Promise.resolve(),
  reload: () => undefined,
  openShared: () => undefined,
  showingShared: () => false,
  closeShared: () => undefined,
  follow: () => () => undefined,
}
