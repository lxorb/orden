import { basename, hiddenUnder, isCanvas, isMarkdownPath, isPages, normalise, paced } from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { frontMatter } from '@orden/markdown/front-matter'
import { isWebTarget, PDF_SIDECAR } from '@orden/markdown/links'
import { indexed, rehomed, unread } from '@orden/scan/indexed'
import { scanNote, type SpaceLinks } from '@orden/scan/note'
import { keptAway } from '../../../away/src/api'
import { AT_ONCE, type FileRow, KEEP, type Learnt, type Reads, stampOf, type StatRow } from './reads'
import type { KeptScan } from './scans'

const UNSIZED = AT_ONCE / 128
const freed = <T>(ofItsText: T): T => JSON.parse(JSON.stringify(ofItsText)) as T
export const isWorded = (path: string): boolean =>
  isMarkdownPath(path) || isWebTarget(path) || isCanvas(path) || isPages(path)
export type ReadRows = (asked: readonly StatRow[]) => Promise<readonly FileRow[]>
export async function scanned(
  rows: Reads,
  base: string,
  read: ReadRows = (asked) => rows.words.at(asked.map(({ path }) => path)),
): Promise<SpaceLinks> {
  const relative = (path: string) => path.slice(base === '/' ? 1 : base.length + 1)
  const paths = await rows.words.paths(base)
  const stats = new Map<string, StatRow & { turn: string }>()
  const unturned = new Set<string>()
  for await (const row of paced(await rows.stats(base))) {
    if (!row.turn) unturned.add(row.path)
    stats.set(row.path, { ...row, turn: row.turn ?? crypto.randomUUID() })
  }
  const kept = new Map<string, KeptScan>()
  for (const one of (await rows.scans?.below(base).catch(() => [])) ?? []) {
    if (stats.get(one.path)?.turn === one.turn) kept.set(one.path, one)
  }
  const notes: SpaceLinks['notes'] = []
  const files: string[] = []
  const here = new Set<string>()
  const chunks: StatRow[][] = [[]]
  let held = 0
  for await (const path of paced(paths)) {
    if (hiddenUnder(base, path)) continue
    here.add(path)
    if (basename(path) !== KEEP && !path.endsWith(PDF_SIDECAR) && !isMarkdownPath(path)) files.push(relative(path))
    const had = !kept.has(path) && isWorded(path) ? stats.get(path) : undefined
    const size = stats.get(path)?.size ?? (had && !isCanvas(path) && !isPages(path) ? UNSIZED : Infinity)
    if (chunks.at(-1)?.length && (held + size > AT_ONCE || (!had && size > UNSIZED))) {
      chunks.push([])
      held = 0
    }
    if (had) chunks.at(-1)?.push(had)
    if (chunks.at(-1)?.length) held += size
    const note = kept.get(path)?.note
    if (note) notes.push({ ...note, path: relative(path) })
  }
  const learnt: Learnt[] = []
  for (const chunk of chunks) {
    const fresh: KeptScan[] = []
    for await (const row of paced(chunk.length ? await read(chunk) : [])) {
      const had = stats.get(row.path)
      if (!had) continue
      const { turn, size = row.content.length } = had
      const found = { path: row.path, modified: row.modified, size, turn }
      if (unturned.has(row.path)) learnt.push(found)
      const at = relative(row.path)
      const stamp = stampOf({ ...found, created: row.created })
      const said = isMarkdownPath(row.path)
        ? { ...scanNote(at, row.content), front: frontMatter(row.content) }
        : indexed(at, row.content, stamp)
      if (!said) continue
      const note = freed({ ...said, stamp })
      notes.push(note)
      fresh.push({ path: row.path, turn, note })
    }
    if (rows.scans && fresh.length) unawaited(rows.scans.keep(fresh).catch(() => undefined))
  }
  if (learnt.length) await rows.learn?.(learnt).catch(() => undefined)
  if (rows.scans) unawaited(rows.scans.only(new Set(await rows.words.paths())).catch(() => undefined))
  for (const away of keptAway.under(base)) {
    const path = normalise(away.path)
    if (here.has(path) || hiddenUnder(base, path)) continue
    const at = relative(path)
    const stamp = { size: away.size, mtime: away.modified, ctime: away.modified }
    const said = keptAway.scanOf(away.id)
    const scan = said ? rehomed(said, at) : unread(at, stamp)
    if (scan) notes.push(scan)
    if (!scan || isWebTarget(path) || isCanvas(path) || isPages(path)) files.push(at)
  }
  for await (const path of paced(await rows.pictures(base))) if (!hiddenUnder(base, path)) files.push(relative(path))
  return { notes: notes.sort((a, b) => (a.path < b.path ? -1 : 1)), files: files.sort() }
}
