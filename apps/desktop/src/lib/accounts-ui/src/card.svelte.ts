import { mount } from 'svelte'
import { type Box, boxOf, latched } from '../../ui-kit/src/api'

class Card {
  shown = $state.raw<{ id: string; space: string | null; at: Box } | null>(null)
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
  card.shown = { id, space, at: boxOf(from) }
  void drawn.ask()
}
