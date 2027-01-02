import { ctrlWheelZoom, isPinch, pinching, wheelPixels, wheelZoom } from './camera'
import { freeScroll } from './free-scroll'
import { wheelEase } from './motion'

const QUIET = 120
type Wheeled = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'timeStamp'>
type Does = { does: 'zoom'; by: number; ease: number } | { does: 'pan'; x: number; y: number; misread: boolean }
let keyed = false
function keys(event: Event): void {
  keyed = event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey)
}
export class WheelGesture {
  private zooms = false
  private pinch = false
  private last = -Infinity
  private touch = 0
  notched = false
  constructor(
    private readonly scrolls: 'zoom' | 'pan' | 'engine',
    private readonly free = freeScroll,
  ) {}
  take(event: Wheeled, key = false): Does | null {
    const held = event.ctrlKey || event.metaKey
    const pinch = held && !key && isPinch(event)
    const reads = !held && this.scrolls === 'pan'
    this.notched = reads && this.free.notched(event)
    const misread = reads && this.free.flipped
    const starts = this.touch !== this.free.touches || event.timeStamp - this.last > QUIET
    if (starts || misread || pinch !== this.pinch) this.zooms = held || this.notched || this.scrolls === 'zoom'
    this.pinch = pinch
    this.last = event.timeStamp
    this.touch = this.free.touches
    if (this.zooms) {
      const by = held ? ctrlWheelZoom(event) : wheelZoom(wheelPixels(event).y)
      return { does: 'zoom', by, ease: wheelEase(event) }
    }
    return this.scrolls === 'pan' ? { does: 'pan', ...this.free.wheel(event), misread } : null
  }
}
interface CameraWheel {
  scrolls: 'zoom' | 'engine' | ((dx: number, dy: number) => void)
  zoom: (at: WheelEvent, by: number, ease: number) => void
  takes?: (event: WheelEvent) => boolean
  back?: () => () => void
}
export function cameraWheel(element: HTMLElement | Window, { scrolls, zoom, takes, back }: CameraWheel): () => void {
  const pan = typeof scrolls === 'function' ? scrolls : null
  const gesture = new WheelGesture(typeof scrolls === 'function' ? 'pan' : scrolls)
  let goBack: (() => void) | undefined
  const wheeled = (one: Event) => {
    const event = one as WheelEvent
    if (event.defaultPrevented || takes?.(event) === false) return
    const held = event.ctrlKey || event.metaKey
    const done = gesture.take(event, keyed)
    if (done || held) event.preventDefault()
    if (gesture.notched) goBack ??= back?.()
    if (done?.does === 'pan') {
      if (done.misread) goBack?.()
      pan?.(-done.x, -done.y)
    } else if (done && !(held && pinching())) zoom(event, done.by, done.ease)
    if (!gesture.notched) goBack = undefined
  }
  for (const kind of ['keydown', 'keyup', 'blur']) window.addEventListener(kind, keys, kind !== 'blur')
  element.addEventListener('wheel', wheeled, { passive: false })
  return () => element.removeEventListener('wheel', wheeled)
}
