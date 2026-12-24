import {
  assetType,
  basename,
  fromBase64,
  isPages,
  isPdf,
  isRecord,
  isReserved,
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
import { freePath } from '@orden/markdown/paths'
import {
  type Read,
  type Token,
  tokenFor,
  unawaited,
  WELCOME,
  WELCOME_PATH,
  WELCOME_SPACE,
  type WroteOver,
} from '@orden/contracts'
import { keptAway, NOT_HERE } from '../../../away/src/api'
import { keptForGood } from '../../../kept-for-good/src/api'
import { markSeeded, markSeedSpace, wasSeeded } from '../../../seeded/src/api'
import { staleSnapshots } from '../../../snapshots/src/api'
import { scanLinks, spaceList, tree } from './listing'
import {
  everyRows,
  type Held,
  meta,
  type Row,
  type Rows,
  rowsAt,
  snapshots,
  TAKEN,
  TRASH,
  type Trashed,
  unmarked,
} from './store'

const now = () => Date.now()
export const MOST_NOTE_BYTES = 64 * 1024 * 1024
export const TOO_LARGE = 'that note is too large'
const sizeOf = (words: string) => new TextEncoder().encode(words).byteLength
const tooLarge = (words: string) => words.length * 3 > MOST_NOTE_BYTES && sizeOf(words) > MOST_NOTE_BYTES
const isNote = (held: Held): held is { content: string } => 'content' in held && !tooLarge(held.content)
export function named(path: string) {
  const name = basename(normalise(path))
  if (!isReserved(name)) return
  throw new Error(`${name} is a name Windows keeps for a device, so a note or folder cannot be called it`)
}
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
interface Over {
  next: Held
  aside: boolean
  arrived: boolean
  raw: unknown
}
async function writtenOver(path: string, asked: Asked, { next, aside, arrived, raw }: Over): Promise<WroteOver> {
  const at = normalise(path)
  const rows = rowsAt(at)
  if (asked === 'none') {
    if (keptAway.under(at).some((one) => raw !== true || normalise(one.path) !== at)) return 'changed'
    if (await rows.swap(at, null, next)) return null
    if (parent(at) !== '/' && !(await rows.holds(parent(at)))) throw new Error(`there is no folder for ${path}`)
    return 'changed'
  }
  const seen = await readAs(at, asked.token, raw)
  if (!seen) return 'changed'
  if (!aside || isNote(seen)) return (await rows.swap(at, seen, next)) ? null : 'changed'
  if ((await trashItem(at, 'note', true, arrived, seen)) === 'changed') return 'changed'
  return (await rows.swap(at, null, next, true)) ? null : 'changed'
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
  named(target)
  if (await held(target)) throw new Error(TAKEN)
  await paperFree(source, target)
  if (!(await keptAway.bringBackUnder(source))) throw new Error(NOT_HERE)
  if (!(await rowsOf(source, target).copy(source, target, besideOf(source)))) throw new Error('nothing to copy')
}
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
  if ((await held(path)) || (await pairedTaken(path))) return true
  return isPdf(path) && (await held(sidecarOf(path)))
}
async function pairedTaken(path: string): Promise<boolean> {
  const pair = holderOf(path) ?? (isPages(path) ? paperOf(path) : null)
  return pair !== null && (await held(pair))
}
export function inASpace(path: string): string {
  const at = normalise(path)
  if (at === spaceOf(at)) throw new Error(`${path} is not in a space`)
  return at
}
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
async function restoreTrash(id: string): Promise<string> {
  for (const { trash } of everyRows()) {
    const entry = (await trash.list()).find((one) => one.id === id)
    if (!entry) continue
    const target =
      entry.apart && (await rejoinsHighlights(entry.from))
        ? entry.from
        : await firstSpot(
            entry.from,
            entry.kind === 'note',
            async (one) => !(await (entry.kind === 'space' ? spaceTaken(one) : taken(one))),
          )
    if (await trash.restore(id, target)) return target
    throw new Error('it is already gone')
  }
  throw new Error('nothing to restore')
}
async function rejoinsHighlights(pdf: string): Promise<boolean> {
  return isPdf(pdf) && (await held(sidecarOf(pdf))) && !(await held(pdf)) && !(await pairedTaken(pdf))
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
async function madeFresh(
  path: string,
  fresh: string,
  taken: unknown,
  make: (at: string) => Promise<boolean>,
): Promise<string | null> {
  named(fresh)
  const asked = normalise(fresh)
  const folder = parent(asked)
  const rest = normalise(path).slice(asked.length)
  const tried = new Set<string>()
  let name = basename(asked)
  for (;;) {
    const top = normalise(`${folder}/${name}`)
    if (!(await held(top)) && (await make(`${top}${rest}`))) return `${name}${rest}`
    if (taken === 'refuse') return null
    tried.add(name)
    name = freePath(basename(asked), (one) => tried.has(one))
  }
}
const COMMANDS: Record<string, (args: Args) => unknown> = {
  async read_note({ path, raw }) {
    const row = await rowAt(path, raw)
    if (!row || !('content' in row)) throw new Error('no such note')
    if (!isNote(row)) throw new Error(TOO_LARGE)
    return unmarked(row.content)
  },
  async look_note({ path, raw }): Promise<Read> {
    const row = await rowAt(path, raw)
    if (!row) return (await held(path, raw)) ? { kind: 'unread' } : { kind: 'gone' }
    const token = await tokenOf(row)
    return isNote(row) ? { kind: 'text', text: unmarked(row.content), token } : { kind: 'unread', token }
  },
  async read_file({ path, start = 0, most = Infinity, raw }) {
    const row = await rowAt(path, raw)
    if (!row) throw new Error(`no file at ${path}`)
    if ('data' in row) return pieceOf(row.data, start, most).buffer
    return new TextEncoder().encode(row.content).slice(start, start + most).buffer
  },
  async write_note({ path, content, arrived, raw, fresh, taken, was }) {
    const asked = askedOf(path, was)
    if (typeof fresh === 'string') {
      if (asked) throw new Error(`${path} is new, so nothing was there to be read`)
      return madeFresh(path, fresh, taken, (at) => madeAt(at, { content }))
    }
    if (arrived !== true && raw !== true && keptAway.at(path)) await bringBack(path)
    if (arrived !== true && !(await held(path))) named(path)
    if (asked) return writtenOver(path, asked, { next: { content }, aside: true, arrived: arrived === true, raw })
    const row = await rowAt(path, true)
    if (row && !isNote(row)) await trashItem(path, 'note', true, arrived === true)
    await rowsAt(path).write(normalise(path), { content })
    return null
  },
  async file_stamp({ path }) {
    const row = await rowAt(path, true)
    if (!row) return null
    if ('data' in row) {
      return { modified: row.modified, created: row.modified, len: fromBase64(row.data).byteLength }
    }
    return { modified: row.modified, created: row.created, len: sizeOf(row.content) }
  },
  set_file_times: ({ path, modified, created }) => rowsAt(path).stamp(normalise(path), modified, created),
  async write_bytes({ path, bytes, base64, raw, fresh, taken, was }) {
    const asked = askedOf(path, was)
    const data = bytes instanceof Uint8Array ? toBase64(bytes) : base64
    if (typeof fresh === 'string') {
      if (asked) throw new Error(`${path} is new, so nothing was there to be read`)
      return madeFresh(path, fresh, taken, (at) => madeAt(at, { data }))
    }
    if (asked) return writtenOver(path, asked, { next: { data }, aside: false, arrived: false, raw })
    await rowsAt(path).write(normalise(path), { data })
    return null
  },
  async delete_note({ path, was }) {
    const asked = askedOf(path, was)
    const seen = asked && (await seenAt(path, asked))
    if (seen === 'changed') return seen
    const gone = await rowsAt(path).drop(normalise(path), besideOf(path), seen)
    return seen && !gone ? 'changed' : null
  },
  async rename_note({ from, to, hold, alone, arrived, raw }) {
    if (arrived !== true && basename(normalise(from)) !== basename(normalise(to))) named(to)
    await renameNote(inASpace(from), inASpace(to), hold === true, alone === true, raw === true)
  },
  copy_path: ({ from, to }) => copyPath(from, to),
  async create_folder({ path, arrived }) {
    for (let at = normalise(path); arrived !== true && at !== '/' && !(await held(at)); at = parent(at)) named(at)
    await rowsAt(path).mkdir(normalise(path))
  },
  async fresh_folder({ path }) {
    const name = await madeFresh(path, path, 'next', (at) => rowsAt(at).mkdir(at))
    return normalise(`${parent(normalise(path))}/${name}`)
  },
  async delete_folder({ path }) {
    await rowsAt(path).remove(inASpace(path))
  },
  remove_empty_folder: async ({ path }) => ((await rowsAt(path).remove(inASpace(path), true)) ? null : 'filled'),
  read_tree: ({ root, options, raw }) => tree(root, options ?? {}, raw === true),
  path_exists: there,
  file_there: there,
  held_at: async ({ path }) => {
    const root = spaceOf(normalise(path))
    return (await held(path, true)) ? { root, written: root, path } : null
  },
  root_there: async ({ path, raw }) => (await held(path, raw)) && !(await rowAt(path, true)),
  async root_identity(args) {
    if (!(await there(args))) return null
    const known = await meta.get('identity')
    if (known !== undefined) return known
    await meta.change('identity', (was) => was ?? crypto.randomUUID())
    return (await meta.get('identity')) ?? null
  },
  let_go_note: ({ path }) => rowsAt(path).drop(normalise(path), []),
  scan_links: ({ root }) => scanLinks(root),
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
    const name = spaceNamed(args.name)
    const path = `/${name}`
    const from = aSpace(args.from)
    if (!(await held(from))) throw new Error(`${args.from} is not a space`)
    if (from === path) return { name, path }
    if (await spaceTaken(path, from)) throw new Error(TAKEN)
    await rowsAt(from).move(from, path, [])
    keptAway.letGoUnder(from, path)
    return { name, path }
  },
  async delete_space({ path }) {
    const space = aSpace(path)
    await rowsAt(space).remove(space)
    keptAway.letGoUnder(space)
  },
  async trash_item({ path, kind, alone, arrived, was }) {
    const asked = askedOf(path, was)
    const seen = asked && (await seenAt(path, asked))
    if (seen === 'changed') return seen
    return trashItem(kind === 'space' ? path : inASpace(path), kind, alone === true, arrived === true, seen)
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
    const given = (args.name || `pasted-${now()}.png`).replace(/[/\\]/g, '-')
    const name = isReserved(given) ? `_${given}` : given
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
      async (one) => (await same(one)) || (!(await taken(one)) && (await madeAt(one, { data }))),
    )
    const file = basename(target)
    return relative ? `${relative}/${file}` : file
  },
  async read_highlights({ path }) {
    aPdf(path)
    const row = await rowAt(sidecarOf(path))
    if (row && !('content' in row)) throw new Error(`the highlights of ${path} are not words`)
    return row ? unmarked(row.content) : ''
  },
  async write_highlights({ path, content }) {
    aPdf(path)
    if (content) await rowsAt(path).write(sidecarOf(path), { content })
    else await rowsAt(path).drop(sidecarOf(path), [])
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
  rehome_snapshots: ({ from, to }) => snapshots.rehome(normalise(from), normalise(to)),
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
  read_snippets: async () => (await meta.get('snippets.json')) ?? '{}',
  async scratchpad_path() {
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
export async function seed(first?: () => void): Promise<boolean> {
  if (await wasSeeded()) return false
  const rows = rowsAt(WELCOME_PATH)
  if ((await rows.words.paths()).length) {
    await markSeeded()
    return false
  }
  first?.()
  markSeedSpace(`/${WELCOME_SPACE}`)
  await rows.write(WELCOME_PATH, { content: WELCOME })
  await markSeeded()
  return true
}
