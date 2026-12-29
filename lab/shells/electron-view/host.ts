import type { PageId } from '../../ui/host.ts'
import { hostOf, lab } from '../electron/host.ts'
import type { Place } from '../electron/wire.ts'

const elements = new Map<PageId, HTMLElement>()
let said = ''
let covered = false

function radiusOf(element: HTMLElement): number {
  for (let one = element.parentElement; one; one = one.parentElement) {
    const { borderBottomLeftRadius, overflow } = getComputedStyle(one)
    if (overflow !== 'visible' && parseFloat(borderBottomLeftRadius) > 0) return parseFloat(borderBottomLeftRadius)
  }
  return 0
}

function follow(): void {
  const places: Place[] = []
  let still = true
  for (const [id, element] of elements) {
    if (!element.checkVisibility({ visibilityProperty: true })) continue
    const { x, y, width, height } = element.getBoundingClientRect()
    const scale = element.clientWidth ? width / element.clientWidth : 1
    if (element.closest('[inert]')) still = false
    places.push({ id, x, y, width, height, scale, radius: radiusOf(element) * scale })
  }
  const now = JSON.stringify(places)
  if (now !== said) lab.tell('place', places)
  said = now
  const cover = !still || !!document.querySelector('#layers [data-layer]')
  if (cover !== covered) lab.tell('cover', cover)
  covered = cover
  requestAnimationFrame(follow)
}

export const host = hostOf({
  start: () => {
    const style = document.createElement('style')
    style.textContent = 'html,body,[data-card],[data-page]{background:transparent!important}'
    document.head.append(style)
    document.addEventListener('focusin', () => lab.tell('focused', null))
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
