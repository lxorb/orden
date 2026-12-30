import { whenQuiet } from '../../platform/src/api'
import { GRACE } from './side-list.svelte'

export const EDGE = 3
interface Moved {
  clientX: number
  clientY: number
  buttons: number
  pointerType: string
}
export interface Room {
  may: () => boolean
  top?: () => number
  over: (x: number, y: number) => boolean
  busy: () => boolean
}
export class EdgePeek {
  out = $state(false)
  private room: Room | null = null
  private readonly leave = whenQuiet(() => this.gone(), GRACE, GRACE)
  watch(room: Room): () => void {
    this.room = room
    return () => {
      this.room = null
      this.hide()
    }
  }
  moved(event: Moved) {
    const room = this.room
    if (!room) return
    const edge = event.clientX <= EDGE
    const beside = () => event.clientY >= (room.top?.() ?? 0)
    if (this.out) {
      if (room.over(event.clientX, event.clientY) || (edge && beside())) this.leave.cancel()
      else this.leave()
    } else if (edge && event.buttons === 0 && event.pointerType !== 'touch' && room.may() && beside()) this.out = true
  }
  away() {
    if (this.out) this.leave()
  }
  hide() {
    this.leave.cancel()
    this.out = false
  }
  private gone() {
    if (this.out && this.room?.busy()) this.leave()
    else this.out = false
  }
}
