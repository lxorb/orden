import type { InkStroke } from '@orden/markdown/canvas'
import type { PlaneSurface, Point } from '@orden/markdown/plane'
import type { Unsent } from '../../documents/src/api'
import { LentDoc, type LentTo } from './lent-doc'
import { PlaneBinding } from './plane-bind'

export class LentPlane extends LentDoc {
  hand: (at: Point | null, drawing: InkStroke | null) => void = () => undefined
  private surface: PlaneSurface | null = null
  private binding: PlaneBinding | null = null
  constructor(
    unsent: Unsent | null,
    to: LentTo,
    private readonly holds: () => boolean = () => true,
  ) {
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
    if (this.surface) this.surface.shared = null
    this.surface = null
  }
  protected join(reads: boolean) {
    const { surface } = this
    if (!surface || !this.holds()) return
    const binding: PlaneBinding = new PlaneBinding(this.doc, surface, () => this.binding === binding && this.holds())
    this.binding = binding
    binding.together(reads)
    surface.shared = {
      push: (before, after, how) => binding.push(before, after, how),
      undo: () => binding.undo(),
      redo: () => binding.redo(),
      hand: (at, drawing) => this.hand(at, drawing),
    }
  }
  protected startOver() {
    this.parted()
  }
}
