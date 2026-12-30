import {
  assetType,
  basename,
  fromBase64,
  isPages,
  isPdf,
  isRecord,
  isString,
  join,
  normalise,
  parent,
  safeName,
  samePath,
  sha256,
  spaceOf,
  toBase64,
  under,
} from '../../../platform/src/api'
import { holderOf, paperOf, PDF_SIDECAR } from '@orden/markdown/links'
import { freePath, numbered } from '@orden/markdown/paths'
import {
  type Read,
  type SpaceLook,
  type Token,
  tokenFor,
  type Took,
  unawaited,
  WELCOME,
  WELCOME_PATH,
  WELCOME_SPACE,
} from '@orden/contracts'
import { keptAway, NOT_HERE } from '../../../away/src/api'
import { keptForGood } from '../../../kept-for-good/src/api'
import { markSeeded, markSeedSpace, wasSeeded } from '../../../seeded/src/api'
import { staleSnapshots } from '../../../snapshots/src/api'
import { listStamps, scanLinks, spaceList, tree } from './listing'
import { unmarked } from './reads'
import {
  dropSeen,
  lookAt,
  everyRows,
  type Held,
  type Listing,
  meta,
  type Row,
  type Rows,
  rowsAt,
  snapshots,
  TAKEN,
  TRASH,
  type Trashed,
} from './store'

const now = () => Date.now()
export const MOST_NOTE_BYTES = 64 * 1024 * 1024
export const TOO_LARGE = 'that note is too large'
const sizeOf = (words: string) => new TextEncoder().encode(words).byteLength
const tooLarge = (words: string) => words.length * 3 > MOST_NOTE_BYTES && sizeOf(words) > MOST_NOTE_BYTES
const isNote = (held: Held): held is { content: string } => 'content' in held && !tooLarge(held.content)
const sidecarOf = (path: string) => `${normalise(path)}${PDF_SIDECAR}`
export function besideOf(path: string, alone = false): string[] {
  const paper = paperOf('')
  const all = isPages(path) ? [paper, `${paper}${PDF_SIDECAR}`] : isPdf(path) ? [PDF_SIDECAR] : []
  return alone ? all.filter((rest) => rest === paper) : all
}
async function bringBack(path: string) {
  if (!(await keptAway.bringBack(path))) throw new Error(NOT_HERE)
}
async function rowAt(path: string, raw?: unknown): Promise<Row | undefined> {
  const at = normalise(path)
  const row = await rowsAt(at).at(at)
  if (row || raw === true || !keptAway.at(path)) return row
  await bringBack(path)
  return rowsAt(at).at(at)
}
async function held(path: string, raw?: unknown): Promise<boolean> {
  const at = normalise(path)
  return (raw !== true && keptAway.under(at).length > 0) || rowsAt(at).holds(at)
}
function rowsOf(from: string, to: string): Rows {
  const rows = rowsAt(from)
  if (rows !== rowsAt(to)) throw new Error(`${from} and ${to} are kept apart`)
  return rows
}
function pieceOf(base64: string, start: number, most: number): Uint8Array {
  const group = Math.floor(start / 3)
  const bytes = fromBase64(base64.slice(group * 4, Math.ceil((start + most) / 3) * 4))
  return bytes.slice(start - group * 3, start - group * 3 + most)
}
const tokenOf = async (row: Held): Promise<Token> =>
  'content' in row ? () => row.content : tokenFor(await sha256(''), await sha256(fromBase64(row.data)))
