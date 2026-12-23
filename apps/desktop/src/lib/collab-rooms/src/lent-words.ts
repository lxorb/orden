import { lineDiff } from '@orden/markdown/line-diff'
import type { SharedDoc } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import { mergedOn, textops } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { bind } from './bind'
import { HERE } from './door'
import { LentDoc, type LentTo } from './lent-doc'
import type { Clocks } from './lent-ledger'

function wordsAt(doc: Y.Doc, clocks: Clocks): string {
  const at = Y.createSnapshot(Y.createDeleteSetFromStructStore(doc.store), new Map(clocks))
  const said = doc.getText(TEXT).toDelta(at) as { insert?: unknown }[]
  return said.map(({ insert }) => (typeof insert === 'string' ? insert : '')).join('')
}
function withShared(base: string, mine: string, theirs: string): string {
  const fresh = new Set(lineDiff(base, theirs).map(({ change, after }) => (change === 'added' ? after : undefined)))
  const shared = new Set(
    lineDiff(mine, theirs).map(({ change, before, after }) =>
      change === 'same' && after !== undefined && fresh.has(after) ? before : undefined,
    ),
  )
  return lineDiff(base, mine)
    .filter(({ change, after }) => change !== 'added' || (after !== undefined && shared.has(after)))
    .map(({ text }) => text)
    .join('\n')
}
export class LentWords extends LentDoc {
  private read = ''
  private unbind: () => void = () => undefined
  constructor(
    private readonly note: SharedDoc,
    unsent: Unsent,
    to: LentTo,
  ) {
    super(to)
    if ('read' in unsent) this.read = unsent.read
    else {
      this.restore(unsent)
      this.meet(this.doc.getText(TEXT).toJSON())
    }
    this.follow()
  }
  override unsent(): Unsent {
    return this.joined ? super.unsent() : { read: this.read }
  }
  protected join(reads: boolean) {
    this.meet(reads ? this.note.roomWords.toString() : this.read)
  }
  protected startOver(reads: boolean) {
    this.read = reads ? this.note.roomWords.toString() : wordsAt(this.doc, this.ledger.kept)
    this.unbind()
  }
  private meet(base: string) {
    const text = this.doc.getText(TEXT)
    const mine = this.note.roomWords.toString()
    const theirs = text.toJSON()
    const both = mergedOn(withShared(base, mine, theirs), mine, theirs)
    const here = fold(mine, both)
    if (here) this.note.arrived([here])
    textops(text, theirs, both, HERE, 'semantic')
    this.unbind = bind(this.note, text, () => true)
  }
}
