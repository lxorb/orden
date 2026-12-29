import type { PageId } from '../../ui/host.ts'
import { hostOf, lab } from '../electron/host.ts'
import type { Input, Place } from '../electron/wire.ts'

const elements = new Map<PageId, HTMLElement>()
let said = ''
let ground = ''
let active: Element | null = null

const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

function radiusOf(element: HTMLElement): number {
  for (let one = element.parentElement; one; one = one.parentElement) {
    const { borderBottomLeftRadius, overflowX } = getComputedStyle(one)
    if (overflowX !== 'visible' && parseFloat(borderBottomLeftRadius) > 0) return parseFloat(borderBottomLeftRadius)
  }
  return 0
}

function follow(): void {
  const layers = [...document.querySelectorAll<HTMLElement>('#layers [data-layer], #check-find')]
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .map((one) => one.getBoundingClientRect())
  const places: Place[] = []
  for (const [id, element] of elements) {
    const live = element.checkVisibility({ visibilityProperty: true })
    element.toggleAttribute('data-live', live)
    if (!live) continue
    const rect = element.getBoundingClientRect()
    const scale = element.clientWidth ? rect.width / element.clientWidth : 1
    const under = !!element.closest('[inert]') || layers.some((one) => overlaps(one, rect))
    places.push({ id, x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale, radius: radiusOf(element) * scale, under })
  }
  const now = JSON.stringify(places)
  if (now !== said) lab.tell('place', places)
  said = now
  if (document.activeElement !== active && document.activeElement !== document.body) lab.tell('focused', null)
  active = document.activeElement
  const colour = getComputedStyle(document.documentElement).getPropertyValue('--lab-ground')
  if (colour !== ground) lab.tell('ground', colour)
  ground = colour
  requestAnimationFrame(follow)
}

const modifiersOf = (event: MouseEvent) =>
  (['shift', 'ctrl', 'alt', 'meta'] as const)
    .filter((one) => event[`${one}Key`])
    .map((one) => (one === 'ctrl' ? 'control' : one) as string)
    .concat(event.buttons & 1 ? ['leftButtonDown'] : [], event.buttons & 2 ? ['rightButtonDown'] : [], event.buttons & 4 ? ['middleButtonDown'] : [])

function forward(event: MouseEvent): void {
  const element = event.target as HTMLElement
  const id = [...elements].find(([, one]) => one === element)?.[0]
  if (!id) return
  const { x: left, y: top } = element.getBoundingClientRect()
  const at = { x: Math.round(event.clientX - left), y: Math.round(event.clientY - top), modifiers: modifiersOf(event) }
  const input: Input =
    event instanceof WheelEvent
      ? { type: 'mouseWheel', ...at, deltaX: -event.deltaX, deltaY: -event.deltaY }
      : {
          type: ({ pointermove: 'mouseMove', mousedown: 'mouseDown', mouseup: 'mouseUp' } as const)[event.type as 'pointermove'],
          ...at,
          button: (['left', 'middle', 'right'] as const)[event.button] ?? 'left',
          clickCount: event.detail || 1,
        }
  event.preventDefault()
  lab.tell('input', id, input)
}

export const host = hostOf({
  start: () => {
    const style = document.createElement('style')
    style.textContent = `
      @property --lab-ground { syntax: '<color>'; inherits: true; initial-value: #000 }
      :root { --lab-ground: var(--surface-2) }
      html, body, .slot[data-live], .sheet:has(.slot[data-live]) { background: transparent !important }
      .sheet[data-mark]:has(.slot[data-live]) { box-shadow: inset 0 0 0 6px #0ff !important }
      .sheet:has(.slot[data-live]) .bar { background: var(--bg) }
      .sheet:has(.slot[data-live]) { box-shadow: 0 0 0 1px var(--line) }`
    document.head.append(style)
    document.addEventListener('focusin', () => lab.tell('focused', null))
    for (const type of ['pointermove', 'mousedown', 'mouseup'] as const) addEventListener(type, forward)
    addEventListener('wheel', forward, { passive: false })
    lab.cursor((id, cursor) => elements.get(id)?.style.setProperty('cursor', cursor))
    follow()
  },
  mount: (id, element) => {
    elements.set(id, element)
  },
  close: (id) => {
    elements.delete(id)
  },
  focus: () => {},
})
