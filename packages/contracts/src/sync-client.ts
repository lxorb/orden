import type { SpaceNews } from './space-news'
import type { Entry, ItemMeta, MetaPatch } from './item'

export interface SyncSignIn {
  stands(): boolean
  lend<T>(to: (token: string) => T): T
  ask<T>(question: (token: string) => Promise<T>): Promise<T>
}
export type SyncFileKind = 'file' | 'folder' | 'space'
export type SyncFileOp = (
  | {
      op: 'created'
      path: string
      kind: Exclude<SyncFileKind, 'space'>
      root: string | null
      key?: string
      back?: string
    }
  | {
      op: 'moved'
      from: string
      to: string
      kind: SyncFileKind
      root: string | null
      into?: string | null
    }
  | {
      op: 'removed'
      path: string
      kind: SyncFileKind
      root: string | null
      back?: string
    }
) & {
  heard?: true
  watched?: true
  outside?: true
  arrived?: true
}
export interface Cause {
  readonly act: object
  readonly ran: readonly string[]
}
export type SyncFileDoer = (op: SyncFileOp, run: () => Promise<unknown>) => Promise<void>
export type SyncFileHolder = (
  wheres: readonly (() => string | null)[],
  run: (ats: readonly (string | null)[]) => Promise<void>,
) => Promise<void>
export interface SyncPositioned {
  namesIn(root: string, folder: string): readonly string[] | null
  folders(root: string): ReadonlyMap<string, readonly string[]>
  arrange(
    root: string,
    folder: string,
    names: readonly string[],
  ): { drawn: readonly string[]; done: Promise<unknown> } | null
}
interface SyncDescribing {
  describedIn(root: string): Readonly<Record<string, ItemMeta>> | null
  describe(root: string, patches: Readonly<Record<string, MetaPatch>>): Promise<string[] | null>
}
interface SyncWriteHearing {
  there(path: string): Promise<boolean>
  made(path: string): Promise<void>
  changed?(path: string): Promise<void>
  wrote(path: string, content: string): void
}
export type SpaceLook = readonly (readonly [path: string, turn: string | undefined])[]
export type SpaceDropped = (() => Promise<void>) | null
interface SyncSpace {
  readonly id: string
  readonly name: string
  readonly root: string
}
interface SyncRootMove {
  readonly from: string
  readonly to: string
}
export interface SyncNote {
  readonly key: string
  readonly path: string | null
  readonly kind: string
  readonly shared: string | null
  readonly text: string
  onDisk: string | null
  readonly live: object | null
  reads: boolean
}
interface SyncOpenNote<Note extends SyncNote = SyncNote> {
  readonly key: string
  readonly path: string
  readonly note: Note
}
export interface SyncWorkspacePort<Note extends SyncNote = SyncNote> {
  readonly spaces: readonly SyncSpace[]
  readonly shownSpaces: readonly SyncSpace[]
  readonly tree: Entry | null
  readonly activeSpace: SyncSpace | null
  readonly activePath: string | null
  readonly openNotes: readonly SyncOpenNote<Note>[]
  entryAt(path: string): Entry | null
  rootHolding(path: string): string | null
  listedSpaceAt(root: string): Promise<string | null>
  locked(path: string): boolean
  copied(from: string, to: string, root: string | null, into: string | null): void
  carried(path: string): boolean
  carries(from: string, to: string): void
  open(path: string): Promise<unknown>
  openBehind(path: string): Promise<unknown>
  lookSpace(root: string): Promise<SpaceLook>
  dropSpace(root: string, look: SpaceLook): Promise<SpaceDropped>
  loadTree(): Promise<unknown>
  writeNow(): Promise<unknown>
  writesSettled(): Promise<unknown>
  arrived(path: string): Promise<unknown>
  fileCame(path: string, kind: Exclude<SyncFileKind, 'space'>, back: string | null): Promise<void>
  fileWritten(path: string): void
  fileMoved(from: string, to: string, kind: SyncFileKind): Promise<unknown>
  fileGone(path: string, kind: SyncFileKind, back?: string): Promise<unknown>
  showsMove(from: string, to: string): () => void
  heardGone(path: string): void
  revived(path: string, back: string): void
  undoneMoved(from: string, to: string): Promise<unknown>
  holdingWrites<T>(path: string, run: () => Promise<T>, stalled: () => Promise<T>): Promise<T>
  placeBy(positioned: SyncPositioned): () => void
  placesFrom(root: string): void
  repositioned(): void
  describeBy(describing: SyncDescribing): () => void
  describes(root: string): boolean
  metaFromEngine(root: string): Promise<unknown>
  notesDescribed(root: string): Promise<void>
  spaceUnpaired(root: string): Promise<void>
  hearWrites(hearing: SyncWriteHearing): () => void
  rootMoves(): readonly SyncRootMove[]
  forgetRootMoves(): void
  hearSpaces(heard: (news: SpaceNews) => void): Promise<() => void>
  heardOutside(news: SpaceNews): void
}
export type SyncWhere = 'everywhere' | { readonly space: string } | { readonly paths: readonly string[] }
export interface SyncStorePort {
  readonly engineReady: boolean
  readonly passing: boolean
  pass(): Promise<unknown>
  nudge(where: SyncWhere): void
  remoteIdFor(root: string): string | null
  spaceIdKept(root: string): string | null
  roleKept(root: string): string | null
  pathOf(id: string): string | null
  idOf(path: string): string | null
  idsIn(path: string): string[]
  entryIdAt(root: string, path: string): string | null
  entryPathOf(root: string, id: string): string | null
}
export interface SyncPairing {
  pairs(): { root: string; spaceId: string; shared: boolean }[]
  pair(root: string, spaceId: string, shared: boolean): void
  unpair(root: string): void
  share(root: string, shared: boolean): void
  unsent?(root: string): Promise<boolean>
}
interface SyncPairingPort {
  pairSpaces(by: SyncSignIn, pairing: SyncPairing): Promise<void>
  placedApart(root: string, spaceId: string): Promise<string | null>
}
interface HubDevicePort {
  deviceOf(account: string): Promise<string | null>
  name(): Promise<string>
}
export interface SyncPorts {
  readonly 'hub.device': HubDevicePort
  readonly 'sync.workspace': SyncWorkspacePort
  readonly 'sync.store': SyncStorePort
  readonly 'sync.pairing': SyncPairingPort
}
