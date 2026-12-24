import { follows, isThumbCarrying, viewport } from '../../ui-kit/src/api'
import { inTime } from '../../platform/src/api'
import { CLAIM } from './drawer.svelte'

const WAITS = 15_000
export const REACH = 84
const MOST = REACH * 1.4
export function claimsPull(dx: number, dy: number): boolean {
  return dy >= CLAIM && dy > Math.abs(dx) * 1.6
}
export function pulled(dy: number): number {
  if (dy <= 0) return 0
  const eased = MOST * (1 - 1 / (1 + dy / MOST))
  return Math.min(MOST, Math.round(eased * 1.6))
}
export function armed(distance: number): boolean {
  return distance >= REACH
}
class Pull {
  at = $state(0)
  refreshing = $state(false)
  failed = $state(false)
  async press(): Promise<void> {
    if (this.refreshing) return
    this.refreshing = true
    this.failed = false
    const refreshed = import('./refresh').then(({ refreshHere }) => refreshHere())
    const ok = await inTime(refreshed, WAITS).catch(() => false)
    this.refreshing = false
    if (!ok) {
      this.failed = true
      setTimeout(() => (this.failed = false), 1_600)
    }
  }
  get ready(): boolean {
    return armed(this.at)
  }
  follow(scroller: HTMLElement): () => void {
    const rest = () => {
      this.at = 0
    }
    return follows(scroller, {
      takes: ({ target }) =>
        scrolledDown(target, scroller) || busyWithWords()
          ? null
          : (dx, dy) => {
              if (isThumbCarrying() || dy < -2 || Math.abs(dx) > Math.abs(dy)) return 'leaves'
              if (!claimsPull(dx, dy)) return 'waits'
              return {
                move: (_dx, down) => (this.at = pulled(down)),
                drop: () => {
                  const go = this.ready
                  rest()
                  if (go) void this.press()
                },
                undone: rest,
              }
            },
    }).destroy
  }
}
function scrolledDown(from: EventTarget | null, scroller: HTMLElement): boolean {
  for (let at = from as HTMLElement | null; at && at !== scroller; at = at.parentElement) {
    if (at.scrollTop > 0) return true
  }
  return scroller.scrollTop > 0
}
function busyWithWords(): boolean {
  if (viewport.typing) return true
  const chosen = typeof document === 'undefined' ? null : document.getSelection()
  return !!chosen && !chosen.isCollapsed
}
export const pull = new Pull()
export function pullable(node: HTMLElement) {
  return { destroy: pull.follow(node) }
}
