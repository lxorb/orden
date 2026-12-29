import {
  frame,
  opOf,
  unframe,
  metaOf,
  isPosition,
  type CreateOp,
  type KeepRequest,
  type Op,
  type ItemMeta,
} from '@orden/sync-core'
import type { MetaRow } from './store'
import { isRecord, type SeenRoot } from '../../platform/src/api'

export interface Flight {
  push: string
  count: number
}
export interface DocNumbers {
  seq: number
  pulled: number
  pending: boolean
  flight: Flight | null
  unsent?: true
  behind?: true
  typed?: true
  root?: string
}
const DOC = 'doc:'
export function numbersKey(id: string): string {
  return `${DOC}${id}`
}
const whole = (value: unknown): value is number => Number.isSafeInteger(value)
function flightOf(value: unknown): Flight | null {
  if (typeof value !== 'object' || value === null) return null
  const { push, count } = value as Record<string, unknown>
  return typeof push === 'string' && whole(count) ? { push, count } : null
}
const BINNED = 'binned:'
export function binnedKey(id: string): string {
  return `${BINNED}${id}`
}
export function binnedOf(row: MetaRow): { id: string; numbers: DocNumbers } | null {
  return numbersOf(row, BINNED)
}
export function numbersOf(row: MetaRow, prefix = DOC): { id: string; numbers: DocNumbers } | null {
  if (!row.key.startsWith(prefix) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (typeof value !== 'object' || value === null) return null
    const { seq, pulled, pending, flight, behind, typed, root } = value as Record<string, unknown>
    if (!whole(seq) || !whole(pulled)) return null
    return {
      id: row.key.slice(prefix.length),
      numbers: {
        seq,
        pulled,
        pending: pending === true,
        flight: flightOf(flight),
        ...(behind === true ? { behind } : {}),
        ...(typed === true ? { typed } : {}),
        ...(typeof root === 'string' ? { root } : {}),
      },
    }
  } catch {
    return null
  }
}
export function numbersRow(id: string, numbers: DocNumbers): MetaRow {
  return { key: numbersKey(id), value: JSON.stringify({ ...numbers, unsent: undefined }) }
}
const SENT = 'sent:'
export const sentKey = (id: string) => `${SENT}${id}`
export const sentRow = (id: string, sent: readonly string[]): MetaRow => ({
  key: sentKey(id),
  value: JSON.stringify(sent),
})
export function sentOf(row: MetaRow): { id: string; sent: string[] } | null {
  if (!row.key.startsWith(SENT) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!Array.isArray(value)) return null
    return { id: row.key.slice(SENT.length), sent: value.filter((one): one is string => typeof one === 'string') }
  } catch {
    return null
  }
}
export function pendingBytes(chunks: readonly Uint8Array[]): Uint8Array | null {
  return chunks.length ? frame({ chunks: [...chunks] }) : null
}
export function pendingOf(bytes: Uint8Array | null): Uint8Array[] {
  if (!bytes) return []
  const value = unframe(bytes)
  if (!isRecord(value) || !Array.isArray(value.chunks)) return []
  return value.chunks.filter((one): one is Uint8Array => one instanceof Uint8Array)
}
interface Merging {
  mine: string
  into: string
  create: CreateOp
  after?: Op[]
}
export interface OpRecord {
  t: 'op'
  op: Op
  sent?: boolean
  base?: string
}
export interface KeepRecord {
  t: 'keep'
  keep: KeepRequest
  at?: string
}
export const madeBy = (op: Op): op is Extract<Op, { t: 'create' | 'mkdir' }> => op.t === 'create' || op.t === 'mkdir'
export type Outgoing = OpRecord | KeepRecord | { t: 'merge'; merge: Merging }
export const keepRecord = (keep: KeepRequest, at: unknown): KeepRecord =>
  typeof at === 'string' ? { t: 'keep', keep, at } : { t: 'keep', keep }
