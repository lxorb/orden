import { isPdfTarget, PDF_SIDECAR, pdfOfSidecar } from '@orden/markdown/links'
import { freePath, uncounted } from '@orden/markdown/paths'
import {
  applyOp,
  heldName,
  LONGEST_NAME,
  shortened,
  contentChanged,
  kindOfName,
  nameKey,
  treeState,
  metaFromText,
  metaText,
  type EntryKind,
  type Op,
  type OpContext,
  type OpResult,
  type TreeEntry,
  type TreeState,
} from '@orden/sync-core'
import {
  chunks,
  type Env,
  makerOf,
  newId,
  now,
  objectIn,
  picturesOfMeta,
  webNoteIn,
} from '../../../sync-server/src/api'
import { type Done, told } from '../activity'
import { sharedTreeMoved } from '../rooms'
import { marksKept } from '../spaces/space'

export const DOCUMENT_KINDS: ReadonlySet<string> = new Set(['note', 'canvas', 'pages', 'url', 'term', 'chat'])
const DOCUMENTS_SQL = "('note', 'canvas', 'pages', 'url', 'term', 'chat')"
export { kindOfName }
function kindIn(value: string, name: string): EntryKind {
  if (value === 'folder' || value === 'file' || DOCUMENT_KINDS.has(value)) {
    return value as EntryKind
  }
  return kindOfName(name)
}
export interface Content {
  hash: string
  size: number
  front: string | null
  epoch: number
  epochBase: string | null
}
const OPTIONAL = [
  ['by', 'updated_by'],
  ['docBy', 'doc_by'],
  ['deletedIn', 'deleted_in'],
  ['pos', 'pos'],
] as const
const COMPARED = ['parent', 'name', 'deleted', 'seq', 'docSeq', 'changesBy', ...OPTIONAL.map(([key]) => key)] as const
const sameAs = (entry: TreeEntry, before: TreeEntry): boolean =>
  COMPARED.every((key) => entry[key] === before[key]) && metaText(entry.meta) === metaText(before.meta)
