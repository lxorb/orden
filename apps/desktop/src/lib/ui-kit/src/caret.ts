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
  const field = target instanceof HTMLInputElement
  if (field || target instanceof HTMLTextAreaElement)
    return !target.readOnly && !target.disabled && !(field && WORDLESS.test(target.type))
  return target instanceof HTMLElement && target.isContentEditable
}
export function takesCaret(showing: Showing | null, claims: Claims): boolean {
  if (showing?.kind !== 'note' || showing.reading) return false
  return !claims.overlaid && !claims.renaming && !claims.touch
}
