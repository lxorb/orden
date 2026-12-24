import {
  basename,
  breathe,
  hiddenUnder,
  isCanvas,
  isDesktop,
  isMarkdownPath,
  isPages,
  isPdf,
  normalise,
  parent,
  spaceOf,
} from '../../../platform/src/api'
import type { Stamp } from '@orden/bases/scan'
import { type Entry, unawaited } from '@orden/contracts'
import { frontOf } from '@orden/markdown/front-matter'
import {
  holderOf,
  isBaseTarget,
  isChatTarget,
  isHtmlTarget,
  isTermTarget,
  isWebTarget,
  paperOf,
  PDF_SIDECAR,
} from '@orden/markdown/links'
import { indexed, rehomed, unread } from '@orden/scan/indexed'
import { type ScannedNote, scanNote, type SpaceLinks } from '@orden/scan/note'
import { keptAway } from '../../../away/src/api'
import type { KeptScan } from './scans'
import { KEEP, type Learnt, rowsAt, type StatRow } from './store'

interface Made extends Entry {
  readonly children: Made[]
}
interface TreeOptions {
  showHidden?: boolean
  papers?: boolean
  every?: boolean
}
export const SCANNED_AT_ONCE = 256 * 1024
const UNSIZED = SCANNED_AT_ONCE / 128
function chunksOf(
  paths: readonly string[],
  sizes: ReadonlyMap<string, number>,
  wanted: (path: string) => boolean,
): string[][] {
  const out: string[][] = []
  let chunk: string[] = []
  let held = 0
  const flush = () => {
    if (chunk.length) out.push(chunk)
    chunk = []
    held = 0
  }
  for (const path of paths) {
    const reads = wanted(path)
    const size = sizes.get(path) ?? (reads ? UNSIZED : Infinity)
    if (held + size > SCANNED_AT_ONCE || (!reads && size > UNSIZED)) flush()
    if (reads) chunk.push(path)
    if (chunk.length) held += size
  }
  flush()
  return out
}
function listed(path: string): boolean {
  return (
    isMarkdownPath(path) ||
    isPdf(path) ||
    isCanvas(path) ||
    isPages(path) ||
    isWebTarget(path) ||
    isBaseTarget(path) ||
    isChatTarget(path) ||
    isTermTarget(path) ||
    (isDesktop && isHtmlTarget(path))
  )
}
export async function tree(root: string, options: TreeOptions = {}, raw = false): Promise<Entry> {
  const base = normalise(root)
  const store = rowsAt(base)
  const rows = await store.stats(base)
  const gone = keptAway.under(base)
  if (base !== '/' && !rows.length && !gone.length && ((await store.at(base)) || !(await store.holds(base)))) {
    throw new Error('that is not a folder')
  }
  const present = new Set(rows.map((row) => row.path))
  const away = new Set<string>()
  for (const one of raw ? [] : gone) {
    const path = normalise(one.path)
    if (present.has(path)) continue
    away.add(path)
    rows.push({ path, modified: one.modified, created: one.modified, size: one.size })
  }
  for (const path of away) present.add(path)
  const folders = new Map<string, Made>()
  const make = (path: string): Made => {
    const existing = folders.get(path)
    if (existing) return existing
    const entry: Made = {
      name: basename(path) || 'Orden',
      path,
      is_dir: true,
      modified: 0,
      created: 0,
      children: [],
    }
    folders.set(path, entry)
    if (path !== base) make(parent(path)).children.push(entry)
    return entry
  }
  const top = make(base)
  const held = (path: string) => {
    const holder = holderOf(path)
    return holder !== null && present.has(holder)
  }
  for (const row of rows) {
    const keeps = basename(row.path) === KEEP
    const path = keeps ? parent(row.path) : row.path
    if (!options.showHidden && hiddenUnder(base, path)) continue
    if (keeps) {
      make(path)
      continue
    }
    if (!options.every && !listed(row.path)) continue
    if (!options.papers && !options.every && held(row.path)) continue
    make(parent(row.path)).children.push({
      name: basename(row.path),
      path: row.path,
      is_dir: false,
      modified: row.modified,
      created: row.created,
      children: [],
      ...(present.has(paperOf(row.path)) && isPages(row.path) ? { paper: true } : {}),
      ...(away.has(row.path) ? { evicted: true } : {}),
    })
  }
  const sort = (entry: Made) => {
    entry.children.sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1
      return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
    })
    entry.children.forEach(sort)
  }
  sort(top)
  return top
}
export async function spaceList(): Promise<{ name: string; path: string }[]> {
  const names = new Set<string>()
  const rows = rowsAt('/')
  const away = keptAway.all().map((one) => normalise(one.path))
  for (const path of [...(await rows.words.paths()), ...(await rows.pictures()), ...away]) {
    const space = spaceOf(path)
    if (space !== '/' && !basename(space).startsWith('.')) names.add(space)
  }
  return [...names]
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
    .map((path) => ({ name: basename(path), path }))
}
const stampOf = ({ modified, created, size = 0, turn }: StatRow): Stamp => ({
  size,
  mtime: modified,
  ctime: created,
  ...(turn ? { mark: turn } : {}),
})
export async function listStamps(root: string): Promise<{ path: string; stamp: Stamp }[] | null> {
  const base = normalise(root)
  const rows = rowsAt(base)
  if (keptAway.under(base).length) return null
  return (await rows.stats(base)).map((row) => ({ path: row.path, stamp: stampOf(row) }))
}
export async function scanLinks(root: string): Promise<SpaceLinks> {
  const base = normalise(root)
  const rows = rowsAt(base)
  const relative = (path: string) => path.slice(base === '/' ? 1 : base.length + 1)
  const wanted = (path: string) => !hiddenUnder(base, path)
  const notes: SpaceLinks['notes'] = []
  const beside: string[] = []
  const paths = (await rows.words.paths(base)).filter(wanted)
  const sizes = new Map<string, number>()
  const turns = new Map<string, string>()
  for (const row of await rows.stats(base)) {
    if (row.size !== undefined) sizes.set(row.path, row.size)
    if (row.turn) turns.set(row.path, row.turn)
  }
  for (const path of paths) {
    if (!sizes.has(path) && (isCanvas(path) || isPages(path))) sizes.set(path, Infinity)
  }
  const kept = new Map<string, ScannedNote>()
  for (const { path, turn, note } of await rows.scans.below(base).catch(() => [])) {
    if (turns.get(path) === turn) kept.set(path, note)
  }
  const read = (path: string) =>
    !kept.has(path) && (isMarkdownPath(path) || isWebTarget(path) || isCanvas(path) || isPages(path))
  for (const path of paths) {
    if (read(path)) continue
    const note = kept.get(path)
    if (note) notes.push({ ...note, path: relative(path) })
    if (basename(path) !== KEEP && !path.endsWith(PDF_SIDECAR) && !isMarkdownPath(path)) beside.push(path)
  }
  const learnt: Learnt[] = []
  for (const chunk of chunksOf(paths, sizes, read)) {
    const fresh: KeptScan[] = []
    for (const row of await rows.words.between(chunk[0] ?? '', chunk.at(-1) ?? '')) {
      const had = turns.get(row.path)
      const turn = had ?? crypto.randomUUID()
      const found = { path: row.path, modified: row.modified, size: row.content.length, turn }
      if (!had) learnt.push(found)
      if (!read(row.path)) continue
      const at = relative(row.path)
      const stamp = stampOf({ ...found, created: row.created })
      const said = isMarkdownPath(row.path)
        ? { ...scanNote(at, row.content), front: frontOf(row.content) }
        : indexed(at, row.content, stamp)
      if (!said) continue
      const note = { ...said, stamp }
      notes.push(note)
      if (!isMarkdownPath(row.path)) beside.push(row.path)
      fresh.push({ path: row.path, turn, note })
    }
    if (fresh.length) unawaited(rows.scans.keep(fresh).catch(() => undefined))
    await breathe()
  }
  if (learnt.length) await rows.learn(learnt).catch(() => undefined)
  unawaited(rows.scans.only(new Set(await rows.words.paths())).catch(() => undefined))
  const here = new Set(paths)
  for (const away of keptAway.under(base)) {
    const path = normalise(away.path)
    if (here.has(path) || hiddenUnder(base, path)) continue
    const at = relative(path)
    const stamp = { size: away.size, mtime: away.modified, ctime: away.modified }
    const said = keptAway.scanOf(away.id)
    const scan = said ? rehomed(said, at) : unread(at, stamp)
    if (scan) notes.push(scan)
    if (!scan || isWebTarget(path) || isCanvas(path) || isPages(path)) beside.push(path)
  }
  const pictures = (await rows.pictures(base)).filter(wanted)
  return {
    notes: notes.sort((a, b) => (a.path < b.path ? -1 : 1)),
    files: [...beside, ...pictures].map(relative).sort(),
  }
}
