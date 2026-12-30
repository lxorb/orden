import { readCanvas } from '@orden/markdown/canvas'
import { MINE } from '@orden/rooms'
import { knowsLook, putLook } from '@orden/rooms/plane'
import { ancestorOf, rowsOnce } from '@orden/sync-core'
import * as Y from 'yjs'
import { fileOf, fileOfUpdates, Said, type Shape, turn, unixLines } from './kinds'
import { type Asked, type Conflict, type DocNumbers, type Flight, pendingBytes, pendingOf } from './records'
import type { DocRow } from './store'
import type { Kept } from './world'

export { MINE }
export const HERE = 'here'
const ROOM = 'room'
const PULLED = 'pulled'
const LOADED = 'loaded'
const MOST_CHUNKS = 1000
function merged(updates: readonly Uint8Array[]): Uint8Array {
  if (updates.length === 1 && updates[0]) return updates[0]
  return Y.mergeUpdatesV2([...updates])
}
type Gone = ReturnType<typeof Y.mergeDeleteSets>
const goneIn = (update: Uint8Array): Gone => Y.mergeDeleteSets([Y.decodeUpdateV2(update).ds])
function adds(update: Uint8Array, sv: Uint8Array, gone?: Gone): boolean {
  const { structs, ds } = Y.decodeUpdateV2(Y.diffUpdateV2(update, sv))
  if (structs.length || !gone || !ds.clients.size) return structs.length > 0
  return !Y.equalDeleteSets(Y.mergeDeleteSets([ds, gone]), gone)
}
const holds = (mine: Uint8Array, update: Uint8Array): boolean =>
  !adds(update, Y.encodeStateVectorFromUpdateV2(mine), goneIn(mine))
export const holdsAll = ({ confirmed, pending }: DocRow, update: Uint8Array): boolean =>
  holds(merged([confirmed, ...pendingOf(pending)]), update)
const EMPTY = Y.encodeStateAsUpdateV2(new Y.Doc())
export class Doc {
  unsaved: Uint8Array[] = []
  private inRoom = false
  private roomed: Uint8Array[] = []
  live: Y.Doc | null = null
  private liveSays: Said | null = null
  replaced: ((doc: Y.Doc) => void) | null = null
  touched: (() => void) | null = null
  private unshown: boolean | string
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
    private unsent: boolean,
    private behind: boolean,
    private root: string | null,
    private readonly now: () => number,
    private readonly changed: (doc: Doc) => void,
    typed: boolean,
  ) {
    this.unshown = behind && !typed
  }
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
    return new Doc(id, shape, epoch, client, confirmed, [], 0, seq, 0, null, false, true, null, now, changed, true)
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
      numbers.unsent === true,
      numbers.behind === true,
      numbers.root ?? null,
      now,
      changed,
      numbers.typed === true,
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
      ...(this.unsent ? { unsent: true } : {}),
      ...(this.behind ? { behind: true } : {}),
      ...(this.behind && !this.unshown ? { typed: true } : {}),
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
    for (const at of ['beforeTransaction', 'beforeObserverCalls'] as const) doc.on(at, () => (this.liveSays = null))
    doc.on('updateV2', (update: Uint8Array, origin: unknown) => this.heard(update, origin))
    this.live = doc
    return doc
  }
  private heard(update: Uint8Array, origin: unknown) {
    if (origin === LOADED) return
    this.behind = true
    if (origin === HERE || origin === MINE) {
      this.unsaved.push(update)
      this.pendingAt = Math.max(this.pendingAt, this.now())
      this.touched?.()
      return
    }
    this.unshown = true
    if (origin !== ROOM) return
    this.roomed.push(update)
    this.changed(this)
  }
  close() {
    this.live?.destroy()
    this.live = null
    this.liveSays = null
  }
  says(): Said {
    if (this.live) return (this.liveSays ??= new Said(fileOf(this.shape, this.live)))
    return new Said(fileOfUpdates(this.shape, this.confirmedNow(), ...this.pending, ...this.unsaved))
  }
  text(): string {
    return this.says().text
  }
  confirmedText(): string {
    return fileOfUpdates(this.shape, this.confirmedNow())
  }
  baseAgainst(remote: string, account = this.confirmedText()): string {
    return this.root === null ? account : ancestorOf(this.root, account, this.text(), remote)
  }
  sharedWith(update: Uint8Array): string {
    const theirs = merged([this.confirmedNow(), update])
    const both = this.pending.slice(0, this.covered(Y.encodeStateVectorFromUpdateV2(theirs), theirs))
    return this.baseAgainst(fileOfUpdates(this.shape, theirs), fileOfUpdates(this.shape, this.confirmed, ...both))
  }
  private covered(sv: Uint8Array, gone?: Uint8Array): number {
    const theirs = gone && goneIn(gone)
    const past = this.pending.findIndex((chunk) => adds(chunk, sv, theirs))
    return past < 0 ? this.pending.length : past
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
  takesBoth(against: Conflict) {
    const { whole, mine, theirs } = this.asked(against)
    if (against.t === 'moved') this.took(against.update, against.seq)
    this.becomes(whole, rowsOnce(theirs, mine))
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
    if (this.inRoom) this.pending.push(...this.unsaved)
    else this.pending.push(merged([...(this.unsent ? this.pending.splice(-1) : []), ...this.unsaved]))
    this.unsent = !this.inRoom
    this.unsaved = []
    const flying = this.flight?.count ?? 0
    const old = this.pending.slice(flying, -MOST_CHUNKS)
    if (old.length > 1) this.pending.splice(flying, old.length, merged(old))
    this.changed(this)
    return true
  }
  sendsEach(on: boolean) {
    this.flush()
    this.inRoom = on
    if (!on || !this.unsent) return
    this.unsent = false
    this.changed(this)
  }
  outgoing(newId: () => string): { push: string; update: Uint8Array } | null {
    if (!this.flight) {
      if (!this.pending.length) return null
      this.flight = { push: newId(), count: this.pending.length }
      this.unsent = false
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
    const covered = this.covered(sv, gone)
    if (covered && covered >= (this.flight?.count ?? 0)) this.landed(covered)
    this.seq = Math.max(this.seq, seq)
    this.changed(this)
  }
  took(update: Uint8Array, seq: number) {
    if (!this.live && !holds(this.whole(), update)) this.unshown = true
    this.confirmed = merged([this.confirmedNow(), update])
    this.seq = seq
    this.behind = true
    if (this.live) Y.applyUpdateV2(this.live, update, PULLED)
    this.changed(this)
  }
  get savedUnread(): boolean {
    return typeof this.unshown === 'string'
  }
  saving(words: string) {
    if (this.unshown && unixLines(this.text()) === words) this.unshown = words
  }
  filed(words: string) {
    const behind = unixLines(this.text()) !== words
    const unshown = behind && this.unshown !== words && this.unshown
    if (behind === this.behind && unshown === this.unshown) return
    this.behind = behind
    this.unshown = unshown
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
  learns(file: string): boolean {
    if (this.shape !== 'plane' || knowsLook(this.open())) return false
    this.write((live) => {
      live.transact(() => putLook(live, readCanvas(file)), MINE)
    })
    return this.flush()
  }
  becomes(from: string, to: string | Said) {
    this.write((live) => turn(this.shape, live, from, to, MINE, () => this.says()))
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
    this.unshown = true
    this.changed(this)
    if (!this.live) return
    this.close()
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
