import type { Framed } from '@orden/sync-core'
import type { Classify } from './classify'
import type { Blobs } from './files'

export type Route = 'prepare' | 'ops' | 'feed' | 'pull' | 'push' | 'keep'
export type FileKind = 'file' | 'folder'
export type Read = { kind: 'text'; text: string } | { kind: 'gone' } | { kind: 'unread' }
export function absurd(never: never): never {
  throw new Error(`no such case: ${JSON.stringify(never)}`)
}
export interface Disk {
  read(path: string): Promise<string | null>
  look(path: string): Promise<Read>
  write(path: string, text: string): Promise<void>
  keep(path: string, text: string): Promise<void>
  move(from: string, to: string, kind: FileKind): Promise<void>
  remove(path: string, kind: FileKind): Promise<void>
  trash?(path: string): Promise<void>
  mkdir(path: string): Promise<void>
  exists(path: string): Promise<boolean>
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
  list?(root: string): Promise<{ path: string; dir: boolean }[] | null>
  ancestor?(id: string, hash: string): Promise<string | null>
  classify?: Classify
  blobs?: Blobs
  lazy?: boolean
  there?(space: { row: { root: string }; mounted: boolean }): Promise<boolean>
}
export async function wordsToKeep(disk: Disk, path: string): Promise<{ text?: string } | null> {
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