export function withBase(record: OpRecord, base: string | undefined): OpRecord {
  return base === undefined || record.op.t !== 'create' || record.op.hash === undefined ? record : { ...record, base }
}
export function outgoingBytes(record: Outgoing): Uint8Array {
  return frame(record)
}
export function outgoingOf(bytes: Uint8Array): Outgoing | null {
  const value = unframe(bytes)
  if (!isRecord(value)) return null
  if (value.t === 'op') {
    const op = opOf(value.op)
    if (!op) return null
    const base = typeof value.base === 'string' ? value.base : undefined
    return withBase(value.sent === true ? { t: 'op', op, sent: true } : { t: 'op', op }, base)
  }
  if (value.t === 'keep' && isRecord(value.keep)) {
    const { id, text, device } = value.keep
    if (typeof id !== 'string' || typeof text !== 'string' || typeof device !== 'string') {
      return null
    }
    return keepRecord({ id, text, device }, value.at)
  }
  if (value.t === 'merge' && isRecord(value.merge)) {
    const { mine, into, create, after } = value.merge
    const op = opOf(create)
    if (typeof mine !== 'string' || typeof into !== 'string' || op?.t !== 'create') return null
    const later = Array.isArray(after) ? after.flatMap((one) => opOf(one) ?? []) : []
    return { t: 'merge', merge: { mine, into, create: op, ...(later.length ? { after: later } : {}) } }
  }
  return null
}
export interface Wanted {
  docSeq: number
  epoch: number
}
const WANT = 'want:'
function wantKey(space: string): string {
  return `${WANT}${space}`
}
function inWant(row: MetaRow): { space: string; value: Record<string, unknown> } | null {
  if (!row.key.startsWith(WANT) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    return isRecord(value) ? { space: row.key.slice(WANT.length), value } : null
  } catch {
    return null
  }
}
export function wantedOf(row: MetaRow): { space: string; wanted: Map<string, Wanted> } | null {
  const read = inWant(row)
  if (!read) return null
  const wanted = new Map<string, Wanted>()
  for (const [id, one] of Object.entries(read.value)) {
    if (!Array.isArray(one)) continue
    const [docSeq, epoch] = one as unknown[]
    if (whole(docSeq) && whole(epoch)) wanted.set(id, { docSeq, epoch })
  }
  return { space: read.space, wanted }
}
export function wantedRow(space: string, wanted: ReadonlyMap<string, Wanted>): MetaRow {
  const out: Record<string, [number, number]> = {}
  for (const [id, one] of wanted) out[id] = [one.docSeq, one.epoch]
  return { key: wantKey(space), value: JSON.stringify(out) }
}
const WANTS = 'wants:'
export function wantOneKey(space: string, id: string): string {
  return `${WANTS}${space}/${id}`
}
export function wantOneRow(space: string, id: string, one: Wanted | undefined): MetaRow | undefined {
  return one && { key: wantOneKey(space, id), value: JSON.stringify([one.docSeq, one.epoch]) }
}
export function wantOneOf(row: MetaRow): { space: string; id: string; wanted: Wanted } | null {
  if (!row.key.startsWith(WANTS) || typeof row.value !== 'string') return null
  const named = row.key.slice(WANTS.length)
  const cut = named.indexOf('/')
  if (cut <= 0 || cut === named.length - 1) return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!Array.isArray(value)) return null
    const [docSeq, epoch] = value as unknown[]
    if (!whole(docSeq) || !whole(epoch)) return null
    return { space: named.slice(0, cut), id: named.slice(cut + 1), wanted: { docSeq, epoch } }
  } catch {
    return null
  }
}
export class Tracked<V> extends Map<string, V> {
  constructor(private readonly told: (id: string) => void) {
    super()
  }
  override set(id: string, one: V): this {
    this.took(id, one)
    this.told(id)
    return this
  }
  override delete(id: string): boolean {
    const had = super.delete(id)
    if (had) this.told(id)
    return had
  }
  override clear(): void {
    for (const id of [...this.keys()]) this.delete(id)
  }
  took(id: string, one: V): void {
    super.set(id, one)
  }
}
export class TrackedSet extends Set<string> {
  constructor(private readonly told: () => void) {
    super()
  }
  override add(one: string): this {
    if (!this.has(one)) this.told()
    return super.add(one)
  }
  override delete(one: string): boolean {
    const had = super.delete(one)
    if (had) this.told()
    return had
  }
  override clear(): void {
    if (this.size) this.told()
    super.clear()
  }
}
export class TrackedPaths<V> extends Tracked<V> {
  private readonly names = new Map<string, string>()
  constructor(
    private readonly key: (path: string) => string,
    told: (path: string) => void,
  ) {
    super(told)
  }
  private spelled(path: string): string {
    return this.names.get(this.key(path)) ?? path
  }
  override get(path: string): V | undefined {
    return super.get(this.spelled(path))
  }
  override has(path: string): boolean {
    return super.has(this.spelled(path))
  }
  override set(path: string, one: V): this {
    if (this.get(path) === one) return this
    const name = this.spelled(path)
    this.names.set(this.key(path), name)
    return super.set(name, one)
  }
  override delete(path: string): boolean {
    const name = this.spelled(path)
    this.names.delete(this.key(path))
    return super.delete(name)
  }
}
export type Wants = Tracked<Wanted>
export type Doing =
  | { t: 'write'; to: string; hash: string }
  | { t: 'move'; from: string; to: string }
  | { t: 'remove'; from: string }
  | { t: 'make'; to: string }
