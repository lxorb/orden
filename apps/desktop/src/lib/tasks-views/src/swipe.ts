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
export interface SwipeActs {
  done: () => void
  remove: () => void
}
export function swipeRow(node: HTMLElement, acts: SwipeActs) {
  let now = acts
  let armed = false
  let owed: Swiped | null = null
  let later: ReturnType<typeof setTimeout> | undefined
  const card = () => node.querySelector<HTMLElement>(':scope > .todo') ?? node
  const wait = (ms: number, then: () => void) => {
    clearTimeout(later)
    later = setTimeout(then, ms)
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
      owed = null
      if (ticked) now.done()
      clear()
    })
  }
  const leave = (wide: number) => {
    delete node.dataset.dragging
    node.dataset.leaving = ''
    node.style.setProperty('--swipe-x', `${String(-wide - 32)}px`)
    wait(dur(LEAVE), () => {
      owed = null
      now.remove()
      wait(STAY, () => settle(false))
    })
  }
  const letGo = (end: Swiped | null, wide: number) => {
    owed = end
    if (end === 'delete') leave(wide)
    else settle(end === 'done')
  }
  const finger = drags(node, {
    slop: SLOP,
    along: 'x',
    takes: ({ pointerType }) => pointerType === 'touch',
    lift(down) {
      const wide = card().offsetWidth
      const from = card().getBoundingClientRect().left - node.getBoundingClientRect().left - down.clientX
      let last = { x: down.clientX, at: down.timeStamp, speed: 0 }
      clearTimeout(later)
      clear()
      node.dataset.dragging = ''
      return {
        move({ clientX, timeStamp }) {
          const gap = timeStamp - last.at
          if (gap > 0) last = { x: clientX, at: timeStamp, speed: (clientX - last.x) / gap }
          show(from + clientX, wide)
        },
        drop: ({ clientX, clientY }) =>
          letGo(swiped(from + clientX, clientY - down.clientY, wide, last.speed) ?? owed, wide),
        undone: () => letGo(owed, wide),
      }
    },
  })
  return {
    update(next: SwipeActs) {
      now = next
    },
    destroy() {
      finger.destroy()
      clearTimeout(later)
    },
  }
}
