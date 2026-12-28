import {
  basename,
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
import type { Entry } from '@orden/contracts'
import {
  holderOf,
  isBaseTarget,
  isChatTarget,
  isHtmlTarget,
  isTermTarget,
  isWebTarget,
  paperOf,
} from '@orden/markdown/links'
import type { SpaceLinks } from '@orden/scan/note'
import { keptAway } from '../../../away/src/api'
import { KEEP, stampOf } from './reads'
import { scanned } from './scan'
import { rowsAt } from './store'

interface Made extends Entry {
  readonly children: Made[]
}
interface TreeOptions {
  showHidden?: boolean
  papers?: boolean
  every?: boolean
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
export async function listStamps(root: string): Promise<{ path: string; stamp: Stamp }[] | null> {
  const base = normalise(root)
  const rows = rowsAt(base)
  if (keptAway.under(base).length) return null
  return (await rows.stats(base)).map((row) => ({ path: row.path, stamp: stampOf(row) }))
}
export function scanLinks(root: string): Promise<SpaceLinks> {
  const base = normalise(root)
  return scanned(rowsAt(base), base)
}