type Asked = 'none' | { token: Token | null }
function askedOf(path: string, was: unknown): Asked | undefined {
  if (was === undefined || was === null || was === 'none') return was ?? undefined
  const token = isRecord(was) ? (was.token ?? null) : undefined
  if (token === null || isString(token) || typeof token === 'function') return { token: token as Token }
  throw new Error(`${path} came with a was that is not understood`)
}
function read(path: string, asked: Asked | undefined): Asked {
  if (asked) return asked
  throw new Error(`${path} came without what was read there`)
}
async function readAs(path: string, token: Token | null, raw?: unknown): Promise<Held | null> {
  if (token === null) return null
  if (typeof token === 'function') return { content: token() }
  const row = await rowAt(path, raw)
  return row && (await tokenOf(row)) === token ? row : null
}
async function seenAt(path: string, asked: Asked): Promise<Held | 'changed'> {
  if (asked !== 'none') return (await readAs(path, asked.token)) ?? 'changed'
  if (await held(path)) return 'changed'
  throw new Error(`nothing is at ${path}`)
}
async function looked(path: string, raw?: unknown): Promise<Read> {
  const row = await rowAt(path, raw)
  if (!row) return (await held(path, raw)) ? { kind: 'unread' } : { kind: 'gone' }
  return isNote(row) ? { ...(await standing(row)), kind: 'text', text: unmarked(row.content) } : standing(row)
}
const standing = async (row: Row) => ({ kind: 'unread' as const, token: await tokenOf(row) })
async function nowAt(path: string): Promise<Read> {
  const now = await looked(path, true)
  return now.kind === 'gone' && (await held(path)) ? { kind: 'unread' } : now
}
const saidBy = (token: Token | null | undefined) => (typeof token === 'function' ? token() : (token ?? null))
const standsIn = (asked: Asked, now: Read) =>
  asked === 'none'
    ? now.kind === 'gone'
    : now.kind !== 'gone' && saidBy(asked.token) !== null && saidBy(asked.token) === saidBy(now.token)
async function answered<T>(
  path: string,
  asked: Asked | undefined,
  act: () => Promise<{ made?: T; row?: Row } | 'changed'>,
): Promise<Took<T>> {
  try {
    const landed = await act()
    if (landed === 'changed') return { took: false, now: await nowAt(path) }
    const { row, ...made } = landed
    return { took: true, now: row ? await standing(row) : { kind: 'gone' }, ...made }
  } catch (error) {
    const now = await nowAt(path).catch((): Read => ({ kind: 'unread' }))
    const why = error instanceof Error ? error.message : String(error)
    return { took: asked && standsIn(asked, now) ? false : null, now, why }
  }
}
async function writtenOver(
  { path, raw, arrived }: Args,
  asked: Asked,
  next: Held,
  aside: boolean,
): Promise<Row | null> {
  const at = normalise(path)
  const rows = rowsAt(at)
  if (asked === 'none') {
    if (keptAway.under(at).some((one) => raw !== true || normalise(one.path) !== at)) return null
    const row = await rows.swap(at, null, next)
    if (!row && parent(at) !== '/' && !(await rows.holds(parent(at)))) throw new Error(`there is no folder for ${path}`)
    return row
  }
  const seen = await readAs(at, asked.token, raw)
  if (!seen) return null
  if (!aside || isNote(seen)) return rows.swap(at, seen, next)
  if ((await trashItem(at, 'note', true, arrived === true, seen)) === 'changed') return null
  return rows.swap(at, null, next, true)
}
async function renameNote(from: string, to: string, hold: boolean, alone: boolean, raw: boolean) {
  const source = normalise(from)
  const target = normalise(to)
  if (source === target) throw new Error(TAKEN)
  await paperFree(source, target, hold)
  if (!raw) {
    if (spaceOf(source) !== spaceOf(target) && (await stillAway(source))) throw new Error(NOT_HERE)
    if (keptAway.under(target).length) throw new Error(TAKEN)
  }
  if (await rowsOf(source, target).move(source, target, besideOf(source, alone))) return
  if (!keptAway.under(source).length) throw new Error('nothing to rename')
}
async function stillAway(source: string): Promise<boolean> {
  for (const one of keptAway.under(source)) if (!(await held(one.path, true))) return true
  return false
}
async function paperFree(source: string, target: string, hold = false) {
  const other = isPages(target) && isPages(source) ? paperOf(target) : holderOf(target)
  if (!other || !(await held(other, true))) return
  if (hold && isPdf(target) && parent(source) === parent(target)) return
  throw new Error(`${other} is already there`)
}
async function copyPath(from: string, to: string) {
  const source = normalise(from)
  const target = inASpace(to)
  if (await held(target)) throw new Error(TAKEN)
  await paperFree(source, target)
  if (!(await keptAway.bringBackUnder(source))) throw new Error(NOT_HERE)
  if (!(await rowsOf(source, target).copy(source, target, besideOf(source)))) throw new Error('nothing to copy')
}
const counted = (path: string, isFile: boolean, counter: number) =>
  isFile ? numbered(path, counter) : counter === 1 ? path : `${path} ${counter}`
