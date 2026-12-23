import type { SharedDoc } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import { mergedOn } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { fromBase64, toBase64 } from '../../platform/src/api'
import { bind, replace } from './bind'
import type { Carrying } from './carried'
import { HERE, ROOM } from './door'

export interface LentTo {
  landed: () => void
  again: () => void
}
type Clocks = Map<number, number>
const covers = (has: Clocks, wants: Clocks) => [...wants].every(([client, clock]) => (has.get(client) ?? 0) >= clock)
function wordsAt(doc: Y.Doc, clocks: Clocks): string {
  const at = Y.createSnapshot(Y.createDeleteSetFromStructStore(doc.store), clocks)
  const said = doc.getText(TEXT).toDelta(at) as { insert?: unknown }[]
  return said.map(({ insert }) => (typeof insert === 'string' ? insert : '')).join('')
}
export class LentWords implements Carrying {
  doc = new Y.Doc()
  private kept: Clocks = new Map()
  private owed = false
  private read: string | null = null
  private unbind: () => void = () => undefined
  constructor(
    private readonly note: SharedDoc,
    unsent: Unsent,
    private readonly to: LentTo,
  ) {
    if ('read' in unsent) {
      this.startOn(unsent.read)
      return
    }
    this.follow()
    Y.applyUpdate(this.doc, fromBase64(unsent.update), ROOM)
    this.kept = Y.decodeStateVector(fromBase64(unsent.kept))
    this.owed = true
    this.join(this.words)
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
  get joined(): boolean {
    return this.read === null
  }
  unsent(): Unsent {
    if (this.read !== null) return { read: this.read }
    return {
      update: toBase64(Y.encodeStateAsUpdate(this.doc)),
      kept: toBase64(Y.encodeStateVector(this.kept)),
    }
  }
  pending(): boolean {
    return true
  }
  confirmedSv(): Uint8Array {
    return Y.encodeStateVector(this.doc)
  }
  met(update: Uint8Array, holds: Uint8Array, reads: boolean): Promise<'go' | 'hold'> {
    const mine = this.note.roomWords.toString()
    const anew = !covers(Y.decodeStateVector(holds), this.kept)
    if (this.joined && (anew || (reads && this.owed))) {
      this.startOn(reads ? mine : wordsAt(this.doc, this.kept))
      queueMicrotask(this.to.again)
      return Promise.resolve('hold')
    }
    Y.applyUpdate(this.doc, update, ROOM)
    if (this.read !== null) this.join(reads ? mine : this.read)
    return Promise.resolve('go')
  }
  acked(_seq: number, sv: Uint8Array) {
    for (const [client, clock] of Y.decodeStateVector(sv)) this.keep(client, clock)
    if (!this.joined || !covers(this.kept, Y.decodeStateVector(this.confirmedSv()))) return
    this.owed = false
    this.to.landed()
  }
  epoch() {
    return undefined
  }
  live() {
    return undefined
  }
  private keep(client: number, clock: number) {
    this.kept.set(client, Math.max(clock, this.kept.get(client) ?? 0))
  }
  private startOn(read: string) {
    this.unbind()
    this.doc = new Y.Doc()
    this.kept = new Map()
    this.owed = false
    this.read = read
    this.follow()
  }
  private follow() {
    this.doc.on('afterTransaction', ({ origin, beforeState, afterState }: Y.Transaction) => {
      if (origin !== ROOM) {
        this.owed = true
        return
      }
      for (const [client, clock] of afterState) if (clock > (beforeState.get(client) ?? 0)) this.keep(client, clock)
      if (this.joined && !this.owed) this.to.landed()
    })
  }
  private join(base: string) {
    const mine = this.note.roomWords.toString()
    const theirs = this.words
    const both = mergedOn(base, mine, theirs)
    const here = fold(mine, both)
    const there = fold(theirs, both)
    this.read = null
    if (here) this.note.arrived([here])
    if (there) this.doc.transact(() => replace(this.doc.getText(TEXT), there), HERE)
    this.unbind = bind(this.note, this.doc.getText(TEXT), () => true)
    if (!this.owed) this.to.landed()
  }
}
