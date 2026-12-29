import { type Ended, endedAs, type Query } from '@orden/scan/search/query'
import { PDF_SIDECAR } from '@orden/markdown/links'
import type { SpaceLinks } from '@orden/scan/note'
import type { Found } from '@orden/scan/search/walk'
import type { Warmth } from '@orden/scan/search/warmth'
import { joinPath, normalise } from '../../../platform/src/api'
import { type FileRow, type Reads, readWords, type StatRow } from '../web/reads'
import { isWorded, scanned } from '../web/scan'
import { searchRows } from '../web/search'
import { space } from '../web/space-cache'

interface Place {
  reads: Reads
  base: string
  native: (path: string) => string
  away: string[]
  unread: boolean
}
async function onDisk(root: string): Promise<Place> {
  const { listFiles } = await import('../../../crate/src/api')
  const base = normalise(root)
  const times = new Map<string, StatRow>()
  const { away, unread } = await listFiles(root, ({ path: said, size, mtime, ctime, mark }) => {
    const path = `${base}/${said}`
    times.set(path, { path, size, modified: mtime, created: ctime, turn: mark || crypto.randomUUID() })
  })
  const paths = [...times.keys()]
  const inside = (path: string) => path.slice(base.length + 1)
  async function at(asked: readonly string[]): Promise<FileRow[]> {
    const words = await readWords(root, asked.map(inside))
    return asked.flatMap((path, one) => {
      const [row, content] = [times.get(path), words[one]]
      return row && typeof content === 'string' ? [{ ...row, content }] : []
    })
  }
  const reads: Reads = {
    stats: () => Promise.resolve([...times.values()]),
    version: () => Promise.resolve(undefined),
    words: { paths: () => Promise.resolve(paths.filter(isWorded)), at },
    pictures: () => Promise.resolve(paths.filter((path) => !isWorded(path) && !path.endsWith(PDF_SIDECAR))),
  }
  return { reads, base, unread, away, native: (path) => joinPath(root, inside(path)) }
}
async function placeOf(root: string): Promise<Place> {
  if (__WEB_BACKEND__) {
    const { mountOf } = await import('./roots')
    const found = mountOf(root)
    if (found) {
      const { web, root: top } = found.mount
      const { rowsAt } = await import('../web/store')
      return {
        reads: rowsAt(found.web),
        base: found.web,
        native: (path) => joinPath(top, path.slice(web.length + 1)),
        away: [],
        unread: false,
      }
    }
  }
  return onDisk(root)
}
export async function linksHere(root: string): Promise<SpaceLinks> {
  const { reads, base, away } = await placeOf(root)
  return { ...(await scanned(reads, base, space.reader(reads, base))), away }
}
export async function searchHere(
  root: string,
  query: Query,
  terms: readonly string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[],
  goesOn?: () => boolean,
): Promise<Ended> {
  const { reads, base, native, unread } = await placeOf(root)
  const out = <T extends { path: string }>(hit: T): T => ({ ...hit, path: native(hit.path) })
  const told = ({ hits, loose }: Found) => {
    onFound({ hits: hits.map(out), loose: loose.map(out) })
  }
  const ended = await searchRows(reads, base, query, terms, limit, told, excluded, goesOn)
  return endedAs(ended, unread ? 'unread' : 'whole')
}
export async function warmHere(root: string): Promise<Warmth> {
  const { reads, base } = await placeOf(root)
  await space.fill(reads, base)
  return space.warmth()
}
