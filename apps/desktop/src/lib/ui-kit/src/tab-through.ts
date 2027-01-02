import { hear, together } from './hear'

export const OPENED = 'data-opened'
const STOPS = ['button', '[href]', 'input', 'select', 'textarea', 'summary', '[tabindex]', '[contenteditable="true"]']
const FOCUSABLE = STOPS.map((one) => `${one}:not(:disabled):not([tabindex="-1"])`).join(', ')
export function stopsIn(node: HTMLElement): HTMLElement[] {
  return [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (one) => one.getClientRects().length > 0 && one.getAttribute('aria-hidden') !== 'true',
  )
}
const SCOPE = '[data-hung], [aria-modal="true"]'
const openers = new WeakMap<Element, () => HTMLElement>()
const scopeOf = (one: Element) => one.closest<HTMLElement>(SCOPE) ?? document.body
function stopAfter(opener: HTMLElement): HTMLElement | undefined {
  const scope = scopeOf(opener)
  const stops = stopsIn(scope).filter((one) => scopeOf(one) === scope && !one.closest('[inert]'))
  const follows = (one: Element) =>
    !opener.contains(one) && !!(opener.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING)
  const over = openers.get(scope)?.()
  return stops.find(follows) ?? (over ? stopAfter(over) : stops[0])
}
export function tabThrough(node: HTMLElement, from: HTMLElement): () => void {
  const mark = `[${OPENED}]`
  const opener = () => from.closest<HTMLElement>(mark) ?? from.querySelector<HTMLElement>(mark) ?? from
  openers.set(node, opener)
  const keydown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
    const at = document.activeElement
    const stops = stopsIn(node)
    if (!stops.length) return
    let next: HTMLElement | undefined
    if (event.shiftKey) next = at === node || at === stops[0] ? opener() : undefined
    else if (at === opener()) [next] = stops
    else if (at === stops.at(-1)) next = stopAfter(opener())
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    next.focus()
  }
  return together(hear(from, { keydown }), hear(node, { keydown }))
}
export const caretHome = () => void document.activeElement?.dispatchEvent(new Event('orden-keyboard-home'))
export function handKeys(at: HTMLElement, how: FocusOptions = { preventScroll: true }): void {
  const had = document.activeElement
  at.focus(how)
  if (had !== at && document.activeElement === at) caretHome()
}
