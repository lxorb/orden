import type { TabKind } from '@orden/contracts'
import { holdsKeys } from './fullscreen.svelte'
import { each, hear } from './hear'
import { overlays } from './overlays'

export interface Showing {
  kind: TabKind
  reading: boolean
}
interface Claims {
  overlaid: boolean
  renaming: boolean
  touch: boolean
}
const WORDLESS = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/
export function takesWords(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('[inert]')) return false
  const field = target instanceof HTMLInputElement
  if (field || target instanceof HTMLTextAreaElement)
    return !target.readOnly && !target.disabled && !(field && WORDLESS.test(target.type))
  return target instanceof HTMLElement && target.isContentEditable
}
let asked = false
let pressed: EventTarget | null = null
let walked: Element | null = null
export function asks(): void {
  asked = true
  walked = null
}
export function staysOn(list: Element): void {
  if (overlays.keyed > 0) return
  asked = false
  walked = list
}
const inList = (at: EventTarget | null): boolean => at instanceof Node && walked?.contains(at) === true
const keeps = (at: Element | null): boolean => takesWords(at) || inList(at)
export const keysFrom = () =>
  (document.activeElement === document.body && pressed instanceof Element
    ? pressed
    : document.activeElement) as HTMLElement | null
export const front = { chosen: (): unknown => null }
export function frontTakes(at: { focus: (how?: FocusOptions) => unknown } | null | undefined): void {
  front.chosen()
  if (asked || !(takesWords(pressed) || keeps(document.activeElement))) at?.focus({ preventScroll: true })
}
export function frontAwaited(pane: HTMLElement | null): void {
  const from = document.activeElement
  if (!pane || !from || from === pane || from === document.body || overlays.keyed > 0 || keeps(from)) return
  standOn(pane)
}
function standOn(box: HTMLElement): void {
  box.tabIndex = -1
  box.focus({ preventScroll: true })
  box.addEventListener('focusout', () => box.removeAttribute('tabindex'), { once: true })
}
const LISTS = 'ul, ol, [role="list"], [role="listbox"], [role="tree"], [data-rows]'
const listOf = (at: Element | null | undefined) =>
  at?.closest<HTMLElement>('[data-rows]') ?? at?.closest<HTMLElement>(LISTS) ?? null
export function placesOf(at: HTMLElement | null): HTMLElement[] {
  const list = listOf(at)
  if (!at || !list) return at ? [at] : []
  const rows = list.dataset.rows ? [...list.querySelectorAll<HTMLElement>(list.dataset.rows)] : []
  const after = rows.filter((row) => at.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)
  const before = rows.slice(0, rows.length - after.length).reverse()
  return [at, ...before.slice(0, 1), ...after, ...before, list]
}
let handing = false
export const handingBack = (): boolean => handing
export function handedBack(places: readonly HTMLElement[]): boolean {
  const before = asked
  const was = document.activeElement
  handing = true
  const to = places.find((one, at) => {
    if (!holdsKeys(one)) return false
    if (one.matches(LISTS) && !one.hasAttribute('tabindex')) standOn(one)
    else one.focus({ preventScroll: at > 0 })
    return document.activeElement !== was
  })
  handing = false
  asked = before
  const list = to === places[0] ? null : listOf(to)
  if (list) staysOn(list)
  return to !== undefined
}
let acts = 0
export const readerActs = (): number => acts
function heard(event: Event): void {
  const act = event.isTrusted && event.type !== 'focusin' && event.type !== 'beforeinput'
  if (act) acts += 1
  if (event.type === 'wheel') return
  pressed = event.type === 'pointerdown' ? event.target : null
  const { key } = event as KeyboardEvent
  if (takesWords(event.target) || key === 'Escape') asked = false
  else if (act && !(inList(event.target) && key && key !== 'Enter' && key !== ' ')) asks()
}
if (typeof document !== 'undefined' && 'addEventListener' in document) {
  const kinds = ['keydown', 'beforeinput', 'pointerdown', 'focusin', 'wheel'] as const
  hear(document, each(kinds, heard), { capture: true, passive: true })
}
export function letFieldGo(): void {
  const at = document.activeElement
  if (overlays.keyed > 0 || at === document.body || !(at instanceof HTMLElement)) return
  const selection = getSelection()
  const anchor = selection?.anchorNode
  if (selection && !selection.isCollapsed && anchor && at.contains(anchor)) {
    selection.removeAllRanges()
  }
  at.blur()
}
export function takesCaret(showing: Showing | null, claims: Claims): boolean {
  if (showing?.kind !== 'note' || showing.reading) return false
  return !claims.overlaid && !claims.renaming && !claims.touch
}
