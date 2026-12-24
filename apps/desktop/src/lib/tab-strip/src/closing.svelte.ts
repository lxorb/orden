import { near, type Rect } from './layout'

const TOUCH_HOLD = 2000
export class ClosingWidths {
  widths = $state<ReadonlyMap<string, number> | null>(null)
  private letGoOfListeners: (() => void) | null = null
  hold(widths: ReadonlyMap<string, number>, by: 'mouse' | 'touch', rect: () => Rect | null) {
    this.letGo()
    this.widths = widths
    if (by === 'touch') {
      const timer = setTimeout(() => this.letGo(), TOUCH_HOLD)
      this.letGoOfListeners = () => clearTimeout(timer)
      return
    }
    const moved = (event: PointerEvent) => {
      const box = rect()
      if (!box || !near(box, event.clientX, event.clientY)) this.letGo()
    }
    const left = () => this.letGo()
    window.addEventListener('pointermove', moved)
    document.documentElement.addEventListener('pointerleave', left)
    this.letGoOfListeners = () => {
      window.removeEventListener('pointermove', moved)
      document.documentElement.removeEventListener('pointerleave', left)
    }
  }
  letGo() {
    this.letGoOfListeners?.()
    this.letGoOfListeners = null
    this.widths = null
  }
}
