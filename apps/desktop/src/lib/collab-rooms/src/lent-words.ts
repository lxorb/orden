import type { SharedDoc } from '@orden/editor'
import { lineDiff } from '@orden/markdown/line-diff'
import { TEXT } from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import { mergedOn, textops } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { fromBase64, toBase64 } from '../../platform/src/api'
import { bind } from './bind'
import type { Carrying } from './carried'
import { HERE, ROOM } from './door'
import { APART, type Clocks, type LedgerEvent, next, settled } from './lent-ledger'

export interface LentTo {
  landed: () => void
  again: () => void
}
function wordsAt(doc: Y.Doc, clocks: Clocks): string {
  const at = Y.createSnapshot(Y.createDeleteSetFromStructStore(doc.store), new Map(clocks))
  const said = doc.getText(TEXT).toDelta(at) as { insert?: unknown }[]
  return said.map(({ insert }) => (typeof insert === 'string' ? insert : '')).join('')
}
function added(base: string, words: string): Map<number, string[]> {
  const at = new Map<number, string[]>()
  let line = 0
  for (const { change, text } of lineDiff(base, words)) {
    if (change !== 'added') line++
    else
      at.set(line, at.get(line) ?? [])
        .get(line)
        ?.push(text)
  }
  return at
}
function withShared(base: string, mine: string, theirs: string): string {
  const [here, there] = [added(base, mine), added(base, theirs)]
  const shared = (line: number) =>
    lineDiff(here.get(line)?.join('\n') ?? '', there.get(line)?.join('\n') ?? '')
      .filter(({ change }) => change === 'same')
      .map(({ text }) => text)
  const lines = base ? base.split('\n') : []
  return [...lines.flatMap((line, at) => [...shared(at), line]), ...shared(lines.length)].join('\n')
}
export class LentWords implements Carrying {
  doc = new Y.Doc()
  private ledger = APART
  private read = ''
  private unbind: () => void = () => undefined
  constructor(
    private readonly note: SharedDoc,
    unsent: Unsent,
    private readonly to: LentTo,
  ) {
    if ('read' in unsent) this.read = unsent.read
    else {
      Y.applyUpdate(this.doc, fromBase64(unsent.update))
      this.ledger = { at: 'joined', kept: Y.decodeStateVector(fromBase64(unsent.kept)), owed: true }
      this.join(this.words)
    }
    this.follow()
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
  get joined(): boolean {
    return this.ledger.at === 'joined'
  }
  unsent(): Unsent {
    if (!this.joined) return { read: this.read }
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
    const mine = this.note.roomWords.toString()
    const met = next(this.ledger, { is: 'met', room: Y.decodeStateVector(holds), reads })
    if (this.joined && met.at === 'apart') {
      this.read = reads ? mine : wordsAt(this.doc, this.ledger.kept)
      this.unbind()
      this.doc = new Y.Doc()
      this.ledger = met
      this.follow()
      queueMicrotask(this.to.again)
      return Promise.resolve('hold')
    }
    Y.applyUpdate(this.doc, update, ROOM)
    if (!this.joined) {
      this.join(reads ? mine : this.read)
      this.hears({ is: 'joined' })
    }
    this.tells()
    return Promise.resolve('go')
  }
  acked(_seq: number, sv: Uint8Array) {
    this.hears({ is: 'acked', stored: Y.decodeStateVector(sv), has: Y.decodeStateVector(this.confirmedSv()) })
    this.tells()
  }
  epoch() {
    return undefined
  }
  live() {
    return undefined
  }
  private hears(event: LedgerEvent) {
    this.ledger = next(this.ledger, event)
  }
  private tells() {
    if (settled(this.ledger)) this.to.landed()
  }
  private follow() {
    this.doc.on('afterTransaction', ({ origin, afterState, beforeState, deleteSet }: Y.Transaction) => {
      const has = new Map([...afterState].filter(([client, clock]) => clock > (beforeState.get(client) ?? 0)))
      if (!has.size && !deleteSet.clients.size) return
      this.hears(origin === ROOM ? { is: 'heard', has } : { is: 'typed' })
      this.tells()
    })
  }
  private join(base: string) {
    const text = this.doc.getText(TEXT)
    const mine = this.note.roomWords.toString()
    const theirs = this.words
    const both = mergedOn(withShared(base, mine, theirs), mine, theirs)
    const here = fold(mine, both)
    if (here) this.note.arrived([here])
    textops(text, theirs, both, HERE, 'semantic')
    this.unbind = bind(this.note, text, () => true)
  }
}
