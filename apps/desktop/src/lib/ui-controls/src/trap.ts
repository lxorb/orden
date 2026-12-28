import { IN_A_PAGE } from '../../platform/src/api'
import { handedBack, hear, keysFrom, placesOf, POINTING } from '../../ui-kit/src/api'

const STOPS = ['button', '[href]', 'input', 'select', 'textarea', 'summary', '[tabindex]', '[contenteditable="true"]']
const FOCUSABLE = STOPS.map((one) => `${one}:not(:disabled):not([tabindex="-1"])`).join(', ')
function within(node: HTMLElement): HTMLElement[] {
  return [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (one) => one.getClientRects().length > 0 && one.getAttribute('aria-hidden') !== 'true',
  )
}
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
export function trap(node: HTMLElement, holds = true) {
  if (!holds) return { destroy: () => undefined }
  function take() {
    opened.set(node, wayBack())
    if (node.contains(document.activeElement)) return
    const first = lands(node) ?? within(node)[0]
    if (first) first.focus()
    else {
      if (!node.hasAttribute('tabindex')) node.tabIndex = -1
      node.focus()
    }
  }
  take()
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    const stops = within(node)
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
