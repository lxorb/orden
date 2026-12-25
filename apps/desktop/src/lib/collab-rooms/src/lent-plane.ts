import { type Canvas, type InkStroke, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { changeBetween } from '@orden/markdown/canvas-diff'
import type { PlaneSurface, Point } from '@orden/markdown/plane'
import { readPlane } from '@orden/rooms/plane'
import * as Y from 'yjs'
import type { Unsent } from '../../documents/src/api'
import { LentDoc, type LentTo } from './lent-doc'
import type { Clocks } from './lent-ledger'
import { PlaneBinding } from './plane-bind'

function unwrittenSince(doc: Y.Doc, clocks: Clocks): Canvas {
  const whole = new Y.Doc({ gc: false })
  Y.applyUpdate(whole, Y.encodeStateAsUpdate(doc))
  const at = Y.createSnapshot(Y.createDeleteSetFromStructStore(whole.store), new Map(clocks))
  const [was, is] = [readPlane(Y.createDocFromSnapshot(whole, at)), readPlane(doc)]
  const written = new Set(changeBetween(was, is).touched.changed)
  const same = <T extends { id: string }>(things: T[]) => things.filter(({ id }) => !written.has(id))
  return { ...was, nodes: same(was.nodes), edges: same(was.edges), ink: same(was.ink) }
}
export class LentPlane extends LentDoc {
  hand: (at: Point | null, drawing: InkStroke | null) => void = () => undefined
  private read: Canvas
  private surface: PlaneSurface | null = null
  private binding: PlaneBinding | null = null
  constructor(unsent: Unsent, to: LentTo) {
    super(to)
    if (!('read' in unsent)) this.restore(unsent)
    this.read = 'read' in unsent ? readCanvas(unsent.read) : unwrittenSince(this.doc, this.ledger.kept)
    this.follow()
  }
  override unsent(): Unsent {
    return this.joined ? super.unsent() : { read: writeCanvas(this.read) }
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
    const was = this.joined ? readPlane(this.doc) : this.read
    this.binding = new PlaneBinding(this.doc, this.surface, (at, drawing) => this.hand(at, drawing), reads ? null : was)
    this.settle()
  }
  protected shared() {
    if (this.surface) this.read = this.surface.canvas
  }
  protected startOver() {
    this.parted()
  }
}