interface Row {
  id: string
  parent: string | null
  name: string | null
  deleted: number
  seq: number
  updated_by: string | null
  deleted_in: number | null
  pos: string | null
  meta: string | null
  changes_by: string | null
}
interface FolderRow extends Row {
  name: string
}
interface NoteRow extends Row {
  kind: string
  doc_seq: number | null
  doc_by: string | null
  path: string
  epoch: number
  hash: string | null
  maker: string | null
}
function entryOf(row: Row & Partial<NoteRow>, name: string): TreeEntry {
  const entry: TreeEntry = {
    id: row.id,
    kind: row.kind === undefined ? 'folder' : kindIn(row.kind, name),
    parent: row.parent,
    name,
    deleted: row.deleted === 1,
    seq: row.seq,
    docSeq: row.kind === undefined ? 0 : (row.doc_seq ?? row.seq),
  }
  for (const [key, column] of OPTIONAL) {
    const value = row[column] ?? null
    if (value !== null) Object.assign(entry, { [key]: value })
  }
  const meta = metaFromText(row.meta)
  if (meta) entry.meta = meta
  const changes = Object.entries(objectIn(row.changes_by) ?? {}).filter(
    (one): one is [string, number] => typeof one[1] === 'number' && Number.isFinite(one[1]),
  )
  if (changes.length) entry.changesBy = Object.fromEntries(changes)
  return entry
}
const placeAt = (parent: string | null, key: string) => `${parent ?? ''}\u0000${key}`
interface Folders {
  live?: TreeEntry
  deleted?: TreeEntry
}
class Placing {
  private readonly folders = new Map<string, Folders>()
  private readonly taken = new Map<string | null, Set<string>>()
  private readonly askedFor = new Map<string, Folders>()
  constructor(entries: Iterable<TreeEntry>) {
    for (const entry of entries) this.add(entry)
  }
  add(entry: TreeEntry) {
    const key = nameKey(entry.name)
    if (!entry.deleted) this.namesIn(entry.parent).add(key)
    if (entry.kind !== 'folder') return
    const slot = this.slot(entry.parent, key)
    if (entry.deleted) slot.deleted ??= entry
    else slot.live ??= entry
  }
  folder(parent: string | null, name: string): Folders | undefined {
    const at = placeAt(parent, nameKey(name))
    return this.askedFor.get(at) ?? this.folders.get(at)
  }
  asked(parent: string | null, name: string, folder: TreeEntry) {
    this.askedFor.set(placeAt(parent, nameKey(name)), this.slot(folder.parent, nameKey(folder.name)))
  }
  free(parent: string | null, wanted: string, kind: EntryKind): string {
    const taken = this.namesIn(parent)
    let name = heldName(wanted)
    for (;;) {
      const found = freePath(name, (candidate) => taken.has(nameKey(candidate)))
      if (found.length <= LONGEST_NAME) return found
      name = shortened(name, found.length - LONGEST_NAME, kind)
    }
  }
  private slot(parent: string | null, key: string): Folders {
    const at = placeAt(parent, key)
    const slot = this.folders.get(at) ?? {}
    this.folders.set(at, slot)
    return slot
  }
  private namesIn(parent: string | null): Set<string> {
    const names = this.taken.get(parent) ?? new Set()
    this.taken.set(parent, names)
    return names
  }
}
export class Tree {
  readonly state: TreeState
  private readonly before = new Map<string, TreeEntry>()
  private readonly paths = new Map<string, string>()
  private readonly raw = new Map<string, NoteRow>()
  readonly content = new Map<string, Content>()
  private readonly hashes = new Map<string, string>()
  private readonly makers = new Map<string, string>()
  private readonly answered = new Map<string, OpResult>()
  private unmarked = false
  somethingLeft = false
  maker: string | null = null
  by: string | null = null
  readonly after: D1PreparedStatement[] = []
  constructor(
    readonly spaceId: string,
    readonly next: number,
    folders: readonly FolderRow[],
    notes: readonly NoteRow[],
    private readonly device: string | undefined,
    unmarked?: boolean,
  ) {
    const entries = folders.map((row) => entryOf(row, row.name))
    for (const row of notes) {
      if (row.epoch === 0 && DOCUMENT_KINDS.has(kindIn(row.kind, row.name ?? row.path))) {
        this.unmarked = true
      }
      this.paths.set(row.id, row.path)
      if (row.hash) this.hashes.set(row.id, row.hash)
      if (row.maker !== null) this.makers.set(row.id, row.maker)
      if (row.name === null) this.raw.set(row.id, row)
      else entries.push(entryOf(row, row.name))
    }
    if (unmarked !== undefined) this.unmarked = unmarked
    this.state = treeState(entries, next - 1)
    for (const entry of this.state.entries.values()) this.before.set(entry.id, { ...entry })
    if (this.raw.size) this.heal()
  }
  private heal() {
    const placing = new Placing(this.state.entries.values())
    for (const row of [...this.raw.values()].sort((a, b) => a.seq - b.seq)) {
      const parts = row.path.split('/')
      const name = parts.pop() ?? row.path
      const live = row.deleted === 0
      let parent: string | null = null
      for (const part of parts) parent = this.folderFor(placing, parent, part, live, row.seq)
      const entry = entryOf(row, live ? placing.free(parent, name, 'note') : name)
      entry.parent = parent
      entry.kind = kindIn(row.kind === 'note' ? kindOfName(name) : row.kind, name)
      this.state.entries.set(entry.id, entry)
      placing.add(entry)
      this.before.set(entry.id, { ...entry, name: '' })
    }
  }
  private folderFor(placing: Placing, parent: string | null, name: string, live: boolean, seq: number): string {
    const found = placing.folder(parent, name)
    if (found?.live) return found.live.id
    const deleted = found?.deleted
    if (deleted) {
      if (live) {
        deleted.deleted = false
        delete deleted.deletedIn
        deleted.seq = this.tick()
        placing.add(deleted)
      }
      return deleted.id
    }
    const folder: TreeEntry = {
      id: newId(),
      kind: 'folder',
      parent,
      name: live ? placing.free(parent, name, 'folder') : name,
      deleted: !live,
      seq: this.tick(),
      docSeq: 0,
      ...(live ? {} : { deletedIn: seq }),
    }
    this.state.entries.set(folder.id, folder)
    placing.add(folder)
    placing.asked(parent, name, folder)
    return folder.id
  }
  private tick(): number {
    this.state.cursor += 1
    return this.state.cursor
  }
  apply(op: Op, context: OpContext): OpResult {
    const repeated = this.answers(op.op)
    const result = applyOp(this.state, op, {
      ...context,
      hashOf: (id) => this.content.get(id)?.hash ?? this.hashes.get(id),
      hidden: (id) => this.hides(id),
    })
    if (!repeated) this.answered.set(op.op, result)
    return result
  }
  hides(id: string): boolean {
    return hiddenFrom(this.maker, this.makers.get(id) ?? null)
  }
  answers(op: string): boolean {
    return this.state.done.has(op)
  }
  remember(done: ReadonlyMap<string, OpResult>) {
    for (const [op, result] of done) this.state.done.set(op, result)
  }
  touch(id: string, device?: string): number {
    return contentChanged(this.state, id, device)
  }
  entry(id: string): TreeEntry | undefined {
    return this.state.entries.get(id)
  }
  child(parent: string | null, name: string): TreeEntry | undefined {
    const key = nameKey(name)
    for (const entry of this.state.entries.values()) {
      if (!entry.deleted && entry.parent === parent && nameKey(entry.name) === key) return entry
    }
    return undefined
  }
  pathOf(id: string): string {
    const names: string[] = []
    const seen = new Set<string>()
    for (let at: string | null = id; at !== null && !seen.has(at);) {
      seen.add(at)
      const entry = this.state.entries.get(at)
      if (!entry) break
      names.push(entry.name)
      at = entry.parent
    }
    return names.reverse().join('/')
  }
  private changed(entry: TreeEntry): boolean {
    const before = this.before.get(entry.id)
    return !before || !sameAs(entry, before)
  }
  private moved(): Map<string, string> {
    const out = new Map<string, string>()
    for (const entry of this.state.entries.values()) {
      if (entry.kind === 'folder') continue
      const path = this.pathOf(entry.id)
      if (path === this.paths.get(entry.id)) continue
      out.set(entry.id, path)
      if (this.raw.has(entry.id) || !this.changed(entry)) {
        entry.seq = this.tick()
        if (entry.deleted) continue
        if (this.device === undefined) delete entry.by
        else entry.by = this.device
      }
    }
    return out
  }
  private doneTo(entry: TreeEntry): Done[] {
    const before = this.before.get(entry.id)
    if (!before || entry.deleted || entry.kind === 'folder') return []
    const from = (before.name || this.paths.get(entry.id)?.split('/').pop()) ?? entry.name
    const one = { space: this.spaceId, note: entry.id, by: this.by }
    const done: Done[] = before.deleted ? [{ ...one, kind: 'restored' }] : []
    if (from !== entry.name) done.push({ ...one, kind: 'renamed', detail: { from, to: entry.name } })
    return done
  }
  private rowOf(entry: TreeEntry, moved: ReadonlyMap<string, string>): Record<string, unknown> {
    const before = this.before.get(entry.id)
    const gone = before && before.deleted !== entry.deleted ? Number(entry.deleted) : 2
    const row: Record<string, unknown> = {
      id: entry.id,
      parent_id: entry.parent,
      folder_id: entry.parent,
      name: entry.name,
      name_key: nameKey(entry.name),
      seq: entry.seq,
      deleted: Number(entry.deleted),
      gone,
      meta: metaText(entry.meta),
      changes_by: entry.changesBy ? JSON.stringify(entry.changesBy) : null,
      bump: entry.kind === 'folder' || moved.has(entry.id) || gone !== 2 ? 1 : 0,
    }
    for (const [key, column] of OPTIONAL) row[column] = entry[key] ?? null
    if (entry.kind === 'folder') return row
    row.kind = entry.kind
    row.path = moved.get(entry.id) ?? this.paths.get(entry.id) ?? this.pathOf(entry.id)
    row.doc_seq = entry.docSeq
    if (before) return row
    const { epochBase, ...content } = this.content.get(entry.id) ?? emptyContent(entry.kind)
    return { ...row, ...content, epoch_base: epochBase, made_by: this.maker, version: 1 }
  }
  statements(env: Env): D1PreparedStatement[] | null {
    const db = env.DB
    const space = this.spaceId
    const at = now()
    const moved = this.moved()
    const entries = [...this.state.entries.values()]
    const files = entries.filter((entry) => entry.kind !== 'folder')
    const left = [
      ...[...moved.keys()].filter((id) => this.paths.has(id) && !this.entry(id)?.deleted),
      ...files.filter(({ id, deleted }) => deleted && this.before.get(id)?.deleted === false).map((entry) => entry.id),
    ]
    this.somethingLeft = left.length > 0
    const changed = entries.filter((entry) => moved.has(entry.id) || this.changed(entry))
    const written = (['folders', 'notes'] as const).map((table) => {
      const rows = changed.filter((entry) => (entry.kind === 'folder') === (table === 'folders'))
      const rowsOf = (known: boolean) =>
        rows.filter((entry) => this.before.has(entry.id) === known).map((entry) => this.rowOf(entry, moved))
      return { table, old: rowsOf(true), made: rowsOf(false) }
    })
    const described = files
      .filter((entry) => metaText(entry.meta) !== metaText(this.before.get(entry.id)?.meta))
      .flatMap((entry) => picturesOfMeta(entry.meta).map((hash) => ({ id: entry.id, hash })))
    const ops = [...this.answered].map(([op, result]) => ({
      id: `${space}/${op}`,
      result: JSON.stringify(result),
    }))
    if (!changed.length && !ops.length && !this.unmarked) return null
    const inPieces = (rows: readonly unknown[], size: number, sql: string, ...bound: unknown[]) =>
      chunks(rows, size).map((piece) => db.prepare(sql).bind(JSON.stringify(piece), ...bound))
    const out: D1PreparedStatement[] = []
    if (changed.length) {
      out.push(guard(db, space, this.next))
      if (left.length) out.push(marksKept(env, space, left))
      for (const { table, old } of written) {
        const ids = old.map((one) => one.id)
        out.push(...inPieces(ids, 500, parking(table), space))
      }
      for (const { table, old, made } of written) {
        out.push(...inPieces(old, 500, updating(table), space, at), ...inPieces(made, 500, inserting(table), space, at))
      }
      out.push(
        db
          .prepare(
            `insert into space_cursor (space_id, next) values (?1, ?2)
             on conflict(space_id) do update set next = excluded.next`,
          )
          .bind(space, this.state.cursor + 1),
      )
    }
    if (this.unmarked) out.push(markEpochs(db, space))
    for (const piece of chunks(described, 500)) {
      for (const table of ['note_pictures', 'vouched_pictures']) {
        const sql = `insert or ignore into ${table} (note_id, hash)
             select ${field('id')}, ${field('hash')} from json_each(?1)`
        out.push(db.prepare(sql).bind(JSON.stringify(piece)))
      }
    }
    const kept = `insert or ignore into tree_ops (op_id, space_id, result, at)
             select ${field('id')}, ?2, ${field('result')}, ?3 from json_each(?1)`
    const done = changed.flatMap((entry) => this.doneTo(entry))
    return [...out, ...inPieces(ops, 200, kept, space, at), ...told(env, done), ...this.after]
  }
}
function markEpochs(db: D1Database, space: string): D1PreparedStatement {
  return db
    .prepare(
      `update notes set epoch = 1, epoch_base = hash
        where space_id = ?1 and epoch = 0 and kind in ${DOCUMENTS_SQL}`,
    )
    .bind(space)
}
function emptyContent(kind: EntryKind): Content {
  const document = DOCUMENT_KINDS.has(kind)
  return {
    hash: EMPTY_HASH,
    size: 0,
    front: null,
    epoch: document ? 1 : 0,
    epochBase: document ? EMPTY_HASH : null,
  }
}
export const EMPTY_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
function guard(db: D1Database, space: string, next: number): D1PreparedStatement {
  return db
    .prepare(
      `insert into space_cursor (space_id, next)
       select ?1, 0 where coalesce((select next from space_cursor where space_id = ?1), 1) != ?2`,
    )
    .bind(space, next)
}
type Table = 'folders' | 'notes'
const PLACED = ['name', 'name_key', 'seq', 'deleted', 'deleted_in', 'updated_by', 'pos', 'meta', 'changes_by']
const COLUMNS: Record<Table, string[]> = {
  folders: ['parent_id', ...PLACED],
  notes: ['folder_id', ...PLACED, 'kind', 'path', 'doc_seq', 'doc_by'],
}
const MADE: Record<Table, string[]> = {
  folders: [],
  notes: ['version', 'size', 'hash', 'front', 'epoch', 'epoch_base', 'made_by'],
}
const field = (name: string) => `json_extract(value, '$.${name}')`
const parking = (table: Table) =>
  `update ${table} set name_key = char(0) || id${table === 'notes' ? ', path = char(0) || id' : ''}
    where id in (select value from json_each(?1)) and +space_id = ?2`
