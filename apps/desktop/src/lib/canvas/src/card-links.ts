import type { Into } from '@orden/contracts'
import { asksToFollow, followAnchor, loadEmbed, ModifierMark } from '@orden/editor'
import { links } from '../../link-index/src/api'
import { followHref, followNoteFrom, MIDDLE, opensLink } from '../../workspace/src/api'
import { tools } from './tools.svelte'

export const modifierMark = (node: HTMLElement) => new ModifierMark(node)
const drawnFrom = new WeakMap<Element, Into>()
export const linksFrom = (card: Element, place: Into) => void drawnFrom.set(card, place)
function linkAt({ target }: Event): { link: Element; place: Into } | null {
  const link = target instanceof Element ? target.closest("a[href]:not([href^='#'])") : null
  const card = link?.closest('.orden-rendered')
  const place = card && drawnFrom.get(card)
  return link && place ? { link, place } : null
}
export const pressesLink = (event: MouseEvent): boolean =>
  tools.follows && asksToFollow(event) && linkAt(event) !== null
export function followPressed(event: MouseEvent): boolean {
  const at = linkAt(event)
  if (!at) return false
  const { link, place } = at
  return followAnchor({ index: links.index(place), openLink: followHref, openNote: followNoteFrom(place) }, link, event)
}
export function linkClicked(event: MouseEvent) {
  const embed = event.target instanceof Element ? event.target.closest<HTMLElement>('.embed-web') : null
  if (!opensLink(event) || (!embed && event.detail)) return
  if (embed && event.button !== MIDDLE && loadEmbed(embed)) return
  followPressed(event)
}
