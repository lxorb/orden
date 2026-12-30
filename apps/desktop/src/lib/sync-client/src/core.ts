import { isPad, type Times } from '@orden/sync-core'
import { createSubscriber, SvelteMap } from 'svelte/reactivity'
import { Doc } from './docs'
import { endedDoings } from './doing'
import { holdsDocument, type Judged, shapeOf, type Shape } from './kinds'
import { type Owe, SpaceState, Unsent, type Outboxed, type Went } from './places'
import {
  againstBytes,
  againstOf,
  goneKey,
  goneOf,
  doingOf,
  emptiedOf,
  unsureKey,
  unsureOf,
  rootKey,
  rootOf,
  rootRow,
  keepingOf,
  keepKey,
  numbersKey,
  numbersOf,
  numbersRow,
  orderingOf,
  orderKey,
  outgoingBytes,
  outgoingOf,
  sentKey,
  sentOf,
  sentRow,
  wantedOf,
  wantOneKey,
  wantOneOf,
  wantOneRow,
  Tracked,
  usedOneOf,
  type Wants,
  type Used,
  type Against,
  type BlobConflict,
  type Conflict,
  type DocNumbers,
  type Gone,
  type Kept,
  type Ordering,
  type Outgoing,
  binnedKey,
  binnedOf,
  carriedKey,
  firstKey,
  firstOf,
} from './records'
import {
  clear,
  get,
  put,
  remove,
  scan,
  type Change,
  type EntryRow,
  type HeldRow,
  type Query,
  type Rows,
  type SpaceRow,
  type SyncStore,
} from './store'
import { log, onePerKey, type RootMark, type SeenRoot } from '../../platform/src/api'
import type { Diskless } from './root-disk'
import type { World } from './world'