async function firstSpot(path: string, isFile: boolean, fits: (one: string) => Promise<boolean>): Promise<string> {
  for (let counter = 1; ; counter++) {
    const candidate = counted(path, isFile, counter)
    if (await fits(candidate)) return candidate
  }
}
const pairOf = (path: string) => holderOf(path) ?? (isPages(path) ? paperOf(path) : null)
function claimed(path: string, apart = false): string[] {
  const pair = pairOf(path)
  return [path, ...(pair === null ? [] : [pair]), ...(isPdf(path) && !apart ? [sidecarOf(path)] : [])]
}
async function taken(path: string): Promise<boolean> {
  for (const one of claimed(path)) if (await held(one)) return true
  return false
}
async function pairedTaken(path: string): Promise<boolean> {
  const pair = pairOf(path)
  return pair !== null && (await held(pair))
}
export function inASpace(path: string): string {
  const at = normalise(path)
  if (at === spaceOf(at)) throw new Error(`${path} is not in a space`)
  return at
}
const isHalfSpace = (path: string) => /^\/\.[^/]+\.orden\.tmp$/.test(normalise(path))
function aSpace(path: string): string {
  const at = normalise(path)
  if (at === '/' || at !== spaceOf(at) || basename(at).startsWith('.')) throw new Error(`${path} is not a space`)
  return at
}
function deletable(path: string): string {
  const source = normalise(path)
  if (source === '/' || source.startsWith(TRASH)) throw new Error('that cannot be deleted')
  return source
}
const newItem = (source: string, kind: string) => ({
  id: `${now()}-${crypto.randomUUID().slice(0, 8)}`,
  kind,
  name: basename(source),
  trashedAt: now(),
})
async function trashItem(
  path: string,
  kind: string,
  alone = false,
  arrived = false,
  seen?: Held,
): Promise<Trashed | 'changed'> {
  const source = deletable(path)
  const item = { ...newItem(source, kind), ...(alone ? { apart: true } : {}), ...(arrived ? { arrived } : {}) }
  if (!(await keptAway.bringBackUnder(source))) {
    if (kind !== 'space') throw new Error(NOT_HERE)
    keptAway.letGoUnder(source)
    if (!(await held(source))) return { ...item, from: source }
  }
  const entry = await rowsAt(source).trash.take(source, item, besideOf(source, alone), seen)
  if (entry) return entry
  if (seen) return 'changed'
  throw new Error('nothing is there')
}
async function dropHalf(path: string): Promise<void> {
  const at = isHalfSpace(path) ? normalise(path) : inASpace(path)
  if (!basename(at).endsWith('.orden.tmp')) throw new Error(`${path} is not a half copy`)
  const rows = rowsAt(at)
  const listing: Record<string, number> = {}
  for (const one of await rows.stats(at)) listing[one.path.slice(at.length + 1).replace(/\.keep$/, '')] = one.modified
  if (!(await rows.remove(at, listing))) throw new Error(`${path} was written to`)
}
async function listedGone(path: string, listing: Listing): Promise<boolean> {
  const source = deletable(path)
  if (!(await held(source)) || (await rowAt(source, true)) || !(await rowsAt(source).remove(source, listing)))
    return false
  keptAway.letGoUnder(source)
  return true
}
async function restoreTrash(id: string): Promise<string> {
  for (const { trash } of everyRows()) {
    const entry = (await trash.list()).find((one) => one.id === id)
    if (!entry) continue
    const { from, kind, apart } = entry
    const spaces = kind === 'space' ? await spaceList() : []
    const back = await trash.restore(id, (counter) => {
      const path = counted(from, kind === 'note', counter)
      const clear = kind === 'space' ? [path] : claimed(path, apart && counter === 1)
      const elsewhere =
        clear.some((one) => keptAway.under(one).length) || spaces.some((one) => samePath(one.path, path))
      return elsewhere ? null : { path, clear }
    })
    if (back !== null) return back
    throw new Error('it is already gone')
  }
  throw new Error('nothing to restore')
}
async function purgeTrash(which: (entry: Trashed) => boolean) {
  for (const { trash } of everyRows()) {
    for (const { id } of (await trash.list()).filter(which)) await trash.purge(id)
  }
}
const KEEP_SNAPSHOTS = 40
const THEMES = 'themes/'
const MOST_THEME_BYTES = 64 * 1024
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
const FORMER_SCRATCHPAD = '/.nib/Scratchpad.md'
const UNSUPPORTED: Record<string, unknown> = {
  web_pass_fill: false,
  owner_can: false,
}
interface Args {
  moves: readonly { from: string; to: string }[]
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
  look: SpaceLook
  of: string
}
function spaceNamed(name: string): string {
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used')
  return wanted
}
const spaceTaken = async (path: string, but?: string): Promise<boolean> =>
  (await held(path)) || (await spaceList()).some((one) => one.path !== but && samePath(one.path, path))
