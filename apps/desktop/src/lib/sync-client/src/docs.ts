import { MINE, TEXT } from '@orden/rooms'
import { ancestorOf, sharedOf } from '@orden/sync-core'
import * as Y from 'yjs'
import { fileOf, fileOfUpdates, type Shape, turn, unixLines } from './kinds'
import { type Asked, type Conflict, type DocNumbers, type Flight, pendingBytes, pendingOf } from './records'
import type { DocRow } from './store'
import type { Kept } from './world'

export { MINE }
export const HERE = 'here'
const ROOM = 'room'
const PULLED = 'pulled'
const LOADED = 'loaded'
const MOST_CHUNKS = 32
function merged(updates: readonly Uint8Array[]): Uint8Array {
  if (updates.length === 1 && updates[0]) return updates[0]
  return Y.mergeUpdatesV2([...updates])
}
const EMPTY = Y.encodeStateAsUpdateV2(new Y.Doc())
type Gone = ReturnType<typeof Y.createDeleteSet>
const clocksOf = (update: Uint8Array) => Y.decodeStateVector(Y.encodeStateVectorFromUpdateV2(update))
function goneInBoth(mine: Gone, theirs: Gone): Gone {
  const both = Y.createDeleteSet()
  for (const [client, some] of mine.clients) {
    const shared = some.flatMap(({ clock, len }) =>
      (theirs.clients.get(client) ?? []).flatMap((other) => {
        const from = Math.max(clock, other.clock)
        const till = Math.min(clock + len, other.clock + other.len)
        return till > from ? [{ clock: from, len: till - from }] : []
      }),
    )
    if (shared.length) both.clients.set(client, shared)
  }
  return both
}
function reachesPast(update: Uint8Array, sv: Uint8Array, gone?: Uint8Array): boolean {
  const { structs, ds } = Y.decodeUpdateV2(Y.diffUpdateV2(update, sv))
  if (structs.length || !gone) return structs.length > 0
  const both = goneInBoth(ds, Y.decodeUpdateV2(gone).ds)
  return !Y.equalDeleteSets(Y.mergeDeleteSets([both]), Y.mergeDeleteSets([ds]))
}
export class Doc {
  unsaved: Uint8Array[] = []
  private roomed: Uint8Array[] = []
  live: Y.Doc | null = null
  replaced: ((doc: Y.Doc) => void) | null = null
  touched: (() => void) | null = null
  private constructor(
    readonly id: string,
    readonly shape: Shape,
    public epoch: number,
    public client: number,
    public confirmed: Uint8Array,
    public pending: Uint8Array[],
    public pendingAt: number,
    public seq: number,
    public pulled: number,
    public flight: Flight | null,
    private behind: boolean,
    private root: string | null,
    private readonly now: () => number,
    private readonly changed: (doc: Doc) => void,
  ) {}
  static fresh(
    id: string,
    shape: Shape,
    epoch: number,
    client: number,
    now: () => number,
    changed: (doc: Doc) => void,
    confirmed: Uint8Array = EMPTY,
    seq = 0,
  ): Doc {
    return new Doc(id, shape, epoch, client, confirmed, [], 0, seq, 0, null, true, null, now, changed)
  }
  static fromRow(row: DocRow, numbers: DocNumbers, shape: Shape, now: () => number, changed: (doc: Doc) => void): Doc {
    return new Doc(
      row.id,
      shape,
      row.epoch,
      row.client_id,
      row.confirmed,
      pendingOf(row.pending),
      row.pending_at ?? 0,
      numbers.seq,
      numbers.pulled,
      numbers.flight,
      numbers.behind === true,
      numbers.root ?? null,
      now,
      changed,
    )
  }
  row(): DocRow {
    this.foldRoomed()
    return {
      id: this.id,
      epoch: this.epoch,
      client_id: this.client,
      confirmed: this.confirmed,
      confirmed_sv: Y.encodeStateVectorFromUpdateV2(this.confirmed),
      pending: pendingBytes([...this.pending, ...this.unsaved]),
      pending_at: this.hasPending ? this.pendingAt : null,
    }
  }
  numbers(): DocNumbers {
    return {
      seq: this.seq,
      pulled: this.pulled,
      pending: this.hasPending,
      flight: this.flight,
      ...(this.behind ? { behind: true } : {}),
      ...(this.root === null ? {} : { root: this.root }),
    }
  }
  get hasPending(): boolean {
    return this.pending.length > 0 || this.unsaved.length > 0
  }
  open(): Y.Doc {
    if (this.live) return this.live
    const doc = new Y.Doc()
    Y.applyUpdateV2(doc, this.confirmedNow(), LOADED)
    for (const update of this.pending) Y.applyUpdateV2(doc, update, LOADED)
    for (const update of this.unsaved) Y.applyUpdateV2(doc, update, LOADED)
    doc.clientID = this.client
    doc.on('updateV2', (update: Uint8Array, origin: unknown) => this.heard(update, origin))
    this.live = doc
    return doc
  }
  private heard(update: Uint8Array, origin: unknown) {
    if (origin !== LOADED) this.behind = true
    if (origin === HERE || origin === MINE) {
      this.unsaved.push(update)
      this.pendingAt = Math.max(this.pendingAt, this.now())
      this.touched?.()
    } else if (origin === ROOM) {
      this.roomed.push(update)
      this.changed(this)
    }
  }
  close() {
    this.live?.destroy()
    this.live = null
  }
  text(): string {
    if (this.live) return fileOf(this.shape, this.live)
    return fileOfUpdates(this.shape, this.confirmedNow(), ...this.pending, ...this.unsaved)
  }
  confirmedText(): string {
    return fileOfUpdates(this.shape, this.confirmedNow())
  }
  baseAgainst(remote: string, account = this.confirmedText()): string {
    return this.root === null ? account : ancestorOf(this.root, account, this.text(), remote)
  }
  sharedWith(update: Uint8Array): string {
    const remote = fileOfUpdates(this.shape, this.confirmedNow(), update)
    if (!this.hasPending) return this.baseAgainst(remote)
    const theirs = clocksOf(merged([this.confirmedNow(), update]))
    const gone = [Y.decodeUpdateV2(this.confirmed).ds]
    for (const chunk of [...this.pending, ...this.unsaved]) {
      const { structs, ds } = Y.decodeUpdateV2(chunk)
      const heard = !structs.length || structs.some(({ id }) => id.clock < (theirs.get(id.client) ?? 0))
      if (heard) gone.push(goneInBoth(ds, Y.decodeUpdateV2(update).ds))
    }
    const mine = this.whole()
    const clocks = [...clocksOf(mine)].map(
      ([client, clock]) => [client, Math.min(clock, theirs.get(client) ?? 0)] as const,
    )
    const doc = new Y.Doc({ gc: false })
    Y.applyUpdateV2(doc, mine)
    const [had, both] = [gone.slice(0, 1), gone].map((sets) =>
      Y.createSnapshot(Y.mergeDeleteSets(sets), new Map(clocks)),
    )
    if (this.shape !== 'words') return this.baseAgainst(remote, fileOf(this.shape, Y.createDocFromSnapshot(doc, both)))
    const pieces = doc.getText(TEXT).toDelta(both, had) as { insert: string; attributes?: object }[]
    const shared = sharedOf(
      pieces.map(({ insert, attributes }) => ({ text: insert, gone: attributes !== undefined })),
      this.text(),
      remote,
    )
    return this.baseAgainst(remote, shared)
  }
  joined(base: string) {
    if (this.shape !== 'words') return
    const account = this.confirmedText()
    const root = ancestorOf(base, account, this.text())
    this.root = root === account ? null : root
    this.changed(this)
  }
  confirmedSv(): Uint8Array {
    return Y.encodeStateVectorFromUpdateV2(this.confirmedNow())
  }
  asked(against: Conflict): Asked {
    if (against.t !== 'moved') return { whole: this.text(), mine: against.local, theirs: this.text() }
    return {
      whole: fileOfUpdates(this.shape, this.whole(), against.update),
      mine: this.text(),
      theirs: fileOfUpdates(this.shape, this.confirmedNow(), against.update),
    }
  }
  whole(): Uint8Array {
    return merged([this.confirmedNow(), ...this.pending, ...this.unsaved])
  }
  private confirmedNow(): Uint8Array {
    this.foldRoomed()
    return this.confirmed
  }
  private foldRoomed() {
    if (!this.roomed.length) return
    this.confirmed = merged([this.confirmed, ...this.roomed])
    this.roomed = []
  }
  flush(): boolean {
    if (!this.unsaved.length) return false
    this.pending.push(merged(this.unsaved))
    this.unsaved = []
    this.changed(this)
    const carried = this.flight?.count ?? 0
    if (this.pending.length > MOST_CHUNKS) {
      this.pending = [...this.pending.slice(0, carried), merged(this.pending.slice(carried))]
    }
    return true
  }
  outgoing(newId: () => string): { push: string; update: Uint8Array } | null {
    if (!this.flight) {
      if (!this.pending.length) return null
      this.flight = { push: newId(), count: this.pending.length }
      this.changed(this)
    }
    return { push: this.flight.push, update: merged(this.pending.slice(0, this.flight.count)) }
  }
  confirmFlight(seq: number) {
    this.landed(this.flight?.count ?? 0)
    this.seq = seq
    this.changed(this)
  }
  private landed(count: number) {
    this.confirmed = merged([this.confirmedNow(), ...this.pending.slice(0, count)])
    this.pending = this.pending.slice(count)
    this.flight = null
    if (!this.hasPending) this.root = null
  }
  land() {
    if (!this.flight) return
    this.flight = null
    this.changed(this)
  }
  acked(seq: number, sv: Uint8Array, gone?: Uint8Array) {
    let covered = 0
    while (covered < this.pending.length) {
      const chunk = this.pending[covered]
      if (!chunk || reachesPast(chunk, sv, gone)) break
      covered += 1
    }
    if (this.flight && covered < this.flight.count) covered = 0
    if (covered) this.landed(covered)
    this.seq = Math.max(this.seq, seq)
    this.changed(this)
  }
  took(update: Uint8Array, seq: number) {
    this.confirmed = merged([this.confirmedNow(), update])
    this.seq = seq
    this.behind = true
    this.changed(this)
    if (this.live) Y.applyUpdateV2(this.live, update, PULLED)
  }
  filed(words: string) {
    const behind = unixLines(this.text()) !== words
    if (behind === this.behind) return
    this.behind = behind
    this.changed(this)
  }
  pulledTo(docSeq: number) {
    this.pulled = docSeq
    this.changed(this)
  }
  write(change: (doc: Y.Doc) => void) {
    const doc = this.open()
    change(doc)
  }
  becomes(from: string, to: string) {
    this.write((live) => turn(this.shape, live, from, to, MINE))
    this.flush()
  }
  restart(confirmed: Uint8Array, seq: number, epoch: number, client: number) {
    this.roomed = []
    this.confirmed = confirmed
    this.pending = []
    this.unsaved = []
    this.root = null
    this.flight = null
    this.seq = seq
    this.epoch = epoch
    this.client = client
    this.behind = true
    this.changed(this)
    if (!this.live) return
    this.live.destroy()
    this.live = null
    const fresh = this.open()
    this.replaced?.(fresh)
  }
  letPendingGo(client: number, kept: Kept | null): boolean {
    const mine = this.text()
    if (mine !== this.confirmedText() && mine !== kept?.text) return false
    this.restart(this.confirmedNow(), this.seq, this.epoch, client)
    return true
  }
  rotate(client: number) {
    this.client = client
    if (this.live) this.live.clientID = client
    this.changed(this)
  }
}
