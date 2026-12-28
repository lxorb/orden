import type { Listed, SpaceChange, SpaceNews } from '@orden/contracts'
import { Channel, invoke } from './native'
import type { FilesListing, News, SpaceFile, SpaceWatchListing } from './wires'

export type { Listed, SpaceChange, SpaceNews }
function hearing(heard: (news: SpaceNews) => void): Channel<News> {
  const news = new Channel<News>()
  news.onmessage = heard
  return news
}
export const watchSpaces = (roots: readonly string[], heard: (news: SpaceNews) => void): Promise<void> =>
  invoke('space_watch', { roots, news: hearing(heard) })
export const watchWorking = (root: string, heard: (news: SpaceNews) => void): Promise<void> =>
  invoke('working_watch', { root, news: hearing(heard) })
function scanned(command: 'space_scan' | 'working_scan', root: string): Promise<Listed[]> {
  return new Promise((resolve, reject) => {
    const all: Listed[] = []
    const listing = new Channel<SpaceWatchListing>()
    listing.onmessage = ({ listed, done }) => {
      all.push(...listed)
      if (done) resolve(all)
    }
    invoke(command, { root, listing }).catch(reject)
  })
}
export function listFiles(root: string, heard: (file: SpaceFile) => void): Promise<FilesListing> {
  return new Promise((resolve, reject) => {
    const listing = new Channel<FilesListing>()
    listing.onmessage = (some) => {
      some.files.forEach(heard)
      if (some.done) resolve(some)
    }
    invoke('list_files', { root, listing }).catch(reject)
  })
}
export const scanSpace = (root: string): Promise<Listed[]> => scanned('space_scan', root)
export function unwatchWorking(root: string): Promise<void> {
  return invoke('working_unwatch', { root })
}
export const scanWorking = (root: string): Promise<Listed[]> => scanned('working_scan', root)
export const fileIdentity = (path: string): Promise<string | null> => invoke('file_identity', { path })
export function landedElsewhere(changes: readonly SpaceChange[]): Map<string, string> {
  const landed = new Map<string, string>()
  for (const one of changes) {
    if (one.kind !== 'removed' && one.id) landed.set(one.id, one.path)
  }
  const pairs = new Map<string, string>()
  for (const one of changes) {
    const to = one.kind === 'removed' && one.id ? landed.get(one.id) : undefined
    if (to !== undefined && to !== one.path) pairs.set(one.path, to)
  }
  return pairs
}
