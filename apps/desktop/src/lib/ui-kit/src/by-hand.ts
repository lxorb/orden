import { whenQuiet } from '../../platform/src/api'
import { each, hear, together } from './hear'

const RESTS = 900
interface Hand {
  acts: () => void
  stop: () => void
}
export function byHand(on: HTMLElement, told: (acting: boolean) => void): Hand {
  const rests = whenQuiet(() => told(false), RESTS)
  const acts = () => {
    told(true)
    rests()
  }
  const drags = (event: PointerEvent) => {
    if (event.buttons) acts()
  }
  return {
    acts,
    stop: together(
      () => rests.cancel(),
      hear(
        on,
        { ...each(['wheel', 'touchmove', 'keydown', 'pointerdown', 'dragover'], acts), pointermove: drags },
        { capture: true, passive: true },
      ),
    ),
  }
}
