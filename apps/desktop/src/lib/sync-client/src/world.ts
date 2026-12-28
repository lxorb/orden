import { absurd, type Read } from '@orden/contracts'
export { ChangedSince } from '@orden/contracts'
import type { Framed } from '@orden/sync-core'
import type { RootId } from '../../platform/src/api'
import type { Classify } from './classify'
import type { Blobs } from './files'

export type Route = 'prepare' | 'ops' | 'feed' | 'pull' | 'push' | 'keep'
export type FileKind = 'file' | 'folder'
export interface InList {
  path: string
  dir: boolean
  unlisted?: boolean | undefined
}
export interface InFolder {
  readonly name: string
  readonly size: number
  readonly mtime: number
  readonly hidden: boolean
}
export const UNREAD: Read = { kind: 'unread' }
declare const kept: unique symbol
export interface Kept {
  readonly [kept]: true
  readonly text: string
}
export interface Disk {
  look(path: string): Promise<Read>
  write(path: string, text: string, was: Read): Promise<Read>
  keep(path: string, text: string): Promise<boolean>
  move(from: string, to: string, kind: FileKind): Promise<void>
  remove(path: string, was: Read): Promise<void>
  mkdir(path: string): Promise<void>
  rmdir(path: string): Promise<void>
  exists(path: string): Promise<boolean>
  goneFrom(folder: string, names: readonly string[]): Promise<readonly string[]>
  evicted(path: string): Promise<boolean>
  holds?(folder: string): Promise<readonly string[] | null>
  folder?(path: string): Promise<boolean>
}
export interface Account {
  ask(route: Route, body: Framed, space: string): Promise<unknown>
}
export interface World {
  disk: Disk
  account: Account
  name: string
  now(): number
  random(): number
  digest(text: string): Promise<string>
  join(root: string, path: string): string
  foldsCase: boolean
  platform: 'windows' | 'mac' | 'other'
  list?(root: string): Promise<InList[] | null>
  ancestor?(id: string, hash: string): Promise<string | null>
  said?(copies: readonly { id: string; hash: string }[]): Promise<ReadonlySet<string> | null>
  classify?: Classify
  blobs?: Blobs
  lazy?: boolean
  drives?: boolean
  rootIdentity?(root: string): Promise<RootId | null>
  left?(path: string): Promise<boolean>
  unshownIn?(root: string, folder: string): Promise<readonly InFolder[] | null>
}
export async function wordsToKeep(disk: Pick<Disk, 'look'>, path: string): Promise<{ text?: string } | null> {
  const seen = await disk.look(path)
  switch (seen.kind) {
    case 'text':
      return { text: seen.text }
    case 'gone':
      return null
    case 'unread':
      return {}
    default:
      return absurd(seen)
  }
}