const there = ({ path, raw }: Args) => held(path, raw)
const secretKey = (name: string) => `ai-key/${name}`
const madeAt = (path: string, next: Held) => rowsAt(path).swap(path, null, next, true)
async function madeFresh<T>(
  path: string,
  fresh: string,
  taken: unknown,
  make: (at: string) => Promise<T | null>,
): Promise<{ made: string; row: T } | null> {
  const asked = normalise(fresh)
  const folder = parent(asked)
  const rest = normalise(path).slice(asked.length)
  const tried = new Set<string>()
  let name = basename(asked)
  for (;;) {
    const top = normalise(`${folder}/${name}`)
    const row = (await held(top)) ? null : await make(`${top}${rest}`)
    if (row !== null) return { made: `${name}${rest}`, row }
    if (taken === 'refuse') return null
    tried.add(name)
    name = freePath(basename(asked), (one) => tried.has(one))
  }
}
async function written(args: Args, next: Held, aside: boolean): Promise<Took> {
  const { path, was, arrived, raw } = args
  if (isRecord(was) && isString(was.fresh)) {
    const { fresh, taken } = was
    const make = (at: string) => madeAt(at, next)
    return answered(path, undefined, async () => (await madeFresh(path, fresh, taken, make)) ?? 'changed')
  }
  const asked = read(path, askedOf(path, was))
  return answered(path, asked, async () => {
    if (aside && arrived !== true && raw !== true && keptAway.at(path)) await bringBack(path)
    const row = await writtenOver(args, asked, next, aside)
    return row ? { row } : 'changed'
  })
}
const COMMANDS: Record<string, (args: Args) => unknown> = {
  async read_note({ path, raw }) {
    const row = await rowAt(path, raw)
    if (!row || !('content' in row)) throw new Error('no such note')
    if (!isNote(row)) throw new Error(TOO_LARGE)
    return unmarked(row.content)
  },
  look_note: ({ path, raw }) => looked(path, raw),
  async read_file({ path, start = 0, most = Infinity, raw }) {
    const row = await rowAt(path, raw)
    if (!row) throw new Error(`no file at ${path}`)
    if ('data' in row) return pieceOf(row.data, start, most).buffer
    return new TextEncoder().encode(row.content).slice(start, start + most).buffer
  },
  write_note: (args) => written(args, { content: args.content }, true),
  async file_stamp({ path }) {
    const row = await rowAt(path, true)
    if (!row) return null
    if ('data' in row) {
      return { modified: row.modified, created: row.modified, len: fromBase64(row.data).byteLength }
    }
    return { modified: row.modified, created: row.created, len: sizeOf(row.content) }
  },
  set_file_times: ({ path, modified, created }) => rowsAt(path).stamp(normalise(path), modified, created),
  write_bytes: (args) =>
    written(args, { data: args.bytes instanceof Uint8Array ? toBase64(args.bytes) : args.base64 }, false),
  async delete_note({ path, was }) {
    const asked = read(path, askedOf(path, was))
    return answered(path, asked, async () => {
      if (asked === 'none') return (await held(path, true)) ? 'changed' : {}
      const seen = await readAs(path, asked.token)
      return seen && (await rowsAt(path).drop(normalise(path), besideOf(path), seen)) ? {} : 'changed'
    })
  },
  rename_note: async ({ from, to, hold, alone, raw }) =>
    renameNote(inASpace(from), inASpace(to), hold === true, alone === true, raw === true),
  copy_path: ({ from, to }) => copyPath(from, to),
  async create_folder({ path }) {
    await rowsAt(path).mkdir(normalise(path))
  },
  async fresh_folder({ path }) {
    const fresh = await madeFresh(path, path, 'next', async (at) => (await rowsAt(at).mkdir(at)) || null)
    return normalise(`${parent(normalise(path))}/${fresh?.made}`)
  },
  delete_folder: ({ path }) => dropHalf(path),
  remove_empty_folder: async ({ path }) => ((await rowsAt(path).remove(inASpace(path), {})) ? null : 'filled'),
  read_tree: ({ root, options, raw }) => tree(root, options ?? {}, raw === true),
  path_exists: there,
  file_there: there,
  gone_from: async ({ path, names, raw }) => {
    const stand = await Promise.all((names as string[]).map((name) => held(`${path}/${name}`, raw)))
    return (names as string[]).filter((_, at) => !stand[at])
  },
  unshown_in: () => [],
  held_at: async ({ path }) => {
    const root = spaceOf(normalise(path))
    return (await held(path, true)) ? { root, written: root, path } : null
  },
  root_there: async ({ path, raw }) => !keptAway.at(path) && (await held(path, raw)) && !(await rowAt(path, true)),
  async root_identity(args) {
    if (!(await there(args))) return null
    const known = await meta.get('identity')
    if (known !== undefined) return known
    await meta.change('identity', (was) => was ?? crypto.randomUUID())
    return (await meta.get('identity')) ?? null
  },
  async let_go_note({ path, was }) {
    const at = normalise(path)
    const asked = read(at, askedOf(at, was))
    const seen = asked !== 'none' && (await readAs(at, asked.token, true))
    return !!seen && rowsAt(at).drop(at, [], seen)
  },
  scan_links: ({ root }) => scanLinks(root),
  list_stamps: ({ root }) => listStamps(root),
  spaces_root: () => '/',
  list_spaces: spaceList,
  async create_space(args) {
    const wanted = spaceNamed(args.name)
    const name = basename(
      await firstSpot(`/${wanted}`, false, async (at) => !(await spaceTaken(at)) && rowsAt(at).mkdir(at)),
    )
    return { name, path: `/${name}` }
  },
  async rename_space(args) {
    const wanted = `/${spaceNamed(args.name)}`
    const half = isHalfSpace(args.from)
    const from = half ? normalise(args.from) : aSpace(args.from)
    if (!(await held(from))) throw new Error(`${args.from} is not a space`)
    const path = half ? await firstSpot(wanted, false, async (at) => !(await spaceTaken(at))) : wanted
    const name = basename(path)
    if (from === path) return { name, path }
    if (await spaceTaken(path, from)) throw new Error(TAKEN)
    await rowsAt(from).move(from, path, [])
    keptAway.letGoUnder(from, path)
    return { name, path }
  },
  look_space: ({ path }) => lookAt(aSpace(path)),
  drop_space: ({ path, look, of }) => dropSeen(aSpace(path), look, of),
  async trash_item({ path, kind, alone, arrived, was, held: listing }) {
    const asked = askedOf(path, was)
    const source = kind === 'space' ? path : inASpace(path)
    return answered<Trashed>(path, asked, async () => {
      if (isRecord(listing) && (await listedGone(source, listing as Listing))) return {}
      const seen = asked && (await seenAt(path, asked))
      const made = seen === 'changed' ? seen : await trashItem(source, kind, alone === true, arrived === true, seen)
      return made === 'changed' ? made : { made }
    })
  },
  trash_words: ({ path, content }) => {
    const source = deletable(path)
    return rowsAt(source).trash.words(source, content, newItem(source, 'note'))
  },
  list_trash: async () =>
    (await Promise.all(everyRows().map((rows) => rows.trash.list()))).flat().sort((a, b) => b.trashedAt - a.trashedAt),
  restore_trash: ({ id }) => restoreTrash(id),
  purge_trash: ({ ids }) => purgeTrash((one) => ids.includes(one.id)),
  purge_trash_older_than: ({ age }) => {
    const cutoff = now() - age
    return purgeTrash((one) => one.trashedAt < cutoff)
  },
  async save_asset(args) {
    const bytes = args.bytes instanceof Uint8Array ? args.bytes : Uint8Array.from(args.bytes as number[])
    const name = (args.name || `pasted-${now()}.png`).replace(/[/\\]/g, '-')
    const relative = (args.folder ?? 'assets').replace(/^\/+|\/+$/g, '')
    const folder = join(parent(args.notePath), relative)
    const space = spaceOf(args.notePath)
    if (folder !== space && !under(space, folder)) {
      throw new Error(`${relative} is not a folder inside the space`)
    }
    const data = toBase64(bytes)
    const same = async (one: string) => {
      const row = args.fresh === true ? undefined : await rowAt(one, true)
      return !!row && 'data' in row && row.data === data && !(isPdf(one) && (await pairedTaken(one)))
    }
    const target = await firstSpot(
      join(folder, name),
      true,
      async (one) => (await same(one)) || (!(await taken(one)) && !!(await madeAt(one, { data }))),
    )
    const file = basename(target)
    return relative ? `${relative}/${file}` : file
  },
  read_paper_text: ({ path }) => readPaperText(path),
  write_paper_text: ({ path, content }) => writePaperText(path, content),
  list_paper_texts: async () => (await paperRecords()).map(({ path, size }) => ({ path, size })),
  async read_asset({ path }) {
    const row = await rowAt(path, true)
    if (!row) throw new Error('no such image')
    const [type, data] =
      'data' in row
        ? [assetType(path, row.type), row.data]
        : [assetType(path), toBase64(new TextEncoder().encode(row.content))]
    return `data:${type};base64,${data}`
  },
  async snapshot_note({ path, content }) {
    const version = { notePath: normalise(path), content, taken_at: now(), size: sizeOf(content) }
    if (content.trim()) await snapshots.add(version, KEEP_SNAPSHOTS)
  },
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
    const version = Number.isInteger(id) ? await snapshots.get(id) : undefined
    if (!version) throw new Error(`${path} is not a kept version of a note`)
    return version.content
  },
  rehome_snapshots: ({ moves }) =>
    snapshots.rehome(moves.map(({ from, to }) => ({ from: normalise(from), to: normalise(to) }))),
  purge_snapshots: ({ days }) => snapshots.prune((histories) => staleSnapshots(histories, days)),
  list_themes: listThemes,
  async read_theme({ path }) {
    const css = path.startsWith(THEMES) ? await meta.get(path) : undefined
    if (css === undefined) throw new Error(`${path} is not one of Orden's own stylesheets`)
    return css
  },
  async write_theme({ id, css }) {
    const key = themeKey(id)
    if (sizeOf(css) > MOST_THEME_BYTES) throw new Error('that stylesheet is larger than a theme')
    await meta.put(key, css)
    return key
  },
  async remove_theme({ id }) {
    await meta.remove(themeKey(id))
  },
  read_custom_css: async () => (await meta.get('custom.css')) ?? '',
  async own_place({ which }) {
    if (which !== 'scratchpad') throw new Error(`the browser has no ${String(which)}`)
    const rows = rowsAt(SCRATCHPAD)
    if (await rows.holds(SCRATCHPAD)) return SCRATCHPAD
    await rows.move(FORMER_SCRATCHPAD, SCRATCHPAD, []).catch(async (error: unknown) => {
      if (!(await rows.holds(SCRATCHPAD))) throw error
    })
    await rows.swap(SCRATCHPAD, null, { content: '' }, true)
    return SCRATCHPAD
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
const OWN_WRITES = new Set(['write_note', 'write_bytes', 'save_asset'])
export async function webInvoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const run = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined
  if (run) {
    const answer = (await run(args as Args)) as T
    if (OWN_WRITES.has(command) && args.arrived !== true) unawaited(keptForGood.ask())
    return answer
  }
  if (command in UNSUPPORTED) return UNSUPPORTED[command] as T
  throw new Error(`${command} is not available in the browser`)
}
export async function carryScratchpad(): Promise<void> {
  if (await rowsAt(FORMER_SCRATCHPAD).holds(FORMER_SCRATCHPAD)) await webInvoke('own_place', { which: 'scratchpad' })
}
export async function seed(first?: () => void): Promise<boolean> {
  if (wasSeeded()) return false
  const rows = rowsAt(WELCOME_PATH)
  if ((await rows.words.paths()).length) {
    markSeeded()
    return false
  }
  first?.()
  markSeedSpace(`/${WELCOME_SPACE}`)
  await rows.swap(WELCOME_PATH, null, { content: WELCOME }, true)
  markSeeded()
  return true
}
