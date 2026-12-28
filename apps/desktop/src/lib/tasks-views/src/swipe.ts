import { dur } from '../../platform/src/api'
import { tick } from '../../ui-controls/src/api'
import { drags } from '../../ui-kit/src/api'

const ARM = 0.4
const FLUNG = 0.18
const FLING = 0.6
const SLOP = 10
const SETTLE = 340
const LEAVE = 220
const STAY = 700
export type Swiped = 'done' | 'delete'
export function swiped(dx: number, dy: number, wide: number, speed = 0): Swiped | null {
  if (wide <= 0 || Math.abs(dx) <= Math.abs(dy) * 2) return null
  const far = Math.abs(dx) >= wide * ARM
  const flung = Math.abs(dx) >= wide * FLUNG && Math.abs(speed) >= FLING && Math.sign(speed) === Math.sign(dx)
  if (!far && !flung) return null
  return dx > 0 ? 'done' : 'delete'
}
const swipeReach = (dx: number, wide: number): number => (wide > 0 ? Math.min(1, Math.abs(dx) / (wide * ARM)) : 0)
type Acts = (end: Swiped) => () => void
type Touched = () => Acts
export function swipeRow(node: HTMLElement, touched: Touched) {
  let now = touched
  let pressed: Acts | null = null
  let armed = false
  let moves: (() => void) | null = null
  let later: ReturnType<typeof setTimeout> | undefined
  const card = () => node.querySelector<HTMLElement>(':scope > .todo') ?? node
  const wait = (ms: number, then: () => void) => {
    clearTimeout(later)
    later = setTimeout(then, ms)
  }
  const moveOn = () => {
    clearTimeout(later)
    moves?.()
    moves = null
  }
  const show = (x: number, wide: number) => {
    const side: Swiped = x > 0 ? 'done' : 'delete'
    const reach = swipeReach(x, wide)
    node.style.setProperty('--swipe-x', `${String(x)}px`)
    node.style.setProperty('--swipe-p', reach.toFixed(3))
    node.dataset.swipe = side
    const now = reach >= 1
    if (now !== armed) {
      armed = now
      if (armed) tick()
    }
    node.toggleAttribute('data-armed', armed)
  }
  const clear = () => {
    for (const name of ['swipe', 'armed', 'dragging', 'settling', 'leaving', 'ticked'])
      node.removeAttribute(`data-${name}`)
    node.style.removeProperty('--swipe-x')
    node.style.removeProperty('--swipe-p')
    armed = false
  }
  const settle = (ticked: boolean) => {
    delete node.dataset.dragging
    node.dataset.settling = ''
    node.toggleAttribute('data-ticked', ticked)
    node.style.setProperty('--swipe-x', '0px')
    if (!ticked) node.style.setProperty('--swipe-p', '0')
    wait(dur(SETTLE), () => {
      moveOn()
      clear()
    })
  }
  const leave = (wide: number) => {
    delete node.dataset.dragging
    node.dataset.leaving = ''
    node.style.setProperty('--swipe-x', `${String(-wide - 32)}px`)
    wait(dur(LEAVE), () => {
      moveOn()
      wait(STAY, () => settle(false))
    })
  }
  const letGo = (acts: Acts, end: Swiped | null, wide: number) => {
    moves = end && acts(end)
    if (end === 'delete') leave(wide)
    else settle(end === 'done')
  }
  const finger = drags(node, {
    slop: SLOP,
    along: 'x',
    takes({ pointerType }) {
      pressed = pointerType === 'touch' ? now() : null
      return pressed !== null
    },
    lift(down) {
      const acts = pressed
      if (!acts) return null
      const wide = card().offsetWidth
      const from = card().getBoundingClientRect().left - node.getBoundingClientRect().left - down.clientX
      let last = { x: down.clientX, at: down.timeStamp, speed: 0 }
      moveOn()
      clear()
      node.dataset.dragging = ''
      return {
        move({ clientX, timeStamp }) {
          const gap = timeStamp - last.at
          if (gap > 0) last = { x: clientX, at: timeStamp, speed: (clientX - last.x) / gap }
          show(from + clientX, wide)
        },
        drop: ({ clientX, clientY }) =>
          letGo(acts, swiped(from + clientX, clientY - down.clientY, wide, last.speed), wide),
        undone: () => settle(false),
      }
    },
  })
  return {
    update(next: Touched) {
      now = next
    },
    destroy() {
      finger.destroy()
      moveOn()
    },
  }
}
