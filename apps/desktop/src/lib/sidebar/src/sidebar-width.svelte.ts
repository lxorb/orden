import type { PanelSide } from '../../session/src/api'
import { amend, isNumber, stored, type StoredKey } from '../../platform/src/api'
import { CONTENT_LEAST, type Grip, LIST_LEAST, viewport } from '../../ui-kit/src/api'

const STORAGE_KEY = 'orden:sidebar-width'
const USUAL = 252
const docked = $state<Record<PanelSide, number>>({ left: 0, right: 0 })
const STEP = 16
function spare(panel: HTMLElement): number {
  const room =
    panel.parentElement?.querySelector(':scope > [data-room]') ?? panel.ownerDocument.querySelector('[data-panes]')
  const width = room?.getBoundingClientRect().width ?? 0
  return Math.max(0, width - CONTENT_LEAST)
}
export class SidebarWidth {
  readonly narrowest = LIST_LEAST
  widest = $state(Math.max(LIST_LEAST, (typeof window === 'undefined' ? 0 : window.innerWidth) - CONTENT_LEAST))
  pixels = $state<number | null>(null)
  constructor(
    private readonly side: () => PanelSide,
    private readonly key: StoredKey = side() === 'right' ? `${STORAGE_KEY}-right` : STORAGE_KEY,
  ) {
    const width = stored(key)
    if (isNumber(width) && Number.isFinite(width) && width >= LIST_LEAST) this.pixels = width
  }
  private get towards(): number {
    return this.side() === 'right' ? -1 : 1
  }
  private keep() {
    amend(this.key, () => this.pixels ?? undefined)
  }
  get share(): number {
    const mine = docked[this.side()]
    const total = docked.left + docked.right
    return mine > 0 && total > 0 ? mine / total : 1
  }
  dock(on: boolean): () => void {
    const side = this.side()
    docked[side] = on ? (this.pixels ?? USUAL) : 0
    return () => {
      docked[side] = 0
    }
  }
  private measure(panel: HTMLElement | undefined): number {
    if (panel) this.widest = Math.max(LIST_LEAST, Math.round(panel.getBoundingClientRect().width + spare(panel)))
    return this.widest
  }
  private clamped(width: number): number {
    return Math.round(Math.min(this.widest, Math.max(LIST_LEAST, width)))
  }
  dragging = $state(false)
  reset() {
    this.pixels = null
    this.keep()
  }
  step(key: string, panel: HTMLElement | undefined): boolean {
    const from = this.pixels ?? panel?.getBoundingClientRect().width ?? LIST_LEAST
    const widest = this.measure(panel)
    const put = (width: number) => {
      this.pixels = this.clamped(width)
      this.keep()
      return true
    }
    switch (key) {
      case 'ArrowLeft':
        return put(from - STEP * this.towards)
      case 'ArrowRight':
        return put(from + STEP * this.towards)
      case 'Home':
        return put(LIST_LEAST)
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
  readonly edge = (panel: () => HTMLElement | undefined): Grip => ({
    cursor: 'col-resize',
    takes: () => !viewport.touch,
    lift: ({ clientX }) => {
      const from = panel()?.getBoundingClientRect().width
      if (from === undefined) return null
      const was = this.pixels
      this.measure(panel())
      this.dragging = true
      return {
        move: (to) => (this.pixels = this.clamped(from + (to.clientX - clientX) * this.towards)),
        drop: () => {
          this.dragging = false
          if (this.pixels !== null) this.keep()
        },
        undone: () => {
          this.dragging = false
          this.pixels = was
        },
      }
    },
  })
}