const DOING = 'doing:'
export const doingKey = (space: string, id: string) => `${DOING}${space}/${id}`
export function doingRow(space: string, id: string, one: Doing | undefined): MetaRow | undefined {
  return one && { key: doingKey(space, id), value: JSON.stringify(one) }
}
export function doingOf(row: MetaRow): { space: string; id: string; doing: Doing } | null {
  if (!row.key.startsWith(DOING) || typeof row.value !== 'string') return null
  const named = row.key.slice(DOING.length)
  const cut = named.indexOf('/')
  if (cut <= 0 || cut === named.length - 1) return null
  const [space, id] = [named.slice(0, cut), named.slice(cut + 1)]
  try {
    const value: unknown = JSON.parse(row.value)
    if (!isRecord(value)) return null
    const { t, from, to, hash } = value
    if (t === 'write' && typeof to === 'string' && typeof hash === 'string')
      return { space, id, doing: { t, to, hash } }
    if (t === 'move' && typeof from === 'string' && typeof to === 'string') return { space, id, doing: { t, from, to } }
    if (t === 'remove' && typeof from === 'string') return { space, id, doing: { t, from } }
    if (t === 'make' && typeof to === 'string') return { space, id, doing: { t, to } }
  } catch {
    return null
  }
  return null
}
export interface Ordering {
  readonly on: boolean
  readonly positions: ReadonlyMap<string, string>
  readonly describes: boolean
  readonly meta: ReadonlyMap<string, ItemMeta>
}
export function emptyOrdering(): Ordering {
  return { on: false, positions: new Map(), describes: false, meta: new Map() }
}
const ORDER = 'order:'
export function orderKey(space: string): string {
  return `${ORDER}${space}`
}
export function orderingOf(row: MetaRow): { space: string; ordering: Ordering } | null {
  if (!row.key.startsWith(ORDER) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!isRecord(value)) return null
    const positions = new Map<string, string>()
    if (isRecord(value.pos)) {
      for (const [id, pos] of Object.entries(value.pos)) {
        if (isPosition(pos)) positions.set(id, pos)
      }
    }
    const meta = new Map<string, ItemMeta>()
    if (isRecord(value.meta)) {
      for (const [id, said] of Object.entries(value.meta)) {
        const read = metaOf(said)
        if (read && Object.keys(read).length) meta.set(id, read)
      }
    }
    return {
      space: row.key.slice(ORDER.length),
      ordering: { on: value.on === true, positions, describes: value.about === true, meta },
    }
  } catch {
    return null
  }
}
export function orderingRow(space: string, ordering: Ordering): MetaRow {
  return {
    key: orderKey(space),
    value: JSON.stringify({
      on: ordering.on,
      pos: Object.fromEntries(ordering.positions),
      ...(ordering.describes ? { about: true } : {}),
      ...(ordering.meta.size ? { meta: Object.fromEntries(ordering.meta) } : {}),
    }),
  }
}
interface Went {
  id: string
  paths: Map<string, string>
  hashes: Map<string, string>
  back?: string
}
export type Gone = Map<string, Went>
export const GONE_KEPT = 200
const GONE = 'gone:'
export function goneKey(space: string): string {
  return `${GONE}${space}`
}
export function goneOf(row: MetaRow): { space: string; gone: Gone } | null {
  if (!row.key.startsWith(GONE) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!isRecord(value)) return null
    const gone: Gone = new Map()
    for (const [key, went] of Object.entries(value)) {
      if (!isRecord(went) || !isRecord(went.paths)) continue
      const id = typeof went.id === 'string' ? went.id : key
      const paths = new Map<string, string>()
      for (const [one, path] of Object.entries(went.paths)) {
        if (typeof path === 'string') paths.set(one, path)
      }
      if (!paths.has(id)) continue
      const hashes = new Map<string, string>()
      for (const [one, hash] of Object.entries(isRecord(went.hashes) ? went.hashes : {})) {
        if (typeof hash === 'string') hashes.set(one, hash)
      }
      const back = typeof went.back === 'string' ? went.back : undefined
      gone.set(back ?? id, back === undefined ? { id, paths, hashes } : { id, paths, hashes, back })
    }
    return { space: row.key.slice(GONE.length), gone }
  } catch {
    return null
  }
}
export function goneRow(space: string, gone: Gone): MetaRow {
  const value: Record<
    string,
    { id: string; paths: Record<string, string>; hashes?: Record<string, string>; back?: string }
  > = {}
  for (const [key, went] of gone) {
    value[key] = {
      id: went.id,
      paths: Object.fromEntries(went.paths),
      ...(went.hashes.size ? { hashes: Object.fromEntries(went.hashes) } : {}),
      ...(went.back === undefined ? {} : { back: went.back }),
    }
  }
  return { key: goneKey(space), value: JSON.stringify(value) }
}
export const carriedKey = (root: string) => `carried:${root}`
const FIRST = 'first:'
export const firstKey = (space: string) => `${FIRST}${space}`
export const firstOf = (row: MetaRow): string | null => (row.key.startsWith(FIRST) ? row.key.slice(FIRST.length) : null)
const EMPTIED = 'emptied:'
const UNSURE = 'unsure:'
function listOf(prefix: string, row: MetaRow): { space: string; list: string[] } | null {
  if (!row.key.startsWith(prefix) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!Array.isArray(value)) return null
    return { space: row.key.slice(prefix.length), list: value.filter((one) => typeof one === 'string') }
  } catch {
    return null
  }
}
export function emptiedOf(row: MetaRow): { space: string; paths: string[] } | null {
  const read = listOf(EMPTIED, row)
  return read && { space: read.space, paths: read.list }
}
export const emptiedKey = (space: string) => `${EMPTIED}${space}`
export function emptiedRow(space: string, emptied: ReadonlyMap<string, true>): MetaRow {
  return { key: emptiedKey(space), value: JSON.stringify([...emptied.keys()]) }
}
export const unsureKey = (space: string) => `${UNSURE}${space}`
export const rootKey = wantKey
export function rootOf(row: MetaRow): [string, SeenRoot] | null {
  const read = inWant(row)
  if (typeof read?.value.root !== 'string') return null
  const { root, left } = read.value
  return [read.space, { rootId: root, left: typeof left === 'string' ? left : undefined }]
}
export const rootRow = (space: string, { rootId, left }: SeenRoot): MetaRow => ({
  key: rootKey(space),
  value: JSON.stringify({ root: rootId, left }),
})
export function unsureOf(row: MetaRow): { space: string; ids: string[] } | null {
  const read = listOf(UNSURE, row)
  return read && { space: read.space, ids: read.list }
}
export function unsureRow(space: string, unsure: ReadonlySet<string>): MetaRow {
  return { key: unsureKey(space), value: JSON.stringify([...unsure]) }
}
export interface Asked {
  whole: string
  mine: string
  theirs: string
}
export type Conflict =
  | { t: 'moved'; update: Uint8Array; seq: number; at: number }
  | { t: 'file'; base: string; local: string }
  | { t: 'merge'; base: string; local: string; from: string }
