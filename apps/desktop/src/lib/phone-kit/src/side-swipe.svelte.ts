import { dur } from '../../platform/src/api'
import { follows, goesOver, settleMs } from '../../ui-kit/src/api'
import { atBackEdge, keepsSwipe } from '../../ui-kit/src/late'
import { claims, PUSH_MS } from './push'

type Way = 1 | -1
interface Pulled<To> {
  across: number
  beside: To | null
}
interface Moved<To> extends Pulled<To> {
  settles?: { to: To | null; ms: number | null }
}
export class SideSwipe<To> {
  at = $state.raw<Moved<To> | null>(null)
  private finger: ReturnType<typeof follows> | null = null
  constructor(
    private readonly page: () => { wide: number; side: Way },
    private readonly drawn: () => number,
    private readonly pull: (across: number, begun: boolean) => Pulled<To> | null,
    private readonly landed: (to: To) => void,
  ) {
    $effect(() => {
      const ms = this.at?.settles?.ms ?? null
      if (ms === null) return
      const settled = setTimeout(() => this.land(), ms)
      return () => clearTimeout(settled)
    })
  }
  stop() {
    this.finger?.forget()
    this.at = null
  }
  land() {
    const to = this.at?.settles?.to ?? null
    this.at = null
    if (to !== null) this.landed(to)
  }
  slide(beside: To, way: Way) {
    this.stop()
    const from: Moved<To> = { across: 0, beside, settles: { to: beside, ms: null } }
    this.at = from
    requestAnimationFrame(() => {
      if (this.at === from) this.settle(from, way, true, PUSH_MS)
    })
  }
  readonly follows = (node: HTMLElement) => {
    const finger = follows(node, {
      takes: ({ target }, touch) => {
        const atEdge = atBackEdge(touch.clientX, this.page().side)
        if (!(target instanceof Element) || keepsSwipe(target, node, atEdge, !atEdge)) return null
        return (dx, dy) => {
          const said = claims(Math.abs(dx), dy)
          if (said === 'scroll') return 'leaves'
          if (said === null) return 'waits'
          const { side } = this.page()
          const across = this.drawn()
          if (!this.pull(across + dx * side, this.at !== null)) return 'waits'
          return {
            move: (by) => (this.at = this.pull(across + by * side, true)),
            drop: ({ x }) => this.end(x * side),
            undone: () => this.end(0, false),
          }
        }
      },
    })
    this.finger = finger
    return {
      destroy: () => {
        finger.destroy()
        if (this.finger === finger) this.finger = null
      },
    }
  }
  private end(speed: number, may = true) {
    const { at } = this
    if (!at) return
    const way = at.across < 0 ? -1 : 1
    const moved = Math.abs(at.across)
    const { wide } = this.page()
    const goes = may && at.beside !== null && goesOver(moved, wide, way * speed)
    this.settle(at, way, goes, settleMs(goes ? wide - moved : moved, wide, goes ? way * speed : -way * speed))
  }
  private settle({ beside }: Pulled<To>, way: Way, goes: boolean, ms: number) {
    this.at = {
      across: goes ? way * this.page().wide : 0,
      beside,
      settles: { to: goes ? beside : null, ms: dur(ms) },
    }
  }
}
