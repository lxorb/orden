import { follows } from './follows'

export const COVERS = ['orden-layer', 'orden-bubble', 'orden-screen', 'orden-swipe', 'cm-tooltip'] as const
const OVER = ['[data-covers]', '[data-push-over]', '.orden-scrim', ...COVERS.map((one) => `.${one}`)].join()
export function keepsSwipe(from: Element | null, page: Element, atEdge = false, rows = false): boolean {
  for (let node = from; node && node !== page; node = node.parentElement) {
    if (node.matches(OVER) || (!atEdge && node.matches('[data-turns-pages]'))) return true
    const { touchAction, overflowX } = getComputedStyle(node)
    if (/^(none|pinch-zoom)$/.test(touchAction) || (rows && touchAction.startsWith('pan-y'))) return true
    if (node.scrollWidth <= node.clientWidth + 1) continue
    if (overflowX === 'auto' || overflowX === 'scroll') return true
  }
  return false
}
const TURN = 56
export const BACK_EDGE = 32
export function atBackEdge(x: number, side: 1 | -1 = 1): boolean {
  return (side === 1 ? x : window.innerWidth - x) <= BACK_EDGE
}
export function turnOf(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < TURN || Math.abs(dx) < Math.abs(dy) * 2) return 0
  return dx < 0 ? 1 : -1
}
export function swipes(node: HTMLElement, turn: (by: -1 | 1) => void) {
  let run = turn
  const finger = follows(node, {
    passive: true,
    takes({ target }) {
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable], [data-no-swipe]'))
        return null
      let by: -1 | 0 | 1 = 0
      return () => ({
        move: (dx, dy) => (by = turnOf(dx, dy)),
        drop: () => {
          if (by) run(by)
        },
        undone: () => undefined,
      })
    },
  })
  return {
    update(next: (by: -1 | 1) => void) {
      run = next
    },
    destroy: finger.destroy,
  }
}
const PULL_SHARE = 0.5
const PULL_MOST = 96
const PULL_AWAY = 56
export function pullOf(dy: number): { shown: number; away: boolean } {
  const shown = Math.max(0, Math.min(dy * PULL_SHARE, PULL_MOST))
  return { shown, away: shown >= PULL_AWAY }
}
export function pulls(node: HTMLElement, refresh: () => Promise<unknown>) {
  let run = refresh
  let busy = false
  const show = (px: number) => {
    node.style.setProperty('--pulled', `${String(px)}px`)
    node.style.setProperty('--pull-share', String(Math.min(1, px / PULL_AWAY)))
  }
  const finger = follows(node, {
    passive: true,
    takes() {
      if (busy || node.scrollTop > 0) return null
      let pulled = pullOf(0)
      return () =>
        node.scrollTop > 0
          ? 'leaves'
          : {
              move(_dx, dy) {
                pulled = pullOf(node.scrollTop > 0 ? 0 : dy)
                show(pulled.shown)
              },
              drop() {
                if (pulled.away) refreshed()
                else show(0)
              },
              undone: () => show(0),
            }
    },
  })
  const refreshed = () => {
    busy = true
    node.dataset.refreshing = ''
    show(PULL_AWAY)
    void run()
      .catch(() => undefined)
      .then(() => {
        busy = false
        delete node.dataset.refreshing
        show(0)
      })
  }
  return {
    update(next: () => Promise<unknown>) {
      run = next
    },
    destroy: finger.destroy,
  }
}
const LINE = 40
const PAGE = 800
export interface Turned {
  deltaX?: number
  deltaY: number
  deltaMode?: number
}
export function wheelPixels(turn: Turned, page = PAGE): { x: number; y: number } {
  const unit = turn.deltaMode === 1 ? LINE : turn.deltaMode === 2 ? page : 1
  return { x: (turn.deltaX ?? 0) * unit, y: turn.deltaY * unit }
}
