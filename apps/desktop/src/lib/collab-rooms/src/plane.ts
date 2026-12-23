import { type Canvas, type InkStroke, writeCanvas } from '@orden/markdown/canvas'
import { type PlaneSurface, type Point, type Pushed, type SharedPlane } from '@orden/markdown/plane'
import { readPlane } from '@orden/rooms/plane'
import { Hands } from './hands'
import { type Entering, JoinedRoom } from './joined'
import { PlaneBinding } from './plane-bind'

export interface Drawing extends Entering {
  surface: PlaneSurface
  holds: () => boolean
}
export class PlaneRoom extends JoinedRoom implements SharedPlane {
  private readonly binding: PlaneBinding
  private readonly hands = new Hands(this.door.awareness, this.door.doc, this.cursor, this.theirs)
  constructor(private readonly joining: Drawing) {
    super(joining)
    this.binding = new PlaneBinding(this.door.doc, joining.surface, () => this.holds())
  }
  get settled(): boolean {
    return this.door.caughtUp
  }
  get words(): string {
    return writeCanvas(readPlane(this.door.doc))
  }
  push(before: Canvas, after: Canvas, how?: Pushed) {
    this.binding.push(before, after, how)
  }
  undo(): boolean {
    return this.binding.undo()
  }
  redo(): boolean {
    return this.binding.redo()
  }
  hand(at: Point | null, drawing: InkStroke | null) {
    this.hands.moved(at, drawing)
  }
  leave() {
    this.left = true
    this.joining.surface.shared = null
    this.joining.surface.handsAre([])
    this.binding.part()
    this.door.leave()
    this.joining.onPeers(0)
  }
  protected together() {
    if (!this.holds()) return
    this.binding.together()
    this.joining.surface.shared = this
  }
  protected showPresent() {
    const { present, hands, seen } = this.hands.seen(this.scheme)
    this.joining.surface.handsAre(hands)
    this.joining.onPeers(present, seen)
  }
}