const CLIENTS = 'clients'
const SENT_KEPT = 8
export interface Classification {
  id: string
  base: string
  local: string
  remote: string
  times: Times
  held: boolean
}
export interface Stamp {
  readonly mtime: number
  readonly size: number
  readonly mark?: string | null
}
export function waits({ world }: Pick<Core, 'world'>, { at, wait }: { at: number; wait: number }): boolean {
  const passed = world.now() - at
  return passed >= 0 && passed < wait
}
export interface Refusal {
  why: 'full' | 'refused' | 'unanswered'
  at: number
  hash: string
  times: number
  wait: number
}
export interface Answer {
  asked: string
  chosen: string
  landed: boolean
}
export interface Holding {
  row: HeldRow
  saved?: boolean
  against: Against
}
export interface CoreEvents {
  resurrected: (event: { id: string; name: string; device: string }) => void
  held: () => void
  unsynced: (event: { id: string; name: string }) => void
  said: (words: string) => void
  file: (event: { id: string; text: string }) => void
  free: (event: { id: string }) => void
  placed: (event: { moved: number }) => void
  met: (event: Classification) => void
}
class Unkept extends Error {}
export function failed(what: string, error: unknown): void {
  if (!(error instanceof Unkept)) log('error', `sync: ${what} - ${String(error)}`)
}
export class Core {
  readonly spaces = new SvelteMap<string, SpaceState>()
  readonly numbers = new Map<string, DocNumbers>()
  private readonly generations = new Map<string, number>()
  private generation = 0
  readonly docs = new Map<string, Doc>()
  readonly binned = new Map<string, DocNumbers>()
  readonly pinned = new Set<string>()
  readonly held = new Map<string, Holding>()
  readonly answers = new Map<string, Answer>()
  private readonly sent = new Map<string, readonly string[]>()
  readonly wants = new Map<string, Wants>()
  readonly firsts = new Set<string>()
  readonly filesHeard = new Set<string>()
  readonly asidesShown = new Set<string>()
  readonly by = new Map<string, string>()
  readonly mine = new Set<string>()
  readonly carried = new Set<string>()
  readonly asked = new Set<string>()
  readonly epochs = new Map<string, number>()
  readonly touched = new Unsent()
  readonly stampWaiting = new Map<string, Stamp>()
  readonly toldToStay = new Set<string>()
  readonly unread = new Map<string, number>()
  readonly went: Went[] = []
  readonly refusedBytes = new Map<string, Refusal>()
  readonly events: Partial<CoreEvents> = {}
  readonly inHand = new Map<string, number>()
  readonly hands = new Map<Promise<void>, readonly string[]>()
  readonly unsyncedKept = new Set<string>()
  readonly unsyncedTold = new Set<string>()
  readonly unwrittenFor = new Map<string, number>()
  readonly stuck = new Set<string>()
  readonly silent = new Set<string>()
  gives = false
  readonly undone = new Set<SpaceState>()
  life = 0
  private writing: Promise<unknown> = Promise.resolve()
  private readonly due = new Map<string, () => Change>()
  private counter = 0
  private lastMade = 0
  private constructor(
    private readonly whole: World,
    readonly store: SyncStore,
  ) {}
  get world(): Diskless {
    return this.whole
  }
  get device(): string {
    return this.store.opened.device
  }
  static async open(world: World, store: SyncStore): Promise<Core> {
    const core = new Core(world, store)
    const [spaces, entries, outbox, meta, held] = await store.read([
      scan('spaces'),
      scan('entries'),
      scan('outbox'),
      scan('meta'),
      scan('held'),
    ])
    const orderings = new Map<string, Ordering>()
    const gones = new Map<string, Gone>()
    const emptieds = new Map<string, string[]>()
    const unsures = new Map<string, string[]>()
    const keepings = new Map<string, Kept>()
    const useds = new Map<string, [string, Used][]>()
    const roots = new Map<string, SeenRoot>()
    const doings: NonNullable<ReturnType<typeof doingOf>>[] = []
    for (const row of meta) {
      const keeping = keepingOf(row)
      if (keeping) keepings.set(...keeping)
      const ordering = orderingOf(row)
      if (ordering) orderings.set(ordering.space, ordering.ordering)
      const gone = goneOf(row)
      if (gone) gones.set(gone.space, gone.gone)
      const emptied = emptiedOf(row)
      if (emptied) emptieds.set(emptied.space, emptied.paths)
      const unsure = unsureOf(row)
      if (unsure) unsures.set(unsure.space, unsure.ids)
      const root = rootOf(row)
      if (root) roots.set(...root)
      if (row.key.startsWith('root:')) core.owe('meta', row.key)
      const read = numbersOf(row)
      if (read) core.numbers.set(read.id, read.numbers)
      const sent = sentOf(row)
      if (sent) core.sent.set(sent.id, sent.sent)
      const binned = binnedOf(row)
      if (binned) core.binned.set(binned.id, binned.numbers)
      const first = firstOf(row)
      if (first !== null) core.firsts.add(first)
      if (row.key.startsWith(FILES)) core.filesHeard.add(row.key.slice(FILES.length))
      if (row.key.startsWith(ASIDES)) core.asidesShown.add(row.key.slice(ASIDES.length))
      if (row.key.startsWith(GEN)) {
        core.generations.set(row.key.slice(GEN.length), Number(row.value) || 0)
      }
      if (row.key === CLIENTS) core.generation = Number(row.value) || 0
      if (row.key === COUNTER) core.counter = Number(row.value) || 0
      const wanted = root ? null : wantedOf(row)
      if (wanted) {
        const wants = core.wanted(wanted.space)
        for (const [id, one] of wanted.wanted) wants.set(id, one)
        core.owe('meta', row.key)
      }
      const one = wantOneOf(row)
      if (one) core.wanted(one.space).took(one.id, one.wanted)
      const doing = doingOf(row)
      if (doing) doings.push(doing)
      const usedHere = usedOneOf(row)
      if (usedHere) {
        const list = useds.get(usedHere.space) ?? []
        list.push([usedHere.id, usedHere.used])
        useds.set(usedHere.space, list)
      }
    }
    for (const id of core.numbers.keys()) if (core.binned.delete(id)) core.owe('meta', binnedKey(id))
    if (!store.opened.wasClean) {
      core.generation += 1
      core.owe('meta', CLIENTS, () => ({ key: CLIENTS, value: core.generation }))
      await core.commit()
    }
    for (const space of spaces) {
      const mine = entries.filter((entry) => entry.space_id === space.space_id)
      for (const { id, local_path } of mine) if (local_path) core.unbin(id)
      const waiting: Outboxed[] = []
      for (const row of outbox) {
        core.lastMade = Math.max(core.lastMade, row.made_at)
        if (row.space_id !== space.space_id) continue
        const record = outgoingOf(row.op)
        if (record) waiting.push({ row, record })
      }
      const state = core.spaced(space, mine, waiting, orderings.get(space.space_id))
      for (const [key, went] of gones.get(space.space_id) ?? []) state.gone.set(key, went)
      for (const path of emptieds.get(space.space_id) ?? []) state.emptied.set(path, true)
      for (const id of unsures.get(space.space_id) ?? []) state.unsure.add(id)
      Object.assign(state, roots.get(space.space_id))
      const { going = new Map<string, string>(), used: old, ...keeping } = keepings.get(space.space_id) ?? {}
      Object.assign(state.keeping, keeping)
      for (const [path, hash] of going) state.keeping.going.set(path, hash)
      const { used } = state.keeping
      for (const [id, one] of useds.get(space.space_id) ?? []) used.set(id, one)
      core.spaces.set(space.space_id, state)
      for (const [id, one] of old ?? []) if (!used.has(id)) used.set(id, one)
      if (old) state.keeps({})
    }
    for (const { space, id, doing } of doings) {
      const state = core.spaces.get(space)
      if (state) core.undone.add(state)
      state?.doing.took(id, doing)
    }
    for (const row of held) {
      const against = againstOf(row.remote)
      if (against) core.held.set(row.id, { row, against })
    }
    return core
  }
  readonly owe: Owe = (table, key, now = () => null) => {
    this.owed(`${table}/${key}`, () => {
      const row = now()
      return row ? (put(table, row) as Change) : remove(table, key)
    })
  }
  private owed(at: string, now: () => Change): void {
    this.due.delete(at)
    this.due.set(at, now)
  }
  private spaced(row: SpaceRow, entries: EntryRow[] = [], outbox: Outboxed[] = [], ordering?: Ordering): SpaceState {
    const owe: Owe = (table, key, now) => {
      if (this.spaces.get(row.space_id) === space) this.owe(table, key, now)
    }
    const space = new SpaceState(
      row,
      entries,
      outbox,
      this.device,
      this.whole,
      ordering,
      this.lastByMe,
      owe,
      () => this.commit(true),
      this.went,
      this.unbin,
    )
    return space
  }
  private queued: Promise<void> | null = null
  private lasts = false
  private unkept: string | null = null
  commit(lasts = false): Promise<void> {
    this.lasts ||= lasts
    if (this.queued) return this.queued
    const next = this.writing.then(async () => {
      try {
        if (this.clean && this.due.size) await this.store.cleanExit(false)
        this.clean &&= !this.due.size
      } finally {
        this.queued = null
      }
      const { lasts } = this
      this.lasts = false
      const due = [...this.due]
      if (!due.length) return
      const written = due.map(([, now]) => now())
      await this.store.write(written, lasts).catch((error: unknown) => {
        const why = String(error)
        if (why !== this.unkept) log('error', `sync: what changed is not written down, and is tried again - ${why}`)
        this.unkept = why
        throw new Unkept(error instanceof Error ? error.message : why, { cause: error })
      })
      this.unkept = null
      for (const [at, now] of due) if (this.due.get(at) === now) this.due.delete(at)
      for (const one of written) {
        if (one.t === 'delete' && one.table === 'held' && !this.held.has(one.key)) this.events.free?.({ id: one.key })
      }
    })
    this.queued = next
    this.writing = next.catch(() => undefined)
    return next
  }
  private clean = false
  endedCleanly(): Promise<void> {
    const next = this.writing.then(async () => {
      await this.store.cleanExit(true)
      this.clean = true
    })
    this.writing = next.catch(() => undefined)
    return next
  }
  nextId(prefix: string): string {
    this.counter += 1
    this.owe('meta', COUNTER, () => ({ key: COUNTER, value: this.counter }))
    const random = Math.floor(this.world.random() * 2 ** 32).toString(36)
    return `${this.device}.${prefix}${this.counter.toString(36)}.${random}`
  }
  readonly lastByMe = (id: string): boolean => {
    const by = this.by.get(id)
    return by !== undefined && this.mine.has(by)
  }
  freshClient(): number {
    return (Math.floor(this.world.random() * 0xffffffff) >>> 0) + 1
  }
  addSpace(spaceId: string, root: string, role: string | null): void {
    const space = this.spaced({ space_id: spaceId, root, cursor: 0, role, store: null })
    this.spaces.set(spaceId, space)
    space.says({})
  }
  forgetSpace(spaceId: string): void {
    const space = this.spaces.get(spaceId)
    if (!space) return
    for (const { id } of [...space.entries.values()]) {
      this.letGo(id)
      if (this.hasDoc(id) || this.binned.has(id)) this.discard(id)
      space.drop(id)
    }
    space.unqueue(space.outbox)
    space.keeping.used.clear()
    space.doing.clear()
    this.wants.get(spaceId)?.clear()
    this.spaces.delete(spaceId)
    this.wants.delete(spaceId)
    for (const table of ['entries', 'outbox'] as const) this.owed(`${table} of ${spaceId}`, () => clear(table, spaceId))
    this.owe('spaces', spaceId)
    if (this.filesHeard.delete(spaceId)) this.owe('meta', FILES + spaceId)
    if (this.asidesShown.delete(spaceId)) this.owe('meta', ASIDES + spaceId)
    for (const key of [orderKey, goneKey, unsureKey, keepKey, rootKey]) this.owe('meta', key(spaceId))
  }
  startOver(spaceId: string): void {
    const row = this.spaces.get(spaceId)?.row
    if (!row) return
    this.forgetSpace(spaceId)
    this.addSpace(spaceId, row.root, row.role)
  }
  firstDone(spaceId: string): void {
    this.firsts.add(spaceId)
    this.owe('meta', firstKey(spaceId), () => ({ key: firstKey(spaceId), value: 1 }))
    this.owe('meta', carriedKey(this.spaces.get(spaceId)?.row.root ?? ''))
  }
  heardFiles(spaceId: string): void {
    if (this.filesHeard.has(spaceId)) return
    this.filesHeard.add(spaceId)
    this.owe('meta', FILES + spaceId, () => ({ key: FILES + spaceId, value: 1 }))
  }
  showedAsides(spaceId: string): Promise<void> {
    this.asidesShown.add(spaceId)
    this.owe('meta', ASIDES + spaceId, () => ({ key: ASIDES + spaceId, value: 1 }))
    return this.commit()
  }
  rootSeen(space: SpaceState, { rootId, left }: Pick<RootMark, 'rootId' | 'left'>): void {
    Object.assign(space, { rootId, left })
    this.owe('meta', rootKey(space.id), () => rootRow(space.id, { rootId, left }))
  }
  private rootsChanged = (): void => undefined
  private readonly followsRoots = createSubscriber((update) => {
    this.rootsChanged = update
  })
  get spaceIds(): Record<string, string> {
    this.followsRoots()
    return Object.fromEntries([...this.spaces.values()].map(({ id, row }) => [row.root, id]))
  }
  rootMoved(spaceId: string, root: string): void {
    this.spaces.get(spaceId)?.says({ root })
    this.rootsChanged()
  }
  rootCopied(space: SpaceState, root: string): void {
    Object.assign(space, { rootId: null, left: undefined })
    this.owe('meta', rootKey(space.id))
    this.rootMoved(space.id, root)
  }
  spaceOf(id: string): SpaceState | null {
    for (const space of this.spaces.values()) if (space.entries.has(id)) return space
    return null
  }
  entry(id: string): EntryRow | null {
    return this.spaceOf(id)?.entries.get(id) ?? null
  }
  shapeOfEntry(id: string): Shape | null {
    const entry = this.entry(id)
    return entry ? shapeOf(entry.kind) : null
  }
  get reorders(): number {
    return [...this.spaces.values()].reduce((sum, space) => sum + space.reorders, 0)
  }
  wanted(space: string): Wants {
    const known = this.wants.get(space)
    if (known) return known
    const wants: Wants = new Tracked((id) => {
      if (this.wants.get(space) !== wants) return
      this.owe('meta', wantOneKey(space, id), () => wantOneRow(space, id, wants.get(id)))
    })
    this.wants.set(space, wants)
    return wants
  }
  hasDoc(id: string): boolean {
    return this.docs.has(id) || this.numbers.has(id)
  }
  async doc(id: string): Promise<Doc | null> {
    if (!this.busy) throw new Error('a note is read outside use')
    const held = this.docs.get(id)
    if (held) return held
    const numbers = this.numbers.get(id)
    const shape = this.shapeOfEntry(id) ?? 'words'
    if (!numbers) return null
    const row = await this.kept('docs', id)
    const again = this.docs.get(id)
    if (again) return again
    if (!row || this.numbers.get(id) !== numbers) return null
    const doc = Doc.fromRow(row, numbers, shape, () => this.world.now(), this.changed)
    this.adopt(doc)
    return doc
  }
  made(id: string, shape: Shape, epoch: number, confirmed?: Uint8Array, seq = 0): Doc {
    if (this.binned.delete(id)) this.owe('meta', binnedKey(id))
    const doc = Doc.fresh(id, shape, epoch, this.freshClient(), () => this.world.now(), this.changed, confirmed, seq)
    this.generations.set(id, this.generation)
    this.adopt(doc)
    this.changed(doc)
    return doc
  }
  private adopt(doc: Doc) {
    this.docs.set(doc.id, doc)
    if ((this.generations.get(doc.id) ?? 0) < this.generation) {
      this.generations.set(doc.id, this.generation)
      doc.rotate(this.freshClient())
    }
  }
  private readonly changed = (doc: Doc): void => {
    const { id } = doc
    if (!this.current(doc)) return
    this.numbers.set(id, doc.numbers())
    const generation = this.generations.get(id) ?? 0
    this.owe('docs', id, () => doc.row())
    this.owe('meta', numbersKey(id), () => numbersRow(id, doc.numbers()))
    this.owe('meta', `${GEN}${id}`, () => ({ key: `${GEN}${id}`, value: generation }))
  }
  flush(): void {
    for (const doc of this.docs.values()) doc.flush()
  }
  private async kept<T extends 'docs' | 'written'>(table: T, id: string): Promise<Rows[T] | null> {
    const due = () => this.due.get(`${table}/${id}`)?.()
    const [row] = due() ? [null] : await this.store.read([get(table, id) as Query])
    const now = due()
    if (!now) return row as Rows[T] | null
    return now.t === 'put' ? (now.row as Rows[T]) : null
  }
  async written(id: string): Promise<string | null> {
    return (await this.kept('written', id))?.text ?? null
  }
  sentTo(id: string): readonly string[] {
    return this.sent.get(id) ?? []
  }
  sends(id: string, words: string): void {
    const sent = this.sentTo(id)
    if (sent.at(-1) === words) return
    this.sentNow(id, [...sent.filter((one) => one !== words), words].slice(-SENT_KEPT))
  }
  landed(id: string, words: string): void {
    this.docs.get(id)?.filed(words)
    this.owe('written', id, () => (this.entry(id) ? { id, text: words } : null))
    const answer = this.answers.get(id)
    if (answer && words !== answer.asked) answer.landed = true
    const sent = this.sentTo(id)
    const at = sent.indexOf(words)
    this.sentNow(id, at < 0 ? [] : sent.slice(at + 1))
  }
  private sentNow(id: string, sent: readonly string[]): void {
    if (sent.length) this.sent.set(id, sent)
    else if (!this.sent.delete(id)) return
    this.owe('meta', sentKey(id), () => (sent.length ? sentRow(id, sent) : null))
  }
  readsAgain(id: string): void {
    if (!this.unread.has(id)) this.unread.set(id, 0)
  }
  handOn(normed: string): boolean {
    const folded = (one: string) => (this.world.foldsCase ? one.toLowerCase() : one)
    return [...this.hands.values()].flat().some((one) => `${folded(normed)}/`.startsWith(`${folded(one)}/`))
  }
  forget(id: string): void {
    if (!this.hasPending(id) && !this.binned.get(id)?.pending) this.discard(id)
  }
  discard(id: string): void {
    this.closed(id)
    this.owe('docs', id)
    this.owe('written', id)
    this.sentNow(id, [])
    if (this.binned.delete(id)) this.owe('meta', binnedKey(id))
  }
  drop(space: SpaceState, id: string): void {
    space.drop(id)
    this.discard(id)
  }
  private closed(id: string): void {
    this.docs.get(id)?.close()
    this.docs.delete(id)
    this.numbers.delete(id)
    this.generations.delete(id)
    this.pinned.delete(id)
    this.owe('meta', numbersKey(id))
    this.owe('meta', `${GEN}${id}`)
  }
  bin(id: string): void {
    this.docs.get(id)?.flush()
    const numbers = this.numbers.get(id)
    if (!numbers) {
      this.forget(id)
      return
    }
    this.closed(id)
    this.binned.set(id, numbers)
    this.owe('meta', binnedKey(id), () => ({ ...numbersRow(id, numbers), key: binnedKey(id) }))
  }
  async shownInBin(id: string): Promise<Rows['docs'] | null> {
    const numbers = this.binned.get(id)
    return numbers && (!numbers.behind || numbers.typed) ? await this.kept('docs', id) : null
  }
  readonly unbin = (id: string): void => {
    const numbers = this.binned.get(id)
    if (!numbers) return
    this.binned.delete(id)
    this.owe('meta', binnedKey(id))
    this.numbers.set(id, numbers)
    this.owe('meta', numbersKey(id), () => numbersRow(id, numbers))
  }
  hasPending(id: string): boolean {
    const doc = this.docs.get(id)
    if (doc) return doc.hasPending
    return this.numbers.get(id)?.pending ?? false
  }
  private readonly making = onePerKey()
  oneAt<T>(path: string, work: () => Promise<T>): Promise<T> {
    const at = path.replace(/\\/g, '/').normalize('NFC')
    const key = this.world.foldsCase ? at.toLowerCase() : at
    return this.making(key, work)
  }
  private busy = 0
  async use<T>(work: () => Promise<T>, space?: SpaceState | null): Promise<T> {
    this.busy += 1
    try {
      await this.ended(space)
      return await work()
    } finally {
      this.busy -= 1
      if (!this.busy) this.release()
    }
  }
  rested(): void {
    if (this.busy === 1) this.release()
  }
  private readonly judging = new Map<SpaceState, Promise<void>>()
  ended(space?: SpaceState | null): Promise<void> | undefined {
    for (const one of this.undone) if (!this.judging.has(one)) this.judging.set(one, this.judged(one))
    return space ? this.judging.get(space) : undefined
  }
  private async judged(space: SpaceState): Promise<void> {
    try {
      const ours = this.spaces.get(space.id) === space
      if (ours) await endedDoings(this, space)
      await this.commit()
      if (!ours || !space.leftOver().length) this.undone.delete(space)
    } catch (error) {
      failed('what was judged was not written down', error)
    } finally {
      this.judging.delete(space)
    }
  }
  current(doc: Doc): boolean {
    return this.docs.get(doc.id) === doc
  }
  private release() {
    for (const [id, doc] of this.docs) {
      if (this.pinned.has(id) || this.due.has(`docs/${id}`) || doc.unsaved.length || doc.savedUnread) continue
      doc.close()
      this.docs.delete(id)
    }
  }
  queue(space: SpaceState, record: Outgoing, seen = space.row.cursor): void {
    this.lastMade = Math.max(this.world.now(), this.lastMade + 1)
    const row = {
      op_id: record.t === 'op' ? record.op.op : this.nextId(record.t),
      space_id: space.id,
      op: outgoingBytes(record),
      seen,
      made_at: this.lastMade,
    }
    space.queue({ row, record })
  }
  met(shape: Shape, meeting: Omit<Classification, 'held'>, { resolution }: Judged): void {
    if (shape === 'link') return
    this.events.met?.({ ...meeting, held: resolution === null })
  }
  hold(doc: Doc, conflict: Conflict, by: string | null): boolean {
    doc.flush()
    if (isPad(this.spaceOf(doc.id)?.id ?? '')) {
      doc.takesBoth(conflict)
      return false
    }
    this.holding(doc.id, { ...conflict, asked: doc.asked(conflict) }, by)
    return true
  }
  holdBlob(id: string, against: BlobConflict): void {
    this.holding(id, against, this.by.get(id) ?? null)
  }
  private holding(id: string, against: Against, device: string | null): void {
    const row = { id, remote: againstBytes(against), remote_sv: new Uint8Array(), device, at: this.world.now() }
    this.held.set(id, { row, against })
    this.answers.delete(id)
    this.owe('held', id, () => row)
    this.events.held?.()
  }
  letGo(id: string): void {
    if (!this.held.delete(id)) return
    this.owe('held', id)
    this.events.held?.()
  }
  isHeld(id: string): boolean {
    return this.held.has(id)
  }
  static isDocument(entry: EntryRow): boolean {
    return holdsDocument(entry.kind)
  }
}
const GEN = 'gen:'
const FILES = 'files:'
const ASIDES = 'asides:'
const COUNTER = 'counter'