function updating(table: Table): string {
  const read = ['id', 'gone', 'bump', ...COLUMNS[table]].map((one) => `${field(one)} as ${one}`)
  return `update ${table} set ${COLUMNS[table].map((one) => `${one} = c.${one}`).join(', ')},
              deleted_at = case c.gone when 1 then ?3 when 0 then null else ${table}.deleted_at end,
              updated_at = case c.bump when 1 then ?3 else ${table}.updated_at end
              ${table === 'notes' ? ', version = notes.version + c.bump' : ''}
         from (select ${read.join(', ')} from json_each(?1)) as c
        where ${table}.id = c.id and +${table}.space_id = ?2`
}
function inserting(table: Table): string {
  const columns = [...COLUMNS[table], ...MADE[table]]
  return `insert into ${table} (id, space_id, updated_at, deleted_at, ${columns.join(', ')})
       select ${field('id')}, ?2, ?3, case ${field('deleted')} when 1 then ?3 else null end,
              ${columns.map(field).join(', ')}
         from json_each(?1)`
}
export const KEPT = 'not (deleted = 1 and deleted_at is null)'
async function foldersWhere(env: Env, where: string, ...values: unknown[]): Promise<FolderRow[]> {
  const { results } = await env.DB.prepare(
    `select id, parent_id as parent, name, deleted, seq, updated_by, deleted_in, pos, meta, changes_by
       from folders where ${where}`,
  )
    .bind(...values)
    .all<FolderRow>()
  return results
}
async function notesWhere(env: Env, where: string, ...values: unknown[]): Promise<NoteRow[]> {
  const { results } = await env.DB.prepare(
    `select id, kind, folder_id as parent, name, deleted, seq, doc_seq, updated_by, doc_by, deleted_in,
            pos, meta, changes_by, path, epoch, hash,
            case when ${webNoteIn('notes')} then ${makerOf('notes')} end as maker
       from notes where ${KEPT} and ${where}`,
  )
    .bind(...values)
    .all<NoteRow>()
  return results
}
async function cursorOf(env: Env, spaceId: string): Promise<number> {
  const cursor = await env.DB.prepare('select next from space_cursor where space_id = ?')
    .bind(spaceId)
    .first<{ next: number }>()
  return cursor?.next ?? 1
}
export async function readTree(env: Env, spaceId: string, device?: string): Promise<Tree> {
  const next = await cursorOf(env, spaceId)
  const folders = await foldersWhere(env, 'space_id = ? order by id', spaceId)
  const notes = await notesWhere(env, 'space_id = ? order by id', spaceId)
  return new Tree(spaceId, next, folders, notes, device)
}
interface Touched {
  id: string
  parent?: string | null
  name?: string
  joins?: true
}
interface Walk {
  id?: string
  folders: readonly string[]
  name: string
}
export interface Reach {
  ids: readonly string[]
  touched: readonly Touched[]
  under: readonly string[]
  walks?: readonly Walk[]
}
export function reachOf(ops: readonly Op[]): Reach {
  const ids: string[] = []
  const touched: Touched[] = []
  const under: string[] = []
  for (const op of ops) {
    const parent = 'parent' in op ? { parent: op.parent } : {}
    const name = 'name' in op ? { name: op.name } : {}
    const joins = op.t === 'mkdir' && op.mergeable ? { joins: true as const } : {}
    ids.push(op.id, ...(parent.parent ? [parent.parent] : []))
    touched.push({ id: op.id, ...parent, ...name, ...joins })
    if (op.t === 'move' || op.t === 'rename' || op.t === 'delete' || op.t === 'restore') under.push(op.id)
  }
  return { ids, touched, under }
}
class Rows {
  readonly folders = new Map<string, FolderRow>()
  readonly notes = new Map<string, NoteRow>()
  constructor(
    private readonly env: Env,
    private readonly spaceId: string,
  ) {}
  get(id: string): Row | undefined {
    return this.folders.get(id) ?? this.notes.get(id)
  }
  async byIds(ids: readonly string[]) {
    for (const piece of chunks([...new Set(ids)], 500)) {
      const list = JSON.stringify(piece)
      await this.folderRows(`+space_id = ?1 and id in (select value from json_each(?2))`, list)
      await this.noteRows(`+space_id = ?1 and id in (select value from json_each(?2))`, list)
    }
  }
  async above() {
    const starts = new Set<string>()
    for (const { parent } of [...this.folders.values(), ...this.notes.values()]) {
      if (parent !== null && !this.folders.has(parent)) starts.add(parent)
    }
    for (const piece of chunks([...starts], 500)) {
      await this.folderRows(
        `+space_id = ?1 and id in (with recursive up(id) as (
                  select value from json_each(?2)
                  union select f.parent_id from folders f join up on f.id = up.id
                   where f.space_id = ?1 and f.parent_id is not null)
                select id from up)`,
        JSON.stringify(piece),
      )
    }
  }
  async below(ids: readonly string[]) {
    const roots = [...new Set(ids)].filter((id) => this.folders.has(id))
    for (const piece of chunks(roots, 100)) {
      const inside = `(with recursive down(id) as (
                         select value from json_each(?2)
                         union select f.id from folders f join down on f.parent_id = down.id
                          where f.space_id = ?1)
                       select id from down)`
      const list = JSON.stringify(piece)
      await this.folderRows(`+space_id = ?1 and id in ${inside}`, list)
      await this.noteRows(`space_id = ?1 and folder_id in ${inside}`, list)
    }
  }
  async named(parent: string | null, name?: string) {
    const prefix = name === undefined ? '' : keyPrefix(name)
    const where = (column: string) =>
      `space_id = ?1 and coalesce(${column}, '') = ?2 and deleted = 0
         and name_key >= ?3 and name_key < ?3 || cast(x'ff' as text)`
    await this.folderRows(where('parent_id'), parent ?? '', prefix)
    await this.noteRows(where('folder_id'), parent ?? '', prefix)
  }
  async deletedAt(places: ReadonlySet<string>) {
    if (!places.size) return
    const keys = [...places].map((place) => place.slice(place.indexOf('\u0000') + 1))
    const where = 'space_id = ?1 and deleted = 1 and name_key in (select value from json_each(?2))'
    for (const row of await notesWhere(this.env, where, this.spaceId, JSON.stringify(keys))) {
      if (places.has(placeAt(row.parent, nameKey(row.name ?? '')))) this.notes.set(row.id, row)
    }
  }
  async foldersNamed(parents: readonly (string | null)[], name: string): Promise<string[]> {
    const found: string[] = []
    for (const parent of parents) {
      await this.named(parent, name)
      const place = placeAt(parent, nameKey(name))
      for (const row of this.folders.values()) {
        if (row.deleted === 0 && placeAt(row.parent, nameKey(row.name)) === place) found.push(row.id)
      }
    }
    return found
  }
  private async folderRows(where: string, ...values: unknown[]) {
    for (const row of await foldersWhere(this.env, where, this.spaceId, ...values)) this.folders.set(row.id, row)
  }
  private async noteRows(where: string, ...values: unknown[]) {
    for (const row of await notesWhere(this.env, where, this.spaceId, ...values)) this.notes.set(row.id, row)
  }
}
const NUMBERED = 16
function keyPrefix(given: string): string {
  const name = heldName(given)
  if (name.length > LONGEST_NAME - NUMBERED) return ''
  const dot = name.lastIndexOf('.')
  const key = nameKey(uncounted(dot > 0 ? name.slice(0, dot) : name))
  return /[σς]$/u.test(key) ? key.slice(0, -1) : key
}
async function unhealed(env: Env, spaceId: string): Promise<{ raw: boolean; unmarked: boolean }> {
  const row = await env.DB.prepare(
    `select exists(select 1 from notes where space_id = ?1 and name is null and ${KEPT}) as raw,
            exists(select 1 from notes where space_id = ?1 and epoch = 0
                     and kind in ${DOCUMENTS_SQL} and ${KEPT}) as unmarked`,
  )
    .bind(spaceId)
    .first<{ raw: number; unmarked: number }>()
  return { raw: row?.raw === 1, unmarked: row?.unmarked === 1 }
}
const hiddenFrom = (asker: string | null, maker: string | null): boolean =>
  asker !== null && maker !== null && maker !== asker
