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
  remove?: (() => void) | undefined
}
export function swipeRow(node: HTMLElement, acts: SwipeActs) {
  let now = acts
  let armed = false
  let later: ReturnType<typeof setTimeout> | null = null
  const card = () => node.querySelector<HTMLElement>(':scope > .todo')
  const wait = (ms: number, then: () => void) => {
    if (later !== null) clearTimeout(later)
    later = setTimeout(() => {
      later = null
      then()
    }, ms)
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
      if (ticked) now.done()
      clear()
    })
  }
  const leave = (wide: number) => {
    delete node.dataset.dragging
    node.dataset.leaving = ''
    node.style.setProperty('--swipe-x', `${String(-wide - 32)}px`)
    wait(dur(LEAVE), () => {
      now.remove?.()
      wait(STAY, () => {
        if (node.isConnected) settle(false)
      })
    })
  }
  const finger = drags(node, {
    slop: SLOP,
    along: 'x',
    takes: ({ pointerType }) => pointerType === 'touch' && later === null,
    lift(down, _node, at) {
      if (at.clientX < down.clientX && !now.remove) return null
      const wide = card()?.offsetWidth ?? node.offsetWidth
      let last = { x: down.clientX, at: down.timeStamp, speed: 0 }
      node.dataset.dragging = ''
      return {
        move({ clientX, timeStamp }) {
          const dx = clientX - down.clientX
          const gap = timeStamp - last.at
          if (gap > 0) last = { x: clientX, at: timeStamp, speed: (clientX - last.x) / gap }
          show(dx < 0 && !now.remove ? 0 : dx, wide)
        },
        drop({ clientX, clientY }) {
          const end = swiped(clientX - down.clientX, clientY - down.clientY, wide, last.speed)
          if (end === 'delete' && now.remove) leave(wide)
          else settle(end === 'done')
        },
        undone: () => settle(false),
      }
    },
  })
  return {
    update(next: SwipeActs) {
      now = next
    },
    destroy() {
      finger.destroy()
      if (later !== null) clearTimeout(later)
    },
  }
}
