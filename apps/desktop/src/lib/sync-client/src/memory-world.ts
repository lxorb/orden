import { hash32 } from '@orden/sync-core'
import { MemoryDisk } from './memory-disk'

export const memoryWorld = (over: object = {}): object => ({
  disk: new MemoryDisk(),
  account: { ask: () => Promise.resolve(null) },
  name: 'here',
  now: () => 1000,
  random: Math.random,
  digest: (text: string) => Promise.resolve(String(hash32('a', text))),
  join: (root: string, path: string) => `${root}/${path}`,
  foldsCase: true,
  platform: 'other',
  ...over,
})
export const inMemory = { appWorld: () => memoryWorld() }
