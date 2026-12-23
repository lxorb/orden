import { frame, unframe } from '@orden/sync-core'
import { sha256 } from '@orden/sync-core/sim'
import type { Disk, MemoryDisk, World } from '../src/api'

export interface Answers {
  handle(device: string, route: string, body: Uint8Array): Promise<Uint8Array>
}
export const through = (account: Answers, device: string): World['account'] => ({
  ask: async (route, body) => (route === 'prepare' ? null : unframe(await account.handle(device, route, frame(body)))),
})
export const testWorld = (disk: Disk, over: Partial<World> = {}): World => ({
  disk,
  account: { ask: () => Promise.resolve(null) },
  name: 'here',
  now: () => 1000,
  random: Math.random,
  digest: (text) => Promise.resolve(sha256(text)),
  join: (root, path) => `${root}/${path}`,
  foldsCase: true,
  platform: 'other',
  ...over,
})
export const listing = (disk: MemoryDisk) => (at: string) => {
  const under = (paths: Iterable<string>, dir: boolean) =>
    [...paths].filter((path) => path.startsWith(`${at}/`)).map((path) => ({ path: path.slice(at.length + 1), dir }))
  return Promise.resolve([
    ...under(disk.folders, true),
    ...under(disk.files.keys(), false),
    ...under(disk.bytes.keys(), false),
  ])
}
export const bytesOf = (disk: MemoryDisk): NonNullable<World['blobs']> => ({
  read: (path) => disk.readBytes(path),
  write: (path, bytes) => disk.writeBytes(path, bytes),
  hash: (bytes) => Promise.resolve(sha256(new TextDecoder().decode(bytes))),
  up: () => Promise.resolve(true),
  down: () => Promise.resolve(null),
  replace: () => Promise.resolve(null),
})