export type AgainstText = Conflict & { asked?: Asked }
export interface BlobConflict {
  t: 'blob'
  mine: string
  theirs: string
  at: number
}
export type Against = AgainstText | BlobConflict
export function againstBytes(against: Against): Uint8Array {
  if (!('local' in against) || !against.asked) return frame(against)
  return frame({ ...against, asked: { whole: against.asked.whole } })
}
function askedIn(value: unknown, local?: string): { asked?: Asked } {
  if (!isRecord(value)) return {}
  const { whole, mine = local, theirs = whole } = value
  if (typeof whole !== 'string' || typeof mine !== 'string' || typeof theirs !== 'string') return {}
  return { asked: { whole, mine, theirs } }
}
export function againstOf(bytes: Uint8Array): Against | null {
  const value = unframe(bytes)
  if (!isRecord(value)) return null
  const { t } = value
  if (t === 'moved') {
    const { update, seq, at } = value
    if (!(update instanceof Uint8Array) || !Number.isSafeInteger(seq)) return null
    return { t, update, seq: Number(seq), at: typeof at === 'number' ? at : 0, ...askedIn(value.asked) }
  }
  if (t === 'file') {
    const { base, local } = value
    if (typeof base !== 'string' || typeof local !== 'string') return null
    return { t, base, local, ...askedIn(value.asked, local) }
  }
  if (t === 'blob') {
    const { mine, theirs, at } = value
    if (typeof mine !== 'string' || typeof theirs !== 'string') return null
    return { t, mine, theirs, at: typeof at === 'number' ? at : 0 }
  }
  if (t === 'merge') {
    const { base, local, from } = value
    if (typeof base !== 'string' || typeof local !== 'string' || typeof from !== 'string') {
      return null
    }
    return { t, base, local, from, ...askedIn(value.asked, local) }
  }
  return null
}
export interface Used {
  at: number
  size: number
}
export interface Keeping {
  on: boolean
  readonly used: Tracked<Used>
  readonly going: Map<string, string>
  refused?: boolean
}
const KEEP = 'keep:'
export function keepKey(space: string): string {
  return `${KEEP}${space}`
}
export interface Kept {
  on: boolean
  refused: boolean
  going: Map<string, string>
  used?: Map<string, Used>
}
export function keepingOf(row: MetaRow): [string, Kept] | null {
  if (!row.key.startsWith(KEEP) || typeof row.value !== 'string') return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!isRecord(value)) return null
    const going = Array.isArray(value.going) ? value.going.filter((one) => typeof one === 'string') : []
    const hashes = isRecord(value.goingHashes) ? value.goingHashes : {}
    const hashOf = (path: string) => {
      const hash = hashes[path]
      return typeof hash === 'string' ? hash : ''
    }
    const kept: Kept = {
      on: value.on === true,
      refused: value.refused === true,
      going: new Map(going.map((path) => [path, hashOf(path)])),
    }
    if (isRecord(value.used)) {
      kept.used = new Map()
      for (const [id, one] of Object.entries(value.used)) {
        if (!Array.isArray(one)) continue
        const [at, size] = one as unknown[]
        if (typeof at === 'number' && typeof size === 'number') kept.used.set(id, { at, size })
      }
    }
    return [row.key.slice(KEEP.length), kept]
  } catch {
    return null
  }
}
export function keepingRow(space: string, keeping: Keeping): MetaRow {
  return {
    key: keepKey(space),
    value: JSON.stringify({
      on: keeping.on,
      going: [...keeping.going.keys()],
      ...(keeping.going.size ? { goingHashes: Object.fromEntries(keeping.going) } : {}),
      ...(keeping.refused ? { refused: true } : {}),
    }),
  }
}
const USED = 'used:'
export function usedOneKey(space: string, id: string): string {
  return `${USED}${space}/${id}`
}
export function usedOneRow(space: string, id: string, one: Used | undefined): MetaRow | undefined {
  return one && { key: usedOneKey(space, id), value: JSON.stringify([one.at, one.size]) }
}
export function usedOneOf(row: MetaRow): { space: string; id: string; used: Used } | null {
  if (!row.key.startsWith(USED) || typeof row.value !== 'string') return null
  const named = row.key.slice(USED.length)
  const cut = named.indexOf('/')
  if (cut <= 0 || cut === named.length - 1) return null
  try {
    const value: unknown = JSON.parse(row.value)
    if (!Array.isArray(value)) return null
    const [at, size] = value as unknown[]
    if (typeof at !== 'number' || typeof size !== 'number') return null
    return { space: named.slice(0, cut), id: named.slice(cut + 1), used: { at, size } }
  } catch {
    return null
  }
}
