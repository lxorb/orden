import { isMobile, startInsets } from '../../platform/src/api'
import { chorded, type Keystroke } from './keys'

export type Device = 'phone' | 'tablet' | 'desktop'
const PHONE_SIDE = 500
const NARROW = 460
const KEYBOARD_THRESHOLD = 120
const FINGER = '(hover: none) and (pointer: coarse)'
const HANDHELD = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle|BlackBerry|Opera Mini|IEMobile|Macintosh/
export interface Machine {
  native: boolean
  handheld: boolean | null
  agent: string
  finger: boolean
}
export function deviceFor(width: number, height: number, machine: Machine): Device {
  if (!machine.native && !handheld(machine)) return 'desktop'
  return Math.min(width, height) <= PHONE_SIDE ? 'phone' : 'tablet'
}
const DESKTOP = /Windows NT|X11|CrOS/
function handheld(machine: Machine): boolean {
  if (!machine.finger || DESKTOP.test(machine.agent)) return false
  return machine.handheld === true || HANDHELD.test(machine.agent)
}
interface UserAgentData {
  mobile?: boolean
}
class Viewport {
  keyboard = $state(0)
  typing = $state(false)
  covered = $state(0)
  panned = $state(0)
  height = $state(0)
  device = $state<Device>('desktop')
  portrait = $state(false)
  narrow = $state(false)
  touch = $derived(this.device !== 'desktop')
  softKeys = $derived(this.touch && this.typing)
  drawer = $derived(this.device === 'phone' || (this.device === 'tablet' && this.portrait))
  private started = false
  private glass: MediaQueryList | null = null
  private tallest = 0
  private atWidth = 0
  private told = 0
  private room = 0
  start() {
    if (this.started || typeof window === 'undefined') return
    this.started = true
    const shape = () => this.shape()
    this.glass = window.matchMedia(FINGER)
    this.glass.addEventListener('change', shape)
    this.shape()
    window.addEventListener('resize', shape)
    window.addEventListener('orientationchange', shape)
    const seen = window.visualViewport
    if (!seen) {
      startInsets()
      return
    }
    const measure = () => this.measure(seen)
    startInsets(({ keyboard, height }) => {
      this.told = keyboard
      this.room = height
      measure()
    })
    measure()
    seen.addEventListener('resize', measure)
    seen.addEventListener('scroll', measure)
    window.addEventListener('focusin', () => this.showTyped())
  }
  private shape() {
    const width = window.innerWidth
    const height = window.innerHeight
    this.device = deviceFor(width, height, this.machine())
    this.portrait = height >= width
    this.narrow = width <= NARROW
    const root = document.documentElement
    root.dataset.device = this.device
    root.toggleAttribute('data-touch', this.touch)
    root.toggleAttribute('data-drawer', this.drawer)
    root.toggleAttribute('data-narrow', this.narrow)
  }
  private machine(): Machine {
    const said: (Navigator & { userAgentData?: UserAgentData }) | null =
      typeof navigator === 'undefined' ? null : navigator
    const hints = said?.userAgentData
    return {
      native: isMobile,
      handheld: typeof hints?.mobile === 'boolean' ? hints.mobile : null,
      agent: said?.userAgent ?? '',
      finger: this.glass?.matches ?? false,
    }
  }
  private measure(seen: VisualViewport) {
    const slid = this.touch && seen.offsetTop > 0 && Math.abs(seen.scale - 1) < 0.01
    if (slid) {
      window.scrollTo(0, 0)
      this.panned++
    }
    const layout = document.documentElement.clientHeight
    const hidden = Math.max(0, Math.round(layout - (seen.height + (slid ? 0 : seen.offsetTop))))
    const full = Math.round(seen.height) + hidden
    if (seen.width !== this.atWidth) {
      this.atWidth = seen.width
      this.tallest = 0
    }
    this.tallest = Math.max(this.tallest, full)
    const told = Math.round(this.told)
    const gone = this.room ? Math.min(told, Math.max(0, this.room - full)) : this.tallest - full
    const before = this.height
    this.keyboard = Math.max(hidden, told - gone)
    this.height = full - this.keyboard
    document.documentElement.style.setProperty('--keyboard', `${this.keyboard}px`)
    const shorter = isMobile ? gone : 0
    this.typing = Math.max(this.keyboard, shorter) > KEYBOARD_THRESHOLD
    if (slid || this.height !== before) this.showTyped()
  }
  private showTyped() {
    if (this.softKeys) requestAnimationFrame(() => showFocused(this.height - this.covered))
  }
}
export function showFocused(bottom: number) {
  const field = document.activeElement
  const scroller = field instanceof HTMLElement ? scrollerOf(field) : null
  if (field instanceof HTMLElement && scroller) showField(field, scroller, bottom)
}
export function showField(field: HTMLElement, scroller: HTMLElement, bottom: number) {
  const box = field.getBoundingClientRect()
  const seen = scroller.getBoundingClientRect()
  const room = Math.min(seen.bottom, bottom) - seen.top
  const go = field.closest('form')?.querySelector('[type=submit]')?.getBoundingClientRect().bottom ?? 0
  const low = go > box.bottom && go - box.top <= room ? go : box.bottom
  const margin = Math.min(FIELD_MARGIN, Math.max(0, (room - (low - box.top)) / 2))
  const top = seen.top + margin
  const end = seen.top + room - margin
  if (low > end) scroller.scrollTop += Math.min(low - end, box.top - top)
  else if (box.top < top) scroller.scrollTop -= top - box.top
}
export function scrollerOf(field: HTMLElement): HTMLElement | null {
  if (field.closest('.cm-editor')) return null
  for (let at = field.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) {
      return at
    }
  }
  return null
}
const FIELD_MARGIN = 24
export const viewport = new Viewport()
export function pageHeight(): string | undefined {
  return viewport.touch && viewport.height ? `${viewport.height}px` : undefined
}
let thumbCarrying = false
export function carryThumb(on: boolean): void {
  thumbCarrying = on
}
export function isThumbCarrying(): boolean {
  return thumbCarrying
}
export const enterSends = (event: Keystroke): boolean =>
  event.key === 'Enter' && !event.shiftKey && (chorded(event) || !viewport.softKeys)
