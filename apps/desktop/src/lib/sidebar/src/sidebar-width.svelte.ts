import type { PanelSide } from '../../session/src/api'
import { forget, isNumber, keepJson, stored } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

const STORAGE_KEY = 'orden:sidebar-width'
const NARROWEST = 180
const NOTE_FLOOR = 320
const USUAL = 252
const docked = $state<Record<PanelSide, number>>({ left: 0, right: 0 })
function keyFor(side: PanelSide, base: string): string {
  return side === 'right' && base === STORAGE_KEY ? `${STORAGE_KEY}-right` : base
}
function saved(side: PanelSide, base: string): number | null {
  const width = stored(keyFor(side, base))
  return isNumber(width) && Number.isFinite(width) && width >= NARROWEST ? width : null
}
function write(side: PanelSide, base: string, width: number | null) {
  if (width === null) forget(keyFor(side, base))
  else keepJson(keyFor(side, base), width)
}
const STEP = 16
function spare(panel: HTMLElement): number {
  const room =
    panel.parentElement?.querySelector(':scope > [data-room]') ?? panel.ownerDocument.querySelector('[data-panes]')
  const width = room?.getBoundingClientRect().width ?? 0
  return Math.max(0, width - NOTE_FLOOR)
}
const SETTLES = 1000
const sliding: Record<PanelSide, boolean> = { left: false, right: false }
let loose: ReturnType<typeof setTimeout> | undefined
interface Steady {
  steady: number | null
}
function room(): { wide: number; style: CSSStyleDeclaration } | null {
  const box = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-panes]')
  if (!box) return null
  const style = getComputedStyle(box)
  return { wide: box.clientWidth - padOf(style, 'left') - padOf(style, 'right'), style }
}
function padOf(style: CSSStyleDeclaration, side: PanelSide): number {
  return parseFloat(side === 'left' ? style.paddingLeft : style.paddingRight) || 0
}
function keep(panes: Steady, wide: number) {
  panes.steady = Math.max(panes.steady ?? 0, Math.ceil(wide))
}
export function holdPanes(panes: Steady, side: PanelSide, column: HTMLElement | undefined, shutting: boolean) {
  const now = room()
  if (!now || !column) return
  sliding[side] = true
  keep(panes, now.wide + (shutting ? column.getBoundingClientRect().width + padOf(now.style, side) : 0))
  clearTimeout(loose)
  loose = setTimeout(() => {
    sliding.left = sliding.right = false
    panes.steady = null
  }, SETTLES)
}
export function letPanes(panes: Steady, side: PanelSide) {
  if (!sliding[side]) return
  sliding[side] = false
  if (sliding.left || sliding.right) return
  clearTimeout(loose)
  panes.steady = null
}
export class SidebarWidth {
  readonly narrowest = NARROWEST
  widest = $state(Math.max(NARROWEST, (typeof window === 'undefined' ? 0 : window.innerWidth) - NOTE_FLOOR))
  pixels = $state<number | null>(null)
  constructor(
    private readonly which: () => PanelSide = () => 'left',
    private readonly key = STORAGE_KEY,
  ) {
    this.pixels = saved(which(), key)
  }
  private get side(): PanelSide {
    return this.which()
  }
  private get towards(): number {
    return this.side === 'right' ? -1 : 1
  }
  get share(): number {
    const mine = docked[this.side]
    const total = docked.left + docked.right
    return mine > 0 && total > 0 ? mine / total : 1
  }
  dock(on: boolean): () => void {
    const side = this.side
    docked[side] = on ? (this.pixels ?? USUAL) : 0
    return () => {
      docked[side] = 0
    }
  }
  private measure(panel: HTMLElement | undefined): number {
    if (panel) this.widest = Math.max(NARROWEST, Math.round(panel.getBoundingClientRect().width + spare(panel)))
    return this.widest
  }
  private clamped(width: number): number {
    return Math.round(Math.min(this.widest, Math.max(NARROWEST, width)))
  }
  dragging = $state(false)
  private ending: (() => void) | null = null
  reset() {
    this.pixels = null
    write(this.side, this.key, null)
  }
  step(key: string, panel: HTMLElement | undefined): boolean {
    const from = this.pixels ?? panel?.getBoundingClientRect().width ?? NARROWEST
    const widest = this.measure(panel)
    const put = (width: number) => {
      this.pixels = this.clamped(width)
      write(this.side, this.key, this.pixels)
      return true
    }
    switch (key) {
      case 'ArrowLeft':
        return put(from - STEP * this.towards)
      case 'ArrowRight':
        return put(from + STEP * this.towards)
      case 'Home':
        return put(NARROWEST)
      case 'End':
        return put(widest)
      case 'Enter':
      case ' ':
        this.reset()
        return true
      default:
        return false
    }
  }
  release() {
    this.ending?.()
  }
  start(event: PointerEvent, panel: HTMLElement | undefined) {
    if (viewport.touch || event.button !== 0 || !panel) return
    const handle = event.currentTarget
    if (!(handle instanceof HTMLElement)) return
    const startX = event.clientX
    const from = panel.getBoundingClientRect().width
    this.measure(panel)
    handle.setPointerCapture(event.pointerId)
    this.dragging = true
    document.body.style.cursor = 'col-resize'
    document.body.classList.add('orden-unselectable')
    const move = (moved: PointerEvent) => {
      const moving = (moved.clientX - startX) * this.towards
      this.pixels = this.clamped(from + moving)
    }
    const stop = () => {
      if (!this.ending) return
      this.ending = null
      for (const [type, run] of heard) handle.removeEventListener(type, run)
      this.dragging = false
      document.body.style.cursor = ''
      document.body.classList.remove('orden-unselectable')
      if (this.pixels !== null) write(this.side, this.key, this.pixels)
    }
    const heard = [
      ['pointermove', move],
      ['pointerup', stop],
      ['pointercancel', stop],
    ] as const
    this.ending = stop
    for (const [type, run] of heard) handle.addEventListener(type, run)
  }
}
