import { IN_A_PAGE } from '../../platform/src/api'
import { handedBack, hear, holdsKeys, keysFrom, layerHolds, placesOf, POINTING, stopsIn } from '../../ui-kit/src/api'

function lands(node: HTMLElement): HTMLElement | null {
  if (node.matches('[data-lands]')) return node
  if (document.documentElement.hasAttribute('data-touch')) {
    return node.matches('.orden-host[tabindex]') ? node : null
  }
  return node.querySelector<HTMLElement>(':is([data-lands], [autofocus]):not(:disabled)')
}
export { POINTING }
const opened = new WeakMap<Element, HTMLElement[]>()
function wayBack(): HTMLElement[] {
  const from = document.documentElement.hasAttribute(IN_A_PAGE) ? null : keysFrom()
  const places = placesOf(from)
  for (let over = from; over; over = over.parentElement)
    places.push(...(opened.get(over) ?? (over.hasAttribute('tabindex') ? [over] : [])))
  return places
}
const ABOVE = '[data-hung], [data-notices]'
const standing = new Map<HTMLElement, (last: EventTarget | null) => void>()
function keeps({ target, relatedTarget }: FocusEvent): void {
  const [node, take] = [...standing].reverse().find(([one]) => holdsKeys(one)) ?? []
  if (!node?.matches('[aria-modal="true"]') || !(target instanceof Element)) return
  if (!layerHolds(node, target) && !target.closest(ABOVE)) take?.(relatedTarget)
}
if (typeof document !== 'undefined' && 'addEventListener' in document) hear(document, { focusin: keeps }, true)
export function trap(node: HTMLElement, holds = true) {
  if (!holds) return { destroy: () => undefined }
  function take(last: EventTarget | null = null) {
    standing.delete(node)
    standing.set(node, take)
    opened.set(node, wayBack())
    if (node.contains(document.activeElement)) return
    const stood = last instanceof HTMLElement && node.contains(last) ? last : null
    const first = stood ?? lands(node) ?? stopsIn(node)[0]
    if (first) first.focus()
    else {
      if (!node.hasAttribute('tabindex')) node.tabIndex = -1
      node.focus()
    }
  }
  take()
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    const stops = stopsIn(node)
    const [edge, turn] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]]
    const at = document.activeElement
    if (edge && at !== edge && node.contains(at)) return
    event.preventDefault()
    turn?.focus()
  }
  const unheard = hear(node, { keydown: onKey })
  function ours(): boolean {
    const at = document.activeElement
    if (at === null || at === document.body || at === document.documentElement) return true
    return node.contains(at)
  }
  function giveBack() {
    standing.delete(node)
    if (ours()) handedBack(opened.get(node) ?? [])
  }
  const leaving = new MutationObserver(() => {
    if (node.inert) giveBack()
    else take()
  })
  leaving.observe(node, { attributeFilter: ['inert'] })
  return {
    destroy() {
      leaving.disconnect()
      unheard()
      giveBack()
    },
  }
}
