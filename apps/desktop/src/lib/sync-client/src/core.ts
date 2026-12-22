import type { Times } from '@orden/sync-core'
import { SvelteMap } from 'svelte/reactivity'
import { Doc } from './docs'
import { holdsDocument, shapeOf, type Shape } from './kinds'
import { SpaceState, Unsent, type Outboxed } from './places'
import {
  againstBytes,
  againstOf,
  goneKey,
  goneOf,
  emptiedOf,
  unsureKey,
  unsureOf,
  rootKey,
  rootOf,
  keepingOf,
  keepKey,
  numbersKey,
  numbersOf,
  numbersRow,
  orderingOf,
  orderingRow,
  orderKey,
  outgoingBytes,
  outgoingOf,
  sentKey,
  sentOf,
  sentRow,
  wantKey,
  wantedOf,
  wantOneKey,
  wantOneOf,
  wantOneRow,
  keepingRow,
  Tracked,
  usedOneKey,
  usedOneOf,
  usedOneRow,
  type Wanted,
  type Wants,
  type Used,
  type Against,
  type BlobConflict,
  type Conflict,
  type DocNumbers,
  type Gone,
  type Keeping,
  type Ordering,
  type Outgoing,
  binnedKey,
  binnedOf,
  earlyKey,
  earlyOf,
  earlyRow,
  firstKey,
  firstOf,
  type Early,
} from './records'
import { clear, get, put, remove, scan, type Change, type EntryRow, type HeldRow, type SyncStore } from './store'
import type { RootMark, SeenRoot } from '../../platform/src/api'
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
  merged?: string
  held: boolean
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
  readonly writtenNow = new Map<string, string>()
  private readonly sent = new Map<string, readonly string[]>()
  readonly wants = new Map<string, Wants>()
  readonly firsts = new Set<string>()
  readonly early = new Map<string, Map<string, Early>>()
  readonly by = new Map<string, string>()
  readonly mine = new Set<string>()
  readonly carried = new Set<string>()
  readonly asked = new Set<string>()
  readonly epochs = new Map<string, number>()
  readonly classified: Classification[] = []
  readonly touched = new Unsent()
  readonly stampWaiting = new Map<string, { mtime: number; size: number }>()
  readonly unreadFor = new Map<string, number>()
  readonly unfolded = new Set<string>()
  readonly refusedBytes = new Map<string, Refusal>()
  readonly events: Partial<CoreEvents> = {}
  readonly inHand = new Map<string, number>()
  readonly handPaths: string[] = []
  readonly unsyncedKept = new Set<string>()
  readonly unsyncedTold = new Set<string>()
  readonly unwrittenFor = new Map<string, number>()
  life = 0
  private writing: Promise<unknown> = Promise.resolve()
  private refused: Change[] = []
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
    const keepings = new Map<string, Keeping>()
    const useds = new Map<string, [string, Used][]>()
    const roots = new Map<string, SeenRoot>()
    for (const row of meta) {
      const keeping = keepingOf(row)
      if (keeping) keepings.set(keeping.space, keeping.keeping)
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
      const read = numbersOf(row)
      if (read) core.numbers.set(read.id, read.numbers)
      const sent = sentOf(row)
      if (sent) core.sent.set(sent.id, sent.sent)
      const binned = binnedOf(row)
      if (binned) core.binned.set(binned.id, binned.numbers)
      const first = firstOf(row)
      if (first !== null) core.firsts.add(first)
      const early = earlyOf(row)
      if (early) core.early.set(early.space, early.early)
      if (row.key.startsWith(GEN)) {
        core.generations.set(row.key.slice(GEN.length), Number(row.value) || 0)
      }
      if (row.key === CLIENTS) core.generation = Number(row.value) || 0
      if (row.key === COUNTER) core.counter = Number(row.value) || 0
      const wanted = wantedOf(row)
      if (wanted) {
        const wants = core.wanted(wanted.space)
        for (const [id, one] of wanted.wanted) wants.set(id, one)
        wants.inOneRow = true
      }
      const one = wantOneOf(row)
      if (one) core.wanted(one.space).took(one.id, one.wanted)
      const usedHere = usedOneOf(row)
      if (usedHere) {
        const list = useds.get(usedHere.space) ?? []
        list.push([usedHere.id, usedHere.used])
        useds.set(usedHere.space, list)
      }
    }
    if (!store.opened.wasClean) {
      core.generation += 1
      await core.commit([put('meta', { key: CLIENTS, value: core.generation })])
    }
    for (const space of spaces) {
      const mine = entries.filter((entry) => entry.space_id === space.space_id)
      const waiting: Outboxed[] = []
      for (const row of outbox) {
        core.lastMade = Math.max(core.lastMade, row.made_at)
        if (row.space_id !== space.space_id) continue
        const record = outgoingOf(row.op)
        if (record) waiting.push({ row, record })
      }
      const state = new SpaceState(
        space,
        mine,
        waiting,
        core.device,
        world,
        orderings.get(space.space_id),
        core.lastByMe,
      )
      state.gone = gones.get(space.space_id) ?? state.gone
      for (const path of emptieds.get(space.space_id) ?? []) state.emptied.add(path)
      for (const id of unsures.get(space.space_id) ?? []) state.unsure.add(id)
      Object.assign(state, roots.get(space.space_id))
      state.keeping = keepings.get(space.space_id) ?? state.keeping
      for (const [id, one] of useds.get(space.space_id) ?? []) state.keeping.used.took(id, one)
      core.spaces.set(space.space_id, state)
    }
    for (const row of held) {
      const against = againstOf(row.remote)
      if (against) core.held.set(row.id, { row, against })
    }
    return core
  }
  commit(changes: readonly Change[]): Promise<void> {
    const wanted = this.wantChanges()
    if (!changes.length && !wanted.length && !this.refused.length) {
      return this.writing.then(() => undefined)
    }
    const next = this.writing.then(async () => {
      if (this.clean) {
        await this.store.cleanExit(false)
        this.clean = false
      }
      const batch = [...this.refused, ...changes, ...wanted]
      this.refused = []
      try {
        await this.store.write(batch)
      } catch (error) {
        this.refused = batch
        throw error
      }
      for (const one of batch) {
        if (one.t === 'delete' && one.table === 'held' && !this.held.has(one.key)) this.events.free?.({ id: one.key })
        if (one.t !== 'put' || one.table !== 'written') continue
        if (this.writtenNow.get(one.row.id) === one.row.text) this.writtenNow.delete(one.row.id)
      }
    })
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
    const random = Math.floor(this.world.random() * 2 ** 32).toString(36)
    return `${this.device}.${prefix}${this.counter.toString(36)}.${random}`
  }
  counterRow(): Change {
    return put('meta', { key: COUNTER, value: this.counter })
  }
  readonly lastByMe = (id: string): boolean => {
    const by = this.by.get(id)
    return by !== undefined && this.mine.has(by)
  }
  freshClient(): number {
    return (Math.floor(this.world.random() * 0xffffffff) >>> 0) + 1
  }
  addSpace(spaceId: string, root: string, role: string | null): Change[] {
    const row = { space_id: spaceId, root, cursor: 0, role, store: null }
    const space = new SpaceState(row, [], [], this.device, this.whole, undefined, this.lastByMe)
    this.spaces.set(spaceId, space)
    return [put('spaces', row)]
  }
  forgetSpace(spaceId: string): Change[] {
    const space = this.spaces.get(spaceId)
    if (!space) return []
    const changes: Change[] = []
    for (const entry of space.entries.values()) {
      changes.push(...this.letGoChanges(entry.id))
      if (this.hasDoc(entry.id) || this.binned.has(entry.id)) changes.push(...this.forgetChanges(entry.id))
    }
    this.spaces.delete(spaceId)
    for (const id of new Set([...space.keeping.used.keys(), ...space.keeping.used.dirty])) {
      changes.push(remove('meta', usedOneKey(spaceId, id)))
    }
    const wants = this.wants.get(spaceId)
    for (const id of new Set([...(wants?.keys() ?? []), ...(wants?.dirty ?? [])])) {
      changes.push(remove('meta', wantOneKey(spaceId, id)))
    }
    this.wants.delete(spaceId)
    changes.push(
      clear('entries', spaceId),
      clear('outbox', spaceId),
      remove('spaces', spaceId),
      remove('meta', wantKey(spaceId)),
      remove('meta', orderKey(spaceId)),
      remove('meta', goneKey(spaceId)),
      remove('meta', unsureKey(spaceId)),
      remove('meta', keepKey(spaceId)),
      remove('meta', rootKey(spaceId)),
    )
    return changes
  }
  firstDone(spaceId: string): Change[] {
    this.firsts.add(spaceId)
    this.early.delete(spaceId)
    return [put('meta', { key: firstKey(spaceId), value: 1 }), remove('meta', earlyKey(spaceId))]
  }
  removedEarly(spaceId: string, path: string, early: Early): Change[] {
    if (this.firsts.has(spaceId)) return []
    const known = this.early.get(spaceId) ?? new Map<string, Early>()
    this.early.set(spaceId, known.set(path, early))
    return [put('meta', earlyRow(spaceId, known))]
  }
  rootSeen(space: SpaceState, { rootId, left }: RootMark): Change[] {
    Object.assign(space, { rootId, left })
    return [put('meta', { key: rootKey(space.id), value: left ? `${rootId}\n${left}` : rootId })]
  }
  rootMoved(spaceId: string, root: string): Change[] {
    const space = this.spaces.get(spaceId)
    if (!space) return []
    space.row = { ...space.row, root }
    return [put('spaces', { ...space.row })]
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
  entryChanges(rows: Iterable<EntryRow>): Change[] {
    return [...rows].map((row) => put('entries', { ...row }))
  }
  reorders = 0
  orderChanges(space: SpaceState): Change[] {
    if (!space.repositioned) return []
    space.repositioned = false
    this.reorders += 1
    return [put('meta', orderingRow(space.id, space.ordering))]
  }
  wanted(space: string): Wants {
    let wanted = this.wants.get(space)
    if (!wanted) {
      wanted = new Tracked<Wanted>()
      this.wants.set(space, wanted)
    }
    return wanted
  }
  private wantChanges(): Change[] {
    const changes: Change[] = []
    for (const [space, wants] of this.wants) {
      if (wants.inOneRow) {
        changes.push(remove('meta', wantKey(space)))
        wants.inOneRow = false
      }
      for (const id of wants.dirty) {
        const one = wants.get(id)
        changes.push(one ? put('meta', wantOneRow(space, id, one)) : remove('meta', wantOneKey(space, id)))
      }
      wants.dirty.clear()
    }
    for (const space of this.spaces.values()) {
      const used = space.keeping.used
      if (used.inOneRow) {
        changes.push(put('meta', keepingRow(space.id, space.keeping)))
        used.inOneRow = false
      }
      for (const id of used.dirty) {
        const one = used.get(id)
        changes.push(one ? put('meta', usedOneRow(space.id, id, one)) : remove('meta', usedOneKey(space.id, id)))
      }
      used.dirty.clear()
    }
    return changes
  }
  hasDoc(id: string): boolean {
    return this.docs.has(id) || this.numbers.has(id)
  }
  async doc(id: string): Promise<Doc | null> {
    const held = this.docs.get(id)
    if (held) return held
    const numbers = this.numbers.get(id)
    const shape = this.shapeOfEntry(id) ?? 'words'
    if (!numbers) return null
    const [row] = await this.store.read([get('docs', id)])
    const again = this.docs.get(id)
    if (again) return again
    if (!row) return null
    const doc = Doc.fromRow(row, numbers, shape, () => this.world.now())
    this.adopt(doc)
    return doc
  }
  made(id: string, shape: Shape, epoch: number, confirmed?: Uint8Array, seq = 0): Doc {
    const doc = Doc.fresh(id, shape, epoch, this.freshClient(), () => this.world.now(), confirmed, seq)
    this.generations.set(id, this.generation)
    this.adopt(doc)
    return doc
  }
  private adopt(doc: Doc) {
    this.docs.set(doc.id, doc)
    this.numbers.set(doc.id, doc.numbers())
    if ((this.generations.get(doc.id) ?? 0) < this.generation) {
      doc.rotate(this.freshClient())
      this.generations.set(doc.id, this.generation)
    }
  }
  docChanges(doc: Doc): Change[] {
    doc.dirty = false
    this.numbers.set(doc.id, doc.numbers())
    return [
      put('docs', doc.row()),
      put('meta', numbersRow(doc.id, doc.numbers())),
      put('meta', { key: `${GEN}${doc.id}`, value: this.generations.get(doc.id) ?? 0 }),
    ]
  }
  dirtyChanges(): Change[] {
    const out: Change[] = []
    for (const doc of this.docs.values()) if (doc.dirty) out.push(...this.docChanges(doc))
    return out
  }
  sentTo(id: string): readonly string[] {
    return this.sent.get(id) ?? []
  }
  sends(id: string, words: string): Change[] {
    const sent = this.sentTo(id)
    if (sent.at(-1) === words) return []
    return this.sentChanges(id, [...sent.filter((one) => one !== words), words].slice(-SENT_KEPT))
  }
  landed(id: string, words: string): Change[] {
    this.writtenNow.set(id, words)
    const answer = this.answers.get(id)
    if (answer && words !== answer.asked) answer.landed = true
    const sent = this.sentTo(id)
    const at = sent.indexOf(words)
    return this.sentChanges(id, at < 0 ? [] : sent.slice(at + 1))
  }
  private sentChanges(id: string, sent: readonly string[]): Change[] {
    if (!sent.length) return this.sent.delete(id) ? [remove('meta', sentKey(id))] : []
    this.sent.set(id, sent)
    return [put('meta', sentRow(id, sent))]
  }
  forgetChanges(id: string): Change[] {
    this.writtenNow.delete(id)
    const changes = [remove('docs', id), remove('written', id), ...this.sentChanges(id, []), ...this.closedChanges(id)]
    if (this.binned.delete(id)) changes.push(remove('meta', binnedKey(id)))
    return changes
  }
  private closedChanges(id: string): Change[] {
    this.docs.get(id)?.close()
    this.docs.delete(id)
    this.numbers.delete(id)
    this.generations.delete(id)
    this.pinned.delete(id)
    return [remove('meta', numbersKey(id)), remove('meta', `${GEN}${id}`)]
  }
  binChanges(id: string): Change[] {
    const doc = this.docs.get(id)
    doc?.flush()
    const numbers = doc?.numbers() ?? this.numbers.get(id)
    if (!numbers || (!numbers.pending && this.held.get(id)?.against.t !== 'file')) return this.forgetChanges(id)
    this.binned.set(id, numbers)
    return [
      ...(doc ? [put('docs', doc.row())] : []),
      ...this.closedChanges(id),
      put('meta', { key: binnedKey(id), value: JSON.stringify(numbers) }),
    ]
  }
  async unbinned(id: string): Promise<{ doc: Doc; changes: Change[] } | null> {
    if (!this.binned.has(id)) return null
    await this.commit([])
    const numbers = this.binned.get(id)
    if (!numbers || this.hasDoc(id)) return null
    this.binned.delete(id)
    this.numbers.set(id, numbers)
    const doc = await this.doc(id)
    if (!doc) this.numbers.delete(id)
    return doc && { doc, changes: [...this.docChanges(doc), remove('meta', binnedKey(id))] }
  }
  hasPending(id: string): boolean {
    const doc = this.docs.get(id)
    if (doc) return doc.hasPending
    return this.numbers.get(id)?.pending ?? false
  }
  private readonly making = new Map<string, Promise<unknown>>()
  async oneAt<T>(path: string, work: () => Promise<T>): Promise<T> {
    const at = path.replace(/\\/g, '/').normalize('NFC')
    const key = this.world.foldsCase ? at.toLowerCase() : at
    const mine = (this.making.get(key) ?? Promise.resolve()).then(work)
    const settled = mine.catch(() => undefined)
    this.making.set(key, settled)
    try {
      return await mine
    } finally {
      if (this.making.get(key) === settled) this.making.delete(key)
    }
  }
  private busy = 0
  async use<T>(work: () => Promise<T>): Promise<T> {
    this.busy += 1
    try {
      return await work()
    } finally {
      this.busy -= 1
      if (!this.busy) this.release()
    }
  }
  current(doc: Doc): boolean {
    return this.docs.get(doc.id) === doc
  }
  private release() {
    for (const [id, doc] of this.docs) {
      if (this.pinned.has(id) || doc.dirty || doc.unsaved.length) continue
      doc.close()
      this.docs.delete(id)
    }
  }
  outgoing(space: SpaceState, record: Outgoing, seen: number): { one: Outboxed; change: Change } {
    this.lastMade = Math.max(this.world.now(), this.lastMade + 1)
    const row = {
      op_id: record.t === 'op' ? record.op.op : this.nextId(record.t),
      space_id: space.id,
      op: outgoingBytes(record),
      seen,
      made_at: this.lastMade,
    }
    const one: Outboxed = { row, record }
    return { one, change: put('outbox', row) }
  }
  holdChanges(doc: Doc, conflict: Conflict, by: string | null): Change[] {
    const kept = doc.flush() ? this.docChanges(doc) : []
    return [...kept, ...this.holding(doc.id, { ...conflict, asked: doc.asked(conflict) }, by)]
  }
  holdBlobChanges(id: string, against: BlobConflict): Change[] {
    return this.holding(id, against, this.by.get(id) ?? null)
  }
  private holding(id: string, against: Against, device: string | null): Change[] {
    const row = { id, remote: againstBytes(against), remote_sv: new Uint8Array(), device, at: this.world.now() }
    this.held.set(id, { row, against })
    this.answers.delete(id)
    this.events.held?.()
    return [put('held', row)]
  }
  letGoChanges(id: string): Change[] {
    if (!this.held.delete(id)) return []
    this.events.held?.()
    return [remove('held', id)]
  }
  isHeld(id: string): boolean {
    return this.held.has(id)
  }
  static isDocument(entry: EntryRow): boolean {
    return holdsDocument(entry.kind)
  }
}
const GEN = 'gen:'
const COUNTER = 'counter'
