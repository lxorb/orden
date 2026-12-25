import { type InkStroke, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import type { PlaneSurface, Point } from '@orden/markdown/plane'
import { readPlane } from '@orden/rooms/plane'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { LentDoc, type LentTo } from './lent-doc'
import type { Clocks } from './lent-ledger'
import { PlaneBinding } from './plane-bind'

function planeAt(doc: Y.Doc, clocks: Clocks): string {
  const whole = new Y.Doc({ gc: false })
  Y.applyUpdate(whole, Y.encodeStateAsUpdate(doc))
  const at = Y.createSnapshot(Y.createDeleteSetFromStructStore(whole.store), new Map(clocks))
  return writeCanvas(readPlane(Y.createDocFromSnapshot(whole, at)))
}
export class LentPlane extends LentDoc {
  hand: (at: Point | null, drawing: InkStroke | null) => void = () => undefined
  private read = ''
  private surface: PlaneSurface | null = null
  private binding: PlaneBinding | null = null
  constructor(unsent: Unsent, to: LentTo) {
    super(to)
    if ('read' in unsent) this.read = unsent.read
    else this.restore(unsent)
    this.follow()
  }
  override unsent(): Unsent {
    return this.joined ? super.unsent() : { read: this.read }
  }
  on(surface: PlaneSurface) {
    this.surface = surface
    if (this.joined) this.join(false)
  }
  override settle() {
    if (this.binding) super.settle()
  }
  parted() {
    this.binding?.part()
    this.binding = null
    this.surface = null
  }
  protected join(reads: boolean) {
    if (!this.surface) return
    const was = this.joined ? readPlane(this.doc) : readCanvas(this.read)
    this.binding = new PlaneBinding(this.doc, this.surface, (at, drawing) => this.hand(at, drawing), reads ? null : was)
    this.settle()
  }
  protected startOver() {
    this.read = planeAt(this.doc, this.ledger.kept)
    this.parted()
  }
}
