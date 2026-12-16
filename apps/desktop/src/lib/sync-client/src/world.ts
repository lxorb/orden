import { absurd, type Read } from '@orden/contracts'
import type { Framed } from '@orden/sync-core'
import type { Classify } from './classify'
import type { Blobs } from './files'

export type Route = 'prepare' | 'ops' | 'feed' | 'pull' | 'push' | 'keep'
export type FileKind = 'file' | 'folder'
export interface Disk {
  look(path: string): Promise<Read>
  write(path: string, text: string, was: Read): Promise<void>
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
export class ChangedSince extends Error {
  override name = 'ChangedSince'
  constructor(path: string) {
    super(`${path} changed since sync looked at it`)
  }
}
const lines = (text: string) => text.replace(/\r\n?/g, '\n')
export function asSeen(now: Read, was: Read): boolean {
  if (now.kind === 'text') return was.kind === 'text' && lines(now.text) === lines(was.text)
  return now.kind === 'gone' && was.kind === 'gone'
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
