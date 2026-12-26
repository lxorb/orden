import type { TabKind } from '@orden/contracts'
import { each, hear } from './hear'

export interface Showing {
  kind: TabKind
  reading: boolean
}
interface Claims {
  overlaid: boolean
  renaming: boolean
  touch: boolean
}
let stayingOn: Element | null = null
export function staysOn(at: Element): void {
  stayingOn = at
  const gone = () => {
    if (stayingOn === at) stayingOn = null
    unheard()
  }
  const unheard = hear(at, each(['focusout', 'keydown', 'pointerdown'], gone), { capture: true })
}
export function keyboardStays(): boolean {
  return stayingOn !== null && document.activeElement === stayingOn
}
const WORDLESS = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/
export function takesWords(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('[inert]')) return false
  const field = target instanceof HTMLInputElement
  if (field || target instanceof HTMLTextAreaElement)
    return !target.readOnly && !target.disabled && !(field && WORDLESS.test(target.type))
  return target instanceof HTMLElement && target.isContentEditable
}
const ANY = {}
let turnedTo: unknown = ANY
export function asks(): void {
  turnedTo = ANY
}
export const front = { chosen: (): unknown => null, shown: (): unknown => null }
export function frontMayTake(): boolean {
  return turnedTo === ANY || (turnedTo === front.shown() && !takesWords(document.activeElement))
}
export function frontTakes(at: { focus: (how?: FocusOptions) => unknown } | null | undefined): void {
  front.chosen()
  if (frontMayTake()) handedBack(() => at?.focus({ preventScroll: true }))
}
export function handedBack(focus: () => void): void {
  const before = turnedTo
  focus()
  turnedTo = before
}
let acts = 0
export const readerActs = (): number => acts
function heard(event: Event): void {
  const act = event.isTrusted && event.type !== 'focusin' && event.type !== 'beforeinput'
  if (act) acts += 1
  if (event.type === 'wheel') return
  if (takesWords(event.target) || (event as KeyboardEvent).key === 'Escape') turnedTo = front.shown()
  else if (act && event.target !== document.body) asks()
}
if (typeof document !== 'undefined' && 'addEventListener' in document) {
  const kinds = ['keydown', 'beforeinput', 'pointerdown', 'focusin', 'wheel'] as const
  hear(document, each(kinds, heard), { capture: true, passive: true })
}
export function takesCaret(showing: Showing | null, claims: Claims): boolean {
  if (showing?.kind !== 'note' || showing.reading) return false
  return !claims.overlaid && !claims.renaming && !claims.touch
}
