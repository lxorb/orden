import { IN_A_PAGE } from '../../platform/src/api'
import { POINTING } from '../../ui-kit/src/api'

const FOCUSABLE = [
  'button',
  '[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[tabindex]',
  '[contenteditable="true"]',
]
  .map((one) => `${one}:not(:disabled):not([tabindex="-1"])`)
  .join(', ')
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
const standing = (one: HTMLElement): boolean => one.isConnected && one.getClientRects().length > 0
export { POINTING }
export function trap(node: HTMLElement, holds = true) {
  if (!holds) return { destroy: () => undefined }
  let from: Element | null = null
  let around: HTMLElement[] = []
  function take() {
    from = document.documentElement.hasAttribute(IN_A_PAGE) ? null : document.activeElement
    around = []
    for (let at = from?.parentElement; at; at = at.parentElement) around.push(at)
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
    if (!stops.length) {
      event.preventDefault()
      return
    }
    const first = stops[0]
    const last = stops.at(-1)
    if (!first || !last) return
    const at = document.activeElement
    if (!node.contains(at)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
      return
    }
    if (event.shiftKey && at === first) {
      event.preventDefault()
      last.focus()
      return
    }
    if (!event.shiftKey && at === last) {
      event.preventDefault()
      first.focus()
    }
  }
  node.addEventListener('keydown', onKey)
  function ours(): boolean {
    const at = document.activeElement
    if (at === null || at === document.body || at === document.documentElement) return true
    return node.contains(at)
  }
  function giveBack() {
    if (!ours()) return
    if (from instanceof HTMLElement && standing(from)) {
      from.focus()
      return
    }
    around.find((one) => standing(one) && one.hasAttribute('tabindex'))?.focus()
  }
  const leaving = new MutationObserver(() => {
    if (node.inert) giveBack()
    else take()
  })
  leaving.observe(node, { attributeFilter: ['inert'] })
  return {
    destroy() {
      leaving.disconnect()
      node.removeEventListener('keydown', onKey)
      giveBack()
    },
  }
}
