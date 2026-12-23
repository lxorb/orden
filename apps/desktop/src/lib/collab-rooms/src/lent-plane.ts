import type { InkStroke } from '@orden/markdown/canvas'
import type { PlaneSurface, Point } from '@orden/markdown/plane'
import type { Unsent } from '../../documents/src/api'
import { LentDoc, type LentTo } from './lent-doc'
import { PlaneBinding } from './plane-bind'

export class LentPlane extends LentDoc {
  hand: (at: Point | null, drawing: InkStroke | null) => void = () => undefined
  private surface: PlaneSurface | null = null
  private binding: PlaneBinding | null = null
  constructor(unsent: Unsent | null, to: LentTo) {
    super(to)
    if (unsent && 'update' in unsent) this.restore(unsent)
    this.follow()
  }
  override unsent(): Unsent {
    return this.joined ? super.unsent() : { read: '' }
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
    this.binding = new PlaneBinding(this.doc, this.surface, (at, drawing) => this.hand(at, drawing), reads)
    this.settle()
  }
  protected startOver() {
    this.parted()
  }
}
