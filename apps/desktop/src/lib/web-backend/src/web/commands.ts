import {
  fromBase64,
  toBase64,
  isNumber,
  isRecord,
  isString,
  parsed,
  basename,
  hiddenUnder,
  isCanvas,
  isMarkdown,
  isPages,
  isPdf,
  join,
  normalise,
  parent,
  safeName,
  spaceOf,
  under,
  assetType,
  isReserved,
  breathe,
  inTurn,
  isDesktop,
  sha256,
  type Turn,
} from '../../../platform/src/api'
import { holderOf, paperOf } from '@orden/markdown/pages'
import { freePath } from '@orden/markdown/paths'
import { staleSnapshots } from '../../../snapshots/src/api'
import { markedPlane, type PlaneMarks, planeMarks } from '@orden/scan/canvas'
import { scanNote, scanShortcut, type SpaceLinks } from '@orden/scan/note'
import { scanRows } from '@orden/bases/scan'
import { tagsIn } from '@orden/scan/search/tags'
import { isBaseTarget, isChatTarget, isHtmlTarget, isTermTarget, isWebTarget, PDF_SIDECAR } from '@orden/markdown/links'
import { keptAway, NOT_HERE } from '../../../away/src/api'
import { rehomed, unread } from '@orden/scan/indexed'
import {
  assets,
  type FileRow,
  files,
  type Held,
  KEEP,
  keepsOwnRows,
  meta,
  snapshots,
  stats,
  swap,
  treeAt,
  type Trashed,
  type TreeRows,
  trees,
} from './store'
import { markSeedSpace, markSeeded, wasSeeded } from '../../../seeded/src/api'
import { type Read, tokenFor, WELCOME, WELCOME_PATH, WELCOME_SPACE, type WroteOver } from '@orden/contracts'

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
const now = () => Date.now()
export const MOST_NOTE_BYTES = 64 * 1024 * 1024
export const TOO_LARGE = 'that note is too large'
function tooLarge(content: string): boolean {
  if (content.length > MOST_NOTE_BYTES) return true
  if (content.length * 3 <= MOST_NOTE_BYTES) return false
  return new TextEncoder().encode(content).byteLength > MOST_NOTE_BYTES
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
const sidecarOf = (path: string) => `${normalise(path)}${PDF_SIDECAR}`
const within = (base: string) => (one: string) => one === base || one.startsWith(`${base}/`)
async function tree(root: string, options: TreeOptions = {}, raw = false): Promise<Entry> {
  const base = normalise(root)
  const rows = (await stats.all()).filter((row) => under(base, row.path))
  const away = new Set<string>()
  if (!raw) {
    const here = new Set(rows.map((row) => row.path))
    for (const one of keptAway.under(base)) {
      const path = normalise(one.path)
      if (here.has(path)) continue
      away.add(path)
      rows.push({ path, modified: one.modified, created: one.modified, size: one.size })
    }
  }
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
  const present = new Set(rows.map((row) => row.path))
  const held = (path: string) => {
    const holder = holderOf(path)
    return holder !== null && present.has(holder)
  }
  for (const row of rows) {
    if (basename(row.path) === KEEP) {
      make(parent(row.path))
      continue
    }
    if (!options.every && !listed(row.path)) continue
    if (!options.showHidden && basename(row.path).startsWith('.')) continue
    if (!options.papers && held(row.path)) continue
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
export function readsAsText(path: string): boolean {
  return (
    isMarkdown(path) ||
    isCanvas(path) ||
    isPages(path) ||
    path.endsWith(PDF_SIDECAR) ||
    /\.(base|url|webloc|term|chat)$/i.test(path)
  )
}
const strictWords = new TextDecoder('utf-8', { fatal: true })
function wordsOf(base64: string): string | null {
  try {
    return strictWords.decode(fromBase64(base64))
  } catch {
    return null
  }
}
async function writeBytes(path: string, base64: string, type: string) {
  const at = normalise(path)
  const words = readsAsText(at) ? wordsOf(base64) : null
  if (words === null) {
    await assets.put({ path: at, type, data: base64, modified: now() })
    if (readsAsText(at) && (await files.get(at))) await files.remove(at)
    return
  }
  if (await assets.get(at)) await assets.remove(at)
  await writeNote(at, words)
}
async function textRow(path: string): Promise<FileRow | undefined> {
  const at = normalise(path)
  const file = await files.get(at)
  if (!readsAsText(at)) return file
  const asset = await assets.get(at)
  if (!asset) return file
  const words = wordsOf(asset.data)
  if (words === null) return undefined
  await assets.remove(at)
  if (file && file.modified >= asset.modified) {
    await files.put(file)
    return file
  }
  await writeNote(at, words)
  return await files.get(at)
}
async function wordsAt(path: string, raw: unknown): Promise<FileRow | undefined> {
  const row = await textRow(path)
  if (row || raw === true || !keptAway.at(path)) return row
  await bringBack(path)
  return textRow(path)
}
function pieceOf(base64: string, start: number, most: number): Uint8Array {
  const group = Math.floor(start / 3)
  const bytes = fromBase64(base64.slice(group * 4, Math.ceil((start + most) / 3) * 4))
  return bytes.slice(start - group * 3, start - group * 3 + most)
}
async function readFile(path: string, start: number, most: number, raw: unknown): Promise<ArrayBufferLike> {
  const text = readsAsText(path) ? await wordsAt(path, raw) : undefined
  const asset = text ? undefined : await assets.get(normalise(path))
  if (asset) return pieceOf(asset.data, start, most).buffer
  const words = text ?? (await wordsAt(path, raw))
  if (!words) throw new Error(`no file at ${path}`)
  return new TextEncoder().encode(words.content).slice(start, start + most).buffer
}
async function noteAt(path: string, raw: unknown): Promise<string | null> {
  const row = await wordsAt(path, raw)
  if (row && !tooLarge(row.content)) return row.content
  if (row) throw new Error(TOO_LARGE)
  if (await assets.get(normalise(path))) throw new Error('no such note')
  return null
}
const unreadAt = (path: string) =>
  noteAt(path, true).then(
    () => false,
    () => true,
  )
const planeOf = (path: string, content: string) => (isCanvas(path) || isPages(path) ? planeMarks(content) : undefined)
async function writeNote(path: string, content: string) {
  await files.write(normalise(path), content, now(), planeOf(path, content))
}
function noteHeld(path: string, content: string): Held {
  const plane = planeOf(path, content)
  return plane ? { content, plane } : { content }
}
function bytesHeld(path: string, base64: string): Held {
  const words = readsAsText(path) ? wordsOf(base64) : null
  return words === null ? { data: base64, type: assetType(path) } : noteHeld(path, words)
}
async function heldAt(path: string, raw: unknown): Promise<Held | null> {
  const row = await wordsAt(path, raw)
  if (row) return { content: row.content }
  const asset = await assets.get(normalise(path))
  return asset ? { data: asset.data, type: asset.type } : null
}
const tokenOf = async (held: Held): Promise<string> =>
  tokenFor(await sha256(''), await sha256('content' in held ? held.content : fromBase64(held.data)))
type Asked = 'none' | { token: string | null }
function askedOf(path: string, was: unknown): Asked | undefined {
  if (was === undefined || was === null || was === 'none') return was ?? undefined
  const token = isRecord(was) ? (was.token ?? null) : undefined
  if (token === null || isString(token)) return { token }
  throw new Error(`${path} came with a was that is not understood`)
}
async function readAs(path: string, token: string | null, raw: unknown): Promise<Held | null> {
  const held = token === null ? null : await heldAt(path, raw)
  return held && (await tokenOf(held)) === token ? held : null
}
async function seenAt(path: string, asked: Asked): Promise<Held | 'changed'> {
  if (asked !== 'none') return (await readAs(path, asked.token, false)) ?? 'changed'
  if (keptAway.under(path).length || (await stats.holds(normalise(path)))) return 'changed'
  throw new Error(`nothing is at ${path}`)
}
interface Over {
  next: Held
  aside: boolean
  arrived: boolean
  raw: unknown
}
async function writtenOver(path: string, asked: Asked, { next, aside, arrived, raw }: Over): Promise<WroteOver> {
  const at = normalise(path)
  if (asked === 'none') {
    if (!raw && keptAway.under(at).length) return 'changed'
    if (await swap(at, null, next)) return null
    if (parent(at) !== '/' && !(await stats.holds(parent(at)))) throw new Error(`there is no folder for ${path}`)
    return 'changed'
  }
  const seen = await readAs(at, asked.token, raw)
  if (!seen) return 'changed'
  const unread = !('content' in seen) || tooLarge(seen.content)
  if (!aside || !unread) return (await swap(at, seen, next)) ? null : 'changed'
  if ((await trashItem(at, 'note', true, arrived, seen)) === 'changed') return 'changed'
  return (await swap(at, null, next)) ? null : 'changed'
}
async function renameNote(from: string, to: string, hold = false, alone = false, raw = false) {
  const source = normalise(from)
  const target = normalise(to)
  if (source === target) return
  const tree = treeAt(source, target)
  if (tree) return renameInTree(tree, source, target, hold, alone)
  await paperFree(source, target, hold)
  if (!raw && spaceOf(source) !== spaceOf(target) && (await stillAway(source))) {
    throw new Error(NOT_HERE)
  }
  if (await holds(target, raw)) throw new Error('something already lives there')
  const pictures = await moveAssets(source, target)
  const rows = await rowsOf((await files.paths()).filter(within(source)), files.get)
  if (!rows.length && pictures) {
    if (isPdf(source) && !alone) await moveHighlights(source, target)
    return
  }
  if (!rows.length && keptAway.under(source).length) return
  if (!rows.length) throw new Error('nothing to rename')
  await files.move(
    rows.map((row) => ({ ...row, path: target + row.path.slice(source.length), modified: now() })),
    rows.map((row) => row.path),
  )
  if (isPages(source)) await renamePaper(paperOf(source), paperOf(target), !alone)
}
async function stillAway(source: string): Promise<boolean> {
  const away = keptAway.under(source)
  if (!away.length) return false
  const here = new Set(await files.paths())
  return away.some((one) => !here.has(normalise(one.path)))
}
async function renameInTree(tree: TreeRows, source: string, target: string, hold: boolean, alone: boolean) {
  await paperFree(source, target, hold)
  if (!(await stats.holds(source))) throw new Error('nothing to rename')
  await tree.move(source, target)
  if (isPdf(source) && !alone) await besideInTree(tree, sidecarOf(source), sidecarOf(target))
  if (isPages(source)) {
    const paper = paperOf(source)
    if ((await besideInTree(tree, paper, paperOf(target))) && !alone) {
      await besideInTree(tree, sidecarOf(paper), sidecarOf(paperOf(target)))
    }
  }
}
async function besideInTree(tree: TreeRows, source: string, target: string): Promise<boolean> {
  if (!(await stats.holds(source)) || (await stats.holds(target))) return false
  await tree.move(source, target)
  return true
}
async function paperInTheWay(source: string, target: string): Promise<string | null> {
  if (isPages(target)) {
    const paper = paperOf(target)
    const own = paperOf(source) === paper
    return (await files.get(source)) && !own && (await assets.get(paper)) ? paper : null
  }
  const holder = holderOf(target)
  return holder && (await files.get(holder)) ? holder : null
}
async function paperFree(source: string, target: string, hold = false) {
  const there = await paperInTheWay(source, target)
  if (there && !(hold && isPdf(target) && parent(source) === parent(target))) {
    throw new Error(`${there} is already there`)
  }
}
async function renamePaper(source: string, target: string, highlights = true) {
  const paper = await assets.get(source)
  if (!paper || (await assets.get(target))) return
  await assets.put({ ...paper, path: target, modified: now() })
  await assets.remove(source)
  if (highlights) await moveHighlights(source, target)
}
async function moveHighlights(source: string, target: string) {
  const side = await files.get(sidecarOf(source))
  if (side) await files.move([{ ...side, path: sidecarOf(target), modified: now() }], [side.path])
}
async function bringBackUnder(source: string) {
  if (!(await keptAway.bringBackUnder(source))) throw new Error(NOT_HERE)
}
async function copyPath(from: string, to: string) {
  const source = normalise(from)
  const target = normalise(to)
  if (target === source || target.startsWith(`${source}/`)) {
    throw new Error(`${source} cannot be copied into itself`)
  }
  if (await holds(target)) throw new Error('something already lives there')
  await paperFree(source, target)
  await bringBackUnder(source)
  const under = within(source)
  const copied = (one: string) => target + one.slice(source.length)
  const notes = await rowsOf((await files.paths()).filter(under), files.get)
  const pictures = await rowsOf((await assets.paths()).filter(under), assets.get)
  if (!notes.length && !pictures.length) throw new Error('nothing to copy')
  for (const row of notes) {
    await files.put({ ...row, path: copied(row.path), created: now(), modified: now() })
  }
  for (const row of pictures) await assets.put({ ...row, path: copied(row.path), modified: now() })
  await copyHeld(source, target)
}
async function rowsOf<T>(paths: readonly string[], get: (path: string) => Promise<T | undefined>) {
  const out: T[] = []
  for (const path of paths) {
    const row = await get(path)
    if (row) out.push(row)
  }
  return out
}
async function copyHeld(source: string, target: string) {
  if (isPages(source)) {
    const paper = await assets.get(paperOf(source))
    if (!paper || (await assets.get(paperOf(target)))) return
    await assets.put({ ...paper, path: paperOf(target), modified: now() })
    await copyHeld(paperOf(source), paperOf(target))
    return
  }
  const side = isPdf(source) ? await files.get(sidecarOf(source)) : undefined
  if (side) await files.put({ ...side, path: sidecarOf(target), created: now(), modified: now() })
}
async function removeFolder(path: string) {
  const base = normalise(path)
  const tree = treeAt(base)
  if (tree) {
    await tree.remove(base)
    return
  }
  const under = within(base)
  for (const one of (await files.paths()).filter(under)) await files.remove(one)
  for (const one of (await assets.paths()).filter(under)) await assets.remove(one)
}
async function removeEmptyFolder(path: string) {
  const base = normalise(path)
  const inside = (one: string) => one.startsWith(`${base}/`)
  const held = [...(await files.paths()), ...(await assets.paths())].filter(inside)
  if (held.some((one) => basename(one) !== KEEP)) return
  const tree = treeAt(base)
  if (tree) {
    if (await stats.holds(base)) await tree.remove(base)
    return
  }
  for (const one of held) await files.remove(one)
}
async function moveAssets(source: string, target: string): Promise<number> {
  const rows = await rowsOf((await assets.paths()).filter(within(source)), assets.get)
  for (const row of rows) {
    await assets.put({ ...row, path: target + row.path.slice(source.length), modified: now() })
    await assets.remove(row.path)
  }
  return rows.length
}
const TRASH = '/.trash'
const flagged = (apart: boolean, arrived: boolean) => ({
  ...(apart ? { apart } : {}),
  ...(arrived ? { arrived } : {}),
})
function entryOf(value: unknown): Trashed | null {
  if (!isRecord(value)) return null
  const { id, kind, name, from, trashedAt, apart, arrived } = value
  if (!isString(id) || !isString(kind) || !isString(name)) return null
  if (!isString(from) || !isNumber(trashedAt)) return null
  return { id, kind, name, from, trashedAt, ...flagged(apart === true, arrived === true) }
}
const keptTrash = async () => (await Promise.all(trees().map((tree) => tree.trash.list()))).flat()
const trashEntries = async () => [...(await ownTrash()), ...(await keptTrash())]
async function trashOf(id: string): Promise<TreeRows | null> {
  for (const tree of trees()) {
    if ((await tree.trash.list()).some((one) => one.id === id)) return tree
  }
  return null
}
async function ownTrash(): Promise<Trashed[]> {
  if (!keepsOwnRows()) return []
  const held = parsed((await meta.get('trash')) ?? null)
  if (!Array.isArray(held)) return []
  return held.map(entryOf).filter((one): one is Trashed => one !== null)
}
const TRASH_LOCK = 'orden:web-trash'
const TRASH_PATIENCE = 10_000
let trashTurn: Promise<unknown> = Promise.resolve()
function changeTrash(change: (entries: Trashed[]) => Trashed[]): Promise<void> {
  const run = () =>
    inTurn(
      () => TRASH_LOCK,
      async (turn) => saveTrash(change(await trashEntries()), turn),
      TRASH_PATIENCE,
    )
  const mine = trashTurn.then(run, run)
  trashTurn = mine.catch(() => undefined)
  return mine
}
function trashId(): string {
  return `${now()}-${crypto.randomUUID().slice(0, 8)}`
}
async function saveTrash(entries: Trashed[], turn: Turn) {
  const kept = new Set((await keptTrash()).map((one) => one.id))
  const left = JSON.stringify(entries.filter((one) => !kept.has(one.id)))
  await turn.write(() => meta.put('trash', left))
}
async function occupied(path: string, raw = false): Promise<boolean> {
  if (await files.get(path)) return true
  if (!raw && keptAway.under(path).length) return true
  return (await files.paths()).some((one) => one.startsWith(`${path}/`))
}
async function holds(path: string, raw = false): Promise<boolean> {
  if ((await occupied(path, raw)) || (await assets.get(path))) return true
  return (await assets.paths()).some((one) => one.startsWith(`${path}/`))
}
const freeSpot = (path: string, isFile: boolean) => firstSpot(path, isFile, async (one) => !(await taken(one)))
async function firstSpot(path: string, isFile: boolean, fits: (one: string) => Promise<boolean>): Promise<string> {
  if (await fits(path)) return path
  const folder = parent(path)
  const file = basename(path)
  const dot = file.lastIndexOf('.')
  const stem = isFile && dot > 0 ? file.slice(0, dot) : file
  const extension = isFile && dot > 0 ? file.slice(dot) : ''
  for (let counter = 2; ; counter++) {
    const candidate = join(folder, `${stem} ${counter}${extension}`)
    if (await fits(candidate)) return candidate
  }
}
async function taken(path: string): Promise<boolean> {
  if ((await holds(path)) || (await pairedTaken(path))) return true
  return isPdf(path) && !!(await files.get(sidecarOf(path)))
}
async function pairedTaken(path: string): Promise<boolean> {
  if (/\.pages\.pdf$/i.test(path)) return holds(path.slice(0, -'.pdf'.length))
  if (/\.pages$/i.test(path)) return holds(`${path}.pdf`)
  return false
}
async function trashItem(
  path: string,
  kind: string,
  alone = false,
  arrived = false,
  seen?: Held,
): Promise<Trashed | 'changed'> {
  const source = normalise(path)
  if (source === '/' || source.startsWith(TRASH)) throw new Error('that cannot be deleted')
  if (!(await holds(source))) {
    if (seen) return 'changed'
    throw new Error('nothing is there')
  }
  const id = trashId()
  const name = basename(source)
  const tree = treeAt(source)
  if (tree) {
    const beside: string[] = []
    if (isPdf(source) && !alone) beside.push(sidecarOf(source))
    if (isPages(source)) beside.push(paperOf(source), ...(alone ? [] : [sidecarOf(paperOf(source))]))
    const entry = { id: `internal-${id}`, kind, name, trashedAt: now(), ...flagged(alone, arrived) }
    if (await tree.trash.take(source, entry, beside, seen)) return { ...entry, from: source }
    if (seen) return 'changed'
    throw new Error('nothing is there')
  }
  if (kind !== 'space') await bringBackUnder(source)
  else if (!(await keptAway.bringBackUnder(source))) keptAway.letGoUnder(source)
  const entry = { id, kind, name, from: source, trashedAt: now(), ...flagged(alone, arrived) }
  if (kind === 'space' && !(await holds(source))) return entry
  const slot = `${TRASH}/${id}/${name}`
  if (!seen) await renameNote(source, slot, false, alone)
  else if (!(await takenInto(source, slot, seen, alone))) return 'changed'
  await changeTrash((entries) => [...entries, entry])
  return entry
}
async function takenInto(source: string, target: string, seen: Held, alone: boolean): Promise<boolean> {
  if (!(await swap(source, seen, null, target))) return false
  if (isPdf(source) && !alone) await moveHighlights(source, target)
  if (isPages(source)) await renamePaper(paperOf(source), paperOf(target), !alone)
  return true
}
async function trashWords(path: string, content: string): Promise<Trashed> {
  const source = normalise(path)
  if (source === '/' || source.startsWith(TRASH)) throw new Error('that cannot be deleted')
  const id = trashId()
  const name = basename(source)
  const tree = treeAt(source)
  if (tree) {
    const entry = { id: `internal-${id}`, kind: 'note', name, trashedAt: now() }
    await tree.trash.words(source, content, entry)
    return { ...entry, from: source }
  }
  await writeNote(`${TRASH}/${id}/${name}`, content)
  const entry = { id, kind: 'note', name, from: source, trashedAt: now() }
  await changeTrash((entries) => [...entries, entry])
  return entry
}
async function restoreTrash(id: string): Promise<string> {
  const entry = (await trashEntries()).find((one) => one.id === id)
  if (!entry) throw new Error('nothing to restore')
  const spot = async () =>
    entry.apart && (await rejoinsHighlights(entry.from))
      ? entry.from
      : await freeSpot(entry.from, entry.kind === 'note')
  const tree = await trashOf(id)
  if (tree) {
    const target = await spot()
    await tree.trash.restore(id, target)
    return target
  }
  const held = `${TRASH}/${entry.id}/${entry.name}`
  const forget = () => changeTrash((now) => now.filter((one) => one.id !== id))
  if (!(await holds(held))) {
    await forget()
    throw new Error('it is already gone')
  }
  const target = await spot()
  await renameNote(held, target)
  await forget()
  return target
}
async function rejoinsHighlights(pdf: string): Promise<boolean> {
  if (!isPdf(pdf) || (await holds(pdf)) || (await pairedTaken(pdf))) return false
  return !!(await files.get(sidecarOf(pdf)))
}
async function purgeTrash(which: (entry: Trashed) => boolean) {
  for (const { id } of (await trashEntries()).filter(which)) await purged(id)
}
async function purged(id: string) {
  const tree = await trashOf(id)
  if (tree) {
    await tree.trash.purge(id)
    return
  }
  await removeFolder(`${TRASH}/${id}`)
  await changeTrash((entries) => entries.filter((one) => one.id !== id))
}
async function spaceList() {
  const names = new Set<string>()
  const away = keptAway.all().map((one) => normalise(one.path))
  for (const path of [...(await files.paths()), ...away]) {
    const space = spaceOf(path)
    if (space !== '/' && !basename(space).startsWith('.')) names.add(space)
  }
  return [...names]
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
    .map((path) => ({ name: basename(path), path }))
}
async function spaceTags(root: string) {
  const base = normalise(root)
  const paths = (await files.paths()).filter((path) => under(base, path))
  const sizes = new Map<string, number>()
  for (const row of await stats.all()) {
    if (row.size !== undefined && under(base, row.path)) sizes.set(row.path, row.size)
  }
  const counts = new Map<string, number>()
  for (const chunk of chunksOf(paths, sizes, isMarkdown)) {
    for (const row of await files.between(chunk[0] ?? '', chunk.at(-1) ?? '')) {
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
async function scanLinks(root: string): Promise<SpaceLinks> {
  const base = normalise(root)
  const relative = (path: string) => path.slice(base === '/' ? 1 : base.length + 1)
  const notes: SpaceLinks['notes'] = []
  const beside: string[] = []
  const paths = (await files.paths()).filter((path) => under(base, path) && !hiddenUnder(base, path))
  const sizes = new Map<string, number>()
  const marked = new Map<string, PlaneMarks>()
  for (const row of await stats.all()) {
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
    for (const row of await files.between(chunk[0] ?? '', chunk.at(-1) ?? '')) {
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
  if (learnt.length) await stats.learn(learnt).catch(() => undefined)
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
  const pictures = (await assets.paths()).filter((path) => under(base, path) && !hiddenUnder(base, path))
  return {
    notes: notes.sort((a, b) => (a.path < b.path ? -1 : 1)),
    files: [...beside, ...pictures].map(relative).sort(),
  }
}
const KEEP_SNAPSHOTS = 40
async function snapshot(path: string, content: string) {
  const notePath = normalise(path)
  const last = await snapshots.newest(notePath)
  if (last?.content === content) return
  await snapshots.put({ notePath, content, taken_at: now(), size: content.length })
  const ids = await snapshots.idsOf(notePath)
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP_SNAPSHOTS))) {
    await snapshots.remove(id)
  }
}
async function purgeSnapshots(days: number): Promise<number> {
  const byNote = new Map<string, { id?: number; taken_at: number }[]>()
  for (const row of await snapshots.all()) {
    const note = byNote.get(row.notePath) ?? []
    note.push(row)
    byNote.set(row.notePath, note)
  }
  let dropped = 0
  for (const rows of byNote.values()) {
    const stale = new Set(
      staleSnapshots(
        rows.map((row) => row.taken_at),
        now(),
        days,
      ),
    )
    for (const row of rows) {
      if (row.id === undefined || !stale.has(row.taken_at)) continue
      await snapshots.remove(row.id)
      dropped++
    }
  }
  return dropped
}
const THEMES = 'themes/'
const THEME_ID = /^[a-z0-9][a-z0-9-]{0,38}$/
function themeKey(id: string): string {
  if (!THEME_ID.test(id)) throw new Error(`${id} is not a theme id`)
  return `${THEMES}${id}.css`
}
async function keysUnder(prefix: string): Promise<string[]> {
  return (await meta.keys()).filter((key): key is string => typeof key === 'string' && key.startsWith(prefix))
}
function humanise(stem: string): string {
  const spaced = stem.replace(/[-_]/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
async function listThemes(): Promise<{ id: string; name: string; path: string }[]> {
  return (await keysUnder(THEMES))
    .map((key) => {
      const stem = key.slice(THEMES.length).replace(/\.css$/, '')
      return { id: `file:${stem}`, name: humanise(stem), path: key }
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
}
const PAPERS = 'papers/'
const PAPER_LIMIT = 4 * 1024 * 1024
async function paperRecords(): Promise<{ key: string; path: string; size: number }[]> {
  return (await keysUnder(PAPERS)).flatMap((key) => {
    const rest = key.slice(PAPERS.length)
    const at = rest.indexOf(':')
    const size = Number(rest.slice(0, at))
    const path = rest.slice(at + 1)
    if (at < 1 || !Number.isFinite(size) || !path) return []
    return [{ key, path, size }]
  })
}
async function readPaperText(path: string): Promise<string> {
  const wanted = normalise(path)
  const found = (await paperRecords()).find((one) => one.path === wanted)
  return found ? ((await meta.get(found.key)) ?? '') : ''
}
function aPdf(path: string): void {
  if (!isPdf(path)) throw new Error(`${path} is not a PDF`)
}
async function writePaperText(path: string, content: string): Promise<void> {
  aPdf(path)
  if (content.length > PAPER_LIMIT) throw new Error(`${path} would keep too much`)
  const wanted = normalise(path)
  for (const one of await paperRecords()) {
    if (one.path === wanted) await meta.remove(one.key)
  }
  if (content) await meta.put(`${PAPERS}${content.length}:${wanted}`, content)
}
const SCRATCHPAD = '/.orden/Scratchpad.md'
const UNSUPPORTED: Record<string, unknown> = {
  has_pandoc: false,
  web_pass_fill: false,
  mcp_config: null,
  owner_can: false,
  write_log: null,
  read_log: '',
  log_dir: '',
  theme_dir: '',
  custom_css_path: '/custom.css',
  snippets_path: '/snippets.json',
}
interface Args {
  [key: string]: unknown
  path: string
  root: string
  from: string
  to: string
  name: string
  content: string
  id: string
  ids: string[]
  kind: string
  css: string
  secret: string
  base64: string
  notePath: string
  folder?: string
  start?: number
  most?: number
  days: number
  age: number
  modified: number
  created?: number
}
async function bringBack(path: string) {
  if (!(await keptAway.bringBack(path))) throw new Error(NOT_HERE)
}
function spaceNamed(name: string): string {
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used')
  return wanted
}
const there = ({ path, raw }: Args) => (raw !== true && keptAway.under(path).length > 0) || stats.holds(normalise(path))
const secretKey = (name: string) => `ai-key/${name}`
async function madeAt(path: string, next: Held): Promise<boolean> {
  const folder = parent(path)
  if (folder !== '/' && !(await stats.holds(folder))) await writeNote(join(folder, KEEP), '')
  return swap(path, null, next)
}
async function madeFresh(
  path: string,
  fresh: string,
  taken: unknown,
  make: (at: string) => Promise<boolean>,
): Promise<string | null> {
  const asked = normalise(fresh)
  const folder = parent(asked)
  const rest = normalise(path).slice(asked.length)
  const tried = new Set<string>()
  let name = basename(asked)
  for (;;) {
    const top = normalise(`${folder}/${name}`)
    const held = keptAway.under(top).length > 0 || (await stats.holds(top))
    if (!held && (await make(`${top}${rest}`))) return `${name}${rest}`
    if (taken === 'refuse') return null
    tried.add(name)
    name = freePath(basename(asked), (one) => tried.has(one))
  }
}
const COMMANDS: Record<string, (args: Args) => unknown> = {
  async read_note({ path, raw }) {
    const words = await noteAt(path, raw)
    if (words === null) throw new Error('no such note')
    return words
  },
  async look_note(args): Promise<Read> {
    const held = await heldAt(args.path, args.raw)
    if (!held) return (await there(args)) ? { kind: 'unread' } : { kind: 'gone' }
    const token = await tokenOf(held)
    return 'content' in held && !tooLarge(held.content)
      ? { kind: 'text', text: held.content, token }
      : { kind: 'unread', token }
  },
  read_file: ({ path, start = 0, most = Infinity, raw }) => readFile(path, start, most, raw),
  async write_note({ path, content, arrived, raw, fresh, taken, was }) {
    const asked = askedOf(path, was)
    if (typeof fresh === 'string') {
      if (asked) throw new Error(`${path} is new, so nothing was there to be read`)
      return madeFresh(path, fresh, taken, (at) => madeAt(at, noteHeld(at, content)))
    }
    if (arrived !== true && raw !== true && keptAway.at(path)) await bringBack(path)
    if (asked)
      return writtenOver(path, asked, { next: noteHeld(path, content), aside: true, arrived: arrived === true, raw })
    if (await unreadAt(path)) await trashItem(path, 'note', true, arrived === true)
    await writeNote(path, content)
    return null
  },
  async file_stamp({ path }) {
    const at = normalise(path)
    const words = await files.get(at)
    if (words) {
      const len = new TextEncoder().encode(words.content).byteLength
      return { modified: words.modified, created: words.created, len }
    }
    const asset = await assets.get(at)
    if (!asset) return null
    return { modified: asset.modified, created: asset.modified, len: fromBase64(asset.data).byteLength }
  },
  async set_file_times({ path, modified, created }) {
    const at = normalise(path)
    const words = await files.get(at)
    if (words) return files.put({ ...words, modified, created: created ?? words.created })
    const asset = await assets.get(at)
    if (asset) return assets.put({ ...asset, modified })
    throw new Error(`no file at ${path}`)
  },
  async write_bytes({ path, bytes, base64, raw, fresh, taken, was }) {
    const asked = askedOf(path, was)
    const data = bytes instanceof Uint8Array ? toBase64(bytes) : base64
    if (typeof fresh === 'string') {
      if (asked) throw new Error(`${path} is new, so nothing was there to be read`)
      return madeFresh(path, fresh, taken, (at) => madeAt(at, bytesHeld(at, data)))
    }
    if (asked) return writtenOver(path, asked, { next: bytesHeld(path, data), aside: false, arrived: false, raw })
    await writeBytes(path, data, assetType(path))
    return null
  },
  async delete_note({ path, was }) {
    const asked = askedOf(path, was)
    const seen = asked && (await seenAt(path, asked))
    if (seen === 'changed') return seen
    if (seen && !(await swap(normalise(path), seen, null))) return 'changed'
    if (!seen) {
      await files.remove(normalise(path))
      await assets.remove(normalise(path))
    }
    if (isPdf(path)) await files.remove(sidecarOf(path))
    if (isPages(path)) {
      await assets.remove(paperOf(normalise(path)))
      await files.remove(sidecarOf(paperOf(path)))
    }
    return null
  },
  async rename_note({ from, to, hold, alone, raw }) {
    await renameNote(from, to, hold === true, alone === true, raw === true)
  },
  async copy_path({ from, to }) {
    await copyPath(from, to)
  },
  async create_folder({ path }) {
    await writeNote(join(path, KEEP), '')
  },
  async fresh_folder({ path }) {
    const name = await madeFresh(path, path, 'next', (at) => writeNote(join(at, KEEP), '').then(() => true))
    return normalise(`${parent(normalise(path))}/${name}`)
  },
  delete_folder: ({ path }) => removeFolder(path),
  remove_empty_folder: ({ path }) => removeEmptyFolder(path),
  read_tree: ({ root, options, raw }) => tree(root, options ?? {}, raw === true),
  path_exists: there,
  file_there: there,
  held_at: async ({ path }) =>
    (await stats.holds(normalise(path)))
      ? { root: spaceOf(normalise(path)), written: spaceOf(normalise(path)), path }
      : null,
  root_there: there,
  async root_identity() {
    const known = await meta.get('identity')
    if (known !== undefined) return known
    await meta.change('identity', (was) => was ?? crypto.randomUUID())
    return (await meta.get('identity')) ?? null
  },
  async let_go_note({ path }) {
    await files.remove(normalise(path))
  },
  space_tags: ({ root }) => spaceTags(root),
  scan_links: ({ root }) => scanLinks(root),
  spaces_root: () => '/',
  list_spaces: spaceList,
  async create_space(args) {
    const wanted = spaceNamed(args.name)
    const taken = new Set((await spaceList()).map((space) => space.name))
    let name = wanted
    let counter = 2
    while (taken.has(name)) name = `${wanted} ${counter++}`
    await writeNote(join('/', `${name}/${KEEP}`), '')
    return { name, path: `/${name}` }
  },
  async rename_space(args) {
    const wanted = spaceNamed(args.name)
    const target = `/${wanted}`
    const from = normalise(args.from)
    if (from !== target) {
      if (await holds(target)) throw new Error('something already lives there')
      keptAway.letGoUnder(from, target)
      if (await holds(from, true)) await renameNote(from, target, false, false, true)
      await changeTrash((entries) => {
        const gone = entries
          .filter((one) => one.kind === 'space' && one.from === from)
          .map((one) => one.trashedAt)
          .reduce((high, one) => Math.max(high, one), -Infinity)
        const follows = (one: Trashed) => one.from.startsWith(`${from}/`) && one.trashedAt > gone
        return entries.map((one) => (follows(one) ? { ...one, from: `${target}${one.from.slice(from.length)}` } : one))
      })
    }
    return { name: wanted, path: target }
  },
  delete_space: ({ path }) => removeFolder(path).then(() => keptAway.letGoUnder(path)),
  async trash_item({ path, kind, alone, arrived, was }) {
    const asked = askedOf(path, was)
    const seen = asked && (await seenAt(path, asked))
    if (seen === 'changed') return seen
    return trashItem(path, kind, alone === true, arrived === true, seen)
  },
  trash_words: ({ path, content }) => trashWords(path, content),
  list_trash: async () => (await trashEntries()).sort((a, b) => b.trashedAt - a.trashedAt),
  restore_trash: ({ id }) => restoreTrash(id),
  purge_trash: ({ ids }) => purgeTrash((one) => ids.includes(one.id)),
  purge_trash_older_than: ({ age }) => {
    const cutoff = now() - age
    return purgeTrash((one) => one.trashedAt < cutoff)
  },
  async save_asset(args) {
    const bytes = args.bytes instanceof Uint8Array ? args.bytes : Uint8Array.from(args.bytes as number[])
    const given = (args.name || `pasted-${now()}.png`).replace(/[/\\]/g, '-')
    const name = isReserved(given) ? `_${given}` : given
    const relative = (args.folder ?? 'assets').replace(/^\/+|\/+$/g, '')
    const folder = join(parent(args.notePath), relative)
    const space = spaceOf(args.notePath)
    if (folder !== space && !under(space, folder)) {
      throw new Error(`${relative} is not a folder inside the space`)
    }
    const data = toBase64(bytes)
    const same = async (one: string) =>
      args.fresh !== true && (await assets.get(one))?.data === data && !(isPdf(one) && (await pairedTaken(one)))
    const target = await firstSpot(
      join(folder, name),
      true,
      async (one) => (await same(one)) || (!(await taken(one)) && (await madeAt(one, bytesHeld(one, data)))),
    )
    const file = basename(target)
    return relative ? `${relative}/${file}` : file
  },
  async read_highlights({ path }) {
    aPdf(path)
    return (await textRow(sidecarOf(path)))?.content ?? ''
  },
  async write_highlights({ path, content }) {
    aPdf(path)
    if (content) await writeNote(sidecarOf(path), content)
    else await files.remove(sidecarOf(path))
  },
  read_paper_text: ({ path }) => readPaperText(path),
  write_paper_text: ({ path, content }) => writePaperText(path, content),
  list_paper_texts: async () => (await paperRecords()).map(({ path, size }) => ({ path, size })),
  async read_asset({ path }) {
    const words = readsAsText(path) ? await textRow(path) : undefined
    if (words) {
      const data = toBase64(new TextEncoder().encode(words.content))
      return `data:${assetType(path)};base64,${data}`
    }
    const row = await assets.get(normalise(path))
    if (!row) throw new Error('no such image')
    return `data:${assetType(path, row.type)};base64,${row.data}`
  },
  snapshot_note: ({ path, content }) => snapshot(path, content),
  list_snapshots: async ({ path }) =>
    (await snapshots.forNote(normalise(path)))
      .sort((a, b) => b.taken_at - a.taken_at)
      .map((row) => ({
        path: String(row.id),
        taken_at: row.taken_at,
        size: row.size,
      })),
  async read_snapshot({ path }) {
    const id = Number(path)
    return (Number.isInteger(id) ? await snapshots.get(id) : undefined)?.content ?? ''
  },
  purge_snapshots: ({ days }) => purgeSnapshots(days),
  list_themes: listThemes,
  read_theme: async ({ path }) => (await meta.get(path)) ?? '',
  async write_theme({ id, css }) {
    const key = themeKey(id)
    await meta.put(key, css)
    return key
  },
  async remove_theme({ id }) {
    await meta.remove(themeKey(id))
  },
  read_custom_css: async () => (await meta.get('custom.css')) ?? '',
  read_snippets: async () => (await meta.get('snippets.json')) ?? '{}',
  async scratchpad_path() {
    if (await files.get(SCRATCHPAD)) return SCRATCHPAD
    const { carryScratchpad } = await import('./carry-scratchpad')
    const path = await carryScratchpad(SCRATCHPAD, {
      read: async (at) => (await textRow(at))?.content ?? null,
      write: writeNote,
      remove: (at) => files.remove(at),
    })
    if (path === SCRATCHPAD && !(await files.get(SCRATCHPAD))) await writeNote(SCRATCHPAD, '')
    return path
  },
  new_window: () => void window.open(location.href, '_blank'),
  show_window: () => window.focus(),
  secret_read: async ({ name }) => (await meta.get(secretKey(name))) ?? null,
  async secret_write({ name, secret }) {
    await meta.put(secretKey(name), secret)
  },
  async secret_forget({ name }) {
    await meta.remove(secretKey(name))
  },
}
export async function webInvoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const run = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined
  if (run) return (await run(args as Args)) as T
  if (command in UNSUPPORTED) return UNSUPPORTED[command] as T
  throw new Error(`${command} is not available in the browser`)
}
export async function seed(): Promise<boolean> {
  if (await wasSeeded()) return false
  if ((await files.paths()).length) {
    await markSeeded()
    return false
  }
  await writeNote(WELCOME_PATH, WELCOME)
  await markSeeded()
  markSeedSpace(`/${WELCOME_SPACE}`)
  return true
}
