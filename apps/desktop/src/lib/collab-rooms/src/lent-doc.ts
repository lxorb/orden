import { take } from '@orden/rooms'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { fromBase64, toBase64 } from '../../platform/src/api'
import type { Carrying } from './carried'
import { ROOM } from './door'
import { APART, type Ledger, type LedgerEvent, next } from './lent-ledger'

export interface LentTo {
  stored: (all: boolean) => void
  again: () => void
  keeps: () => boolean
}
export abstract class LentDoc implements Carrying {
  doc = new Y.Doc()
  protected ledger: Ledger = APART
  constructor(private readonly to: LentTo) {}
  protected abstract join(reads: boolean): void
  protected abstract startOver(): void
  get joined(): boolean {
    return this.ledger.at === 'joined'
  }
  unsent(): Unsent {
    return {
      update: toBase64(Y.encodeStateAsUpdate(this.doc)),
      kept: toBase64(Y.encodeStateVector(new Map(this.ledger.kept))),
    }
  }
  pending(): boolean {
    return true
  }
  confirmedSv(): Uint8Array {
    return Y.encodeStateVector(this.doc)
  }
  met(update: Uint8Array, holds: Uint8Array, reads: boolean): Promise<'go' | 'hold'> {
    if (reads && this.joined && this.goneIn(update)) this.acked(0, holds)
    if (reads && this.to.keeps()) return Promise.resolve('hold')
    const met = next(this.ledger, { is: 'met', room: Y.decodeStateVector(holds) })
    if (this.joined && met.at === 'apart') {
      this.startOver()
      this.doc = new Y.Doc()
      this.ledger = met
      this.follow()
      this.to.again()
      return Promise.resolve('hold')
    }
    take(this.doc, update, ROOM)
    if (!this.joined) {
      this.join(reads)
      this.hears({ is: 'joined' })
    }
    this.settle()
    return Promise.resolve('go')
  }
  private goneIn(update: Uint8Array): boolean {
    const [mine, theirs] = [Y.createDeleteSetFromStructStore(this.doc.store), Y.decodeUpdate(update).ds]
    return Y.equalDeleteSets(Y.mergeDeleteSets([mine, theirs]), Y.mergeDeleteSets([theirs]))
  }
  acked(_seq: number, sv: Uint8Array) {
    this.hears({ is: 'acked', stored: Y.decodeStateVector(sv), has: Y.decodeStateVector(this.confirmedSv()) })
    this.settle()
  }
  epoch() {
    return undefined
  }
  live() {
    return undefined
  }
  settle() {
    if (this.joined) this.to.stored(!this.ledger.owed)
  }
  protected restore({ update, kept }: Extract<Unsent, { update: string }>) {
    Y.applyUpdate(this.doc, fromBase64(update))
    this.ledger = { at: 'joined', kept: Y.decodeStateVector(fromBase64(kept)), owed: true }
  }
  protected follow() {
    this.doc.on('afterTransaction', ({ origin, afterState, beforeState, deleteSet }: Y.Transaction) => {
      const has = new Map([...afterState].filter(([client, clock]) => clock > (beforeState.get(client) ?? 0)))
      if (!has.size && !deleteSet.clients.size) return
      this.hears(origin === ROOM ? { is: 'heard', has } : { is: 'typed' })
      this.settle()
    })
  }
  private hears(event: LedgerEvent) {
    this.ledger = next(this.ledger, event)
  }
}
