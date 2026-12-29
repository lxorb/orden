import { drags, type Grip } from './drags'

export const HOLD_TO_LIFT = 250
export interface Lifting {
  start: () => boolean
  over: (x: number, y: number, under: Element | null) => void
  land: (x: number, y: number) => void
  cancel: () => void
  upright?: boolean
}
type Point = { x: number; y: number } | null
const tell = (under: Element | null, point: Point) =>
  under?.dispatchEvent(new CustomEvent('orden-lift', { bubbles: true, detail: point }))
function ghostOf(node: HTMLElement): HTMLElement {
  const box = node.getBoundingClientRect()
  const ghost = node.cloneNode(true) as HTMLElement
  ghost.classList.add('carried')
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: 'var(--z-carried)',
    transform: 'scale(1.03)',
  })
  ghost.dataset.covers = ''
  document.body.append(ghost)
  return ghost
}
export function touchLift(node: HTMLElement, given: Lifting) {
  const grip = (host: Lifting): Grip => ({
    hold: HOLD_TO_LIFT,
    takes: ({ pointerType, target }) =>
      pointerType === 'touch' && !(target instanceof Element && target.closest('button.act')),
    lift: (down) => {
      if (!host.start()) return null
      const ghost = ghostOf(node)
      let last: Element | null = null
      const done = () => {
        tell(last, null)
        ghost.remove()
      }
      return {
        move: ({ clientX: x, clientY: y }) => {
          ghost.style.transform = `translate(${host.upright ? 0 : x - down.clientX}px, ${y - down.clientY}px) scale(1.03)`
          const under = document.elementFromPoint(x, y)
          if (under !== last) tell(last, null)
          last = under
          tell(under, { x, y })
          host.over(x, y, under)
        },
        drop: ({ clientX: x, clientY: y }) => {
          done()
          host.land(x, y)
        },
        undone: () => {
          done()
          host.cancel()
        },
      }
    },
  })
  const held = drags(node, grip(given))
  return { update: (next: Lifting) => held.update(grip(next)), destroy: held.destroy }
}