class Places<T> extends Map<string, Set<T>> {
  add(id: string, value: T) {
    this.set(id, (this.get(id) ?? new Set<T>()).add(value))
  }
}
export async function readReach(
  env: Env,
  spaceId: string,
  device: string | undefined,
  reach: Reach,
  maker: string | null = null,
): Promise<Tree> {
  const next = await cursorOf(env, spaceId)
  const { raw, unmarked } = await unhealed(env, spaceId)
  if (raw) return await readTree(env, spaceId, device)
  const rows = new Rows(env, spaceId)
  await rows.byIds(reach.ids)
  await rows.above()
  const joined = new Map<string | null, string[]>()
  const also = <T extends string | null>(id: T) => [id, ...(joined.get(id) ?? [])]
  for (const one of reach.touched) {
    if (!one.joins || one.name === undefined || one.parent === undefined) continue
    joined.set(one.id, await rows.foldersNamed(also(one.parent), heldName(one.name)))
  }
  const revived = [...rows.folders.values()].filter((row) => row.deleted === 1)
  await rows.below([...reach.under.flatMap(also<string>), ...revived.map((row) => row.id)])
  await rows.above()
  const parents = new Places<string | null>()
  const names = new Places<string>()
  for (const walk of reach.walks ?? []) {
    let at: (string | null)[] = [null]
    for (const folder of walk.folders) at = await rows.foldersNamed(at, folder)
    for (const parent of at) parents.add(walk.id ?? '', parent)
    names.add(walk.id ?? '', walk.name)
  }
  for (const one of reach.touched) {
    for (const row of also(one.id).flatMap((id) => rows.get(id) ?? [])) {
      parents.add(one.id, row.parent)
      if (row.name) names.add(one.id, row.name)
    }
    if (one.parent !== undefined) for (const parent of also(one.parent)) parents.add(one.id, parent)
    if (one.name !== undefined) names.add(one.id, one.name)
  }
  const named = new Map<string, { parent: string | null; name: string }>()
  const beside = new Set<string>()
  const name = (parent: string | null, wanted: string) => {
    const pdf = pdfOfSidecar(wanted)
    if (wanted) named.set(placeAt(parent, pdf ?? wanted), { parent, name: pdf ?? wanted })
    if (pdf !== null) beside.add(placeAt(parent, nameKey(pdf)))
    else if (isPdfTarget(wanted)) beside.add(placeAt(parent, nameKey(`${wanted}${PDF_SIDECAR}`)))
  }
  for (const [id, places] of parents) {
    for (const parent of places) for (const wanted of names.get(id) ?? []) name(parent, wanted)
  }
  await rows.deletedAt(beside)
  for (const row of rows.folders.values()) if (row.deleted === 1) name(row.parent, row.name)
  for (const one of named.values()) await rows.named(one.parent, one.name)
  if ([...rows.notes.values()].some((row) => row.deleted === 0 && hiddenFrom(maker, row.maker))) {
    for (const parent of new Set(reach.under.flatMap((id) => [...(parents.get(id) ?? [])]))) await rows.named(parent)
  }
  const sorted = <T extends Row>(all: ReadonlyMap<string, T>) =>
    [...all.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return new Tree(spaceId, next, sorted(rows.folders), sorted(rows.notes), device, unmarked)
}
export interface Changed<T> {
  value: T
  cursor: number
  changed: boolean
  tree: Tree
}
const ATTEMPTS = 6
export async function changeTree<T>(
  env: Env,
  spaceId: string,
  device: string | undefined,
  work: (tree: Tree) => T | Promise<T>,
  opIds: readonly string[] = [],
  reach?: Reach,
  maker: string | null = null,
): Promise<Changed<T>> {
  let reaching = reach
  for (let attempt = 0; ; attempt++) {
    const tree = reaching
      ? await readReach(env, spaceId, device, reaching, maker)
      : await readTree(env, spaceId, device)
    tree.maker = tree.by = maker
    if (opIds.length) tree.remember(await answeredBefore(env, spaceId, opIds))
    const value = await work(tree)
    const batch = tree.statements(env)
    const { cursor } = tree.state
    if (!batch) return { value, cursor, changed: false, tree }
    try {
      await env.DB.batch(batch)
      if (tree.somethingLeft) await sharedTreeMoved(env, spaceId).catch(() => undefined)
      return { value, cursor, changed: cursor >= tree.next, tree }
    } catch (error) {
      if (reaching && String(error).includes('UNIQUE constraint failed')) {
        reaching = undefined
        continue
      }
      if (attempt + 1 >= ATTEMPTS || (await cursorOf(env, spaceId)) === tree.next) throw error
    }
  }
}
const OPS_KEPT_FOR = 30 * 24 * 60 * 60 * 1000
async function answeredBefore(env: Env, spaceId: string, opIds: readonly string[]): Promise<Map<string, OpResult>> {
  const prefix = `${spaceId}/`
  const { results } = await env.DB.prepare(
    'select op_id, result from tree_ops where op_id in (select value from json_each(?))',
  )
    .bind(JSON.stringify(opIds.map((op) => prefix + op)))
    .all<{ op_id: string; result: string }>()
  const out = new Map<string, OpResult>()
  for (const row of results) {
    if (!row.op_id.startsWith(prefix)) continue
    try {
      out.set(row.op_id.slice(prefix.length), JSON.parse(row.result) as OpResult)
    } catch {
      // A row that does not parse answers nothing, and the op is applied as new.
    }
  }
  return out
}
export async function sweepTreeOps(env: Env, at: number): Promise<void> {
  await env.DB.prepare('delete from tree_ops where at < ?')
    .bind(at - OPS_KEPT_FOR)
    .run()
}
