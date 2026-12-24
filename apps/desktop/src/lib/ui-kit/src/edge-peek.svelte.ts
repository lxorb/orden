import { whenQuiet } from '../../platform/src/api'

export const GRACE = 150
export const EDGE = 3
export interface Moved {
  clientX: number
  clientY: number
  buttons: number
  pointerType: string
}
export interface Room {
  may: () => boolean
  width: () => number
  top?: () => number
  over: (x: number, y: number) => boolean
  busy: () => boolean
}
export class EdgePeek {
  out = $state(false)
  private room: Room | null = null
  private readonly leaving = whenQuiet(() => this.gone(), GRACE, GRACE)
  watch(room: Room): () => void {
    this.room = room
    return () => {
      this.room = null
      this.stay()
      this.out = false
    }
  }
  moved(event: Moved) {
    const room = this.room
    if (!room) return
    const edge = event.clientX <= EDGE
    const beside = () => event.clientY >= (room.top?.() ?? 0)
    if (this.out) {
      if (room.over(event.clientX, event.clientY) || (edge && beside())) this.stay()
      else this.leave()
      return
    }
    if (edge && event.buttons === 0 && event.pointerType !== 'touch' && room.may() && beside()) this.out = true
  }
  away() {
    if (this.out) this.leave()
  }
  hide() {
    this.stay()
    this.out = false
  }
  private stay() {
    this.leaving.cancel()
  }
  private leave() {
    this.leaving()
  }
  private gone() {
    if (!this.out) return
    if (this.room?.busy()) this.leave()
    else this.out = false
  }
}
export const edgePeek = new EdgePeek()
