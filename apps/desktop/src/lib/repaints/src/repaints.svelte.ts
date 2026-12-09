import { log } from '../../platform/src/api'

const TOGETHER = 100
class Repaints {
  #now = $state(0)
  #sentinel: HTMLCanvasElement | null = null
  #due = false
  get now(): number {
    return this.#now
  }
  watch() {
    if (this.#sentinel) return
    this.#sentinel = document.createElement('canvas')
    this.#sentinel.width = 1
    this.#sentinel.height = 1
    this.#mark()
    this.#sentinel.addEventListener('contextrestored', this.#restored)
    document.addEventListener('contextrestored', this.#restored, true)
  }
  #mark() {
    this.#sentinel?.getContext('2d')?.fillRect(0, 0, 1, 1)
  }
  #restored = () => {
    if (this.#due) return
    this.#due = true
    setTimeout(() => {
      this.#due = false
      this.#mark()
      this.#now++
      log('warn', 'gpu: lost and back, the canvases are drawn again')
    }, TOGETHER)
  }
}
export const repaints = new Repaints()
