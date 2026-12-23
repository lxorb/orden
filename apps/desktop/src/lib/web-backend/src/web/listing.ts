import {
  basename,
  breathe,
  hiddenUnder,
  isCanvas,
  isDesktop,
  isMarkdown,
  isPages,
  isPdf,
  normalise,
  parent,
  spaceOf,
  under,
} from '../../../platform/src/api'
import { scanRows } from '@orden/bases/scan'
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
import { markedPlane, type PlaneMarks, planeMarks } from '@orden/scan/canvas'
import { rehomed, unread } from '@orden/scan/indexed'
import { scanNote, scanShortcut, type SpaceLinks } from '@orden/scan/note'
import { tagsIn } from '@orden/scan/search/tags'
import { keptAway } from '../../../away/src/api'
import { KEEP, rowsAt } from './store'

interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
  paper?: boolean
  evicted?: boolean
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
    if (!wanted(path)) {
      if ((sizes.get(path) ?? Infinity) > UNSIZED) flush()
      continue
    }
    const size = sizes.get(path) ?? UNSIZED
    if (held + size > SCANNED_AT_ONCE) flush()
    chunk.push(path)
    held += size
  }
  flush()
  return out
}
function listed(path: string): boolean {
  return (
    isMarkdown(path) ||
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
  const rows = (await store.stats()).filter((row) => under(base, row.path))
  const gone = keptAway.under(base)
  if (base !== '/' && !rows.length && !gone.length && ((await store.at(base)) || !(await store.holds(base)))) {
    throw new Error(`${root} is not a folder`)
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
  const folders = new Map<string, Entry>()
  const make = (path: string): Entry => {
    const existing = folders.get(path)
    if (existing) return existing
    const entry: Entry = {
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
  const sort = (entry: Entry) => {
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
export async function spaceTags(root: string): Promise<{ tag: string; count: number }[]> {
  const base = normalise(root)
  const rows = rowsAt(base)
  const paths = (await rows.words.paths()).filter((path) => under(base, path))
  const sizes = new Map<string, number>()
  for (const row of await rows.stats()) {
    if (row.size !== undefined && under(base, row.path)) sizes.set(row.path, row.size)
  }
  const counts = new Map<string, number>()
  for (const chunk of chunksOf(paths, sizes, isMarkdown)) {
    for (const row of await rows.words.between(chunk[0] ?? '', chunk.at(-1) ?? '')) {
      if (!under(base, row.path) || !isMarkdown(row.path)) continue
      for (const tag of tagsIn(row.content)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    await breathe()
  }
  for (const away of keptAway.under(root)) {
    for (const one of keptAway.scanOf(away.id)?.tags ?? []) {
      const tag = one.startsWith('#') ? one : `#${one}`
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1))
}
export async function scanLinks(root: string): Promise<SpaceLinks> {
  const base = normalise(root)
  const rows = rowsAt(base)
  const relative = (path: string) => path.slice(base === '/' ? 1 : base.length + 1)
  const wanted = (path: string) => under(base, path) && !hiddenUnder(base, path)
  const notes: SpaceLinks['notes'] = []
  const beside: string[] = []
  const paths = (await rows.words.paths()).filter(wanted)
  const sizes = new Map<string, number>()
  const marked = new Map<string, PlaneMarks>()
  for (const row of await rows.stats()) {
    if (!under(base, row.path)) continue
    if (row.size !== undefined) sizes.set(row.path, row.size)
    if (row.plane) marked.set(row.path, row.plane)
  }
  for (const path of paths) {
    if (!sizes.has(path) && (isCanvas(path) || isPages(path))) sizes.set(path, Infinity)
  }
  const read = (path: string) =>
    isMarkdown(path) || isWebTarget(path) || ((isCanvas(path) || isPages(path)) && !marked.has(path))
  for (const path of paths) {
    if (read(path)) continue
    const marks = marked.get(path)
    if (marks) notes.push(markedPlane(relative(path), marks))
    if (basename(path) !== KEEP && !path.endsWith(PDF_SIDECAR)) beside.push(path)
  }
  const learnt: { path: string; modified: number; size: number; plane?: PlaneMarks }[] = []
  for (const chunk of chunksOf(paths, sizes, read)) {
    for (const row of await rows.words.between(chunk[0] ?? '', chunk.at(-1) ?? '')) {
      const found = { path: row.path, modified: row.modified, size: row.content.length }
      if ((isCanvas(row.path) || isPages(row.path)) && read(row.path)) {
        const marks = planeMarks(row.content)
        notes.push(markedPlane(relative(row.path), marks))
        learnt.push({ ...found, plane: marks })
        beside.push(row.path)
        continue
      }
      if (!sizes.has(row.path)) learnt.push(found)
      if (!read(row.path)) continue
      if (isMarkdown(row.path)) {
        notes.push({
          ...scanNote(relative(row.path), row.content),
          ...scanRows(row.content),
          stamp: { size: row.content.length, mtime: row.modified, ctime: row.created },
        })
        continue
      }
      notes.push(scanShortcut(relative(row.path), row.content))
      beside.push(row.path)
    }
    await breathe()
  }
  if (learnt.length) await rows.learn(learnt).catch(() => undefined)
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
  const pictures = (await rows.pictures()).filter(wanted)
  return {
    notes: notes.sort((a, b) => (a.path < b.path ? -1 : 1)),
    files: [...beside, ...pictures].map(relative).sort(),
  }
}
