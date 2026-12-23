import { mount } from 'svelte'
import { latched } from '../../ui-kit/src/api'

interface Anchor {
  left: number
  top: number
  right: number
  bottom: number
}
class Card {
  shown = $state.raw<{ id: string; space: string | null; at: Anchor } | null>(null)
  close(): void {
    this.shown = null
  }
}
export const card = new Card()
const drawn = latched(
  () => import('./ProfileCard.svelte').then((one) => ({ default: mount(one.default, { target: document.body }) })),
  false,
  false,
)
export function showProfile(id: string, from: Element, space: string | null = null): void {
  const box = from.getBoundingClientRect()
  card.shown = {
    id,
    space,
    at: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
  }
  void drawn.ask()
}
