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
export function staysOutside(): void {
  const at = typeof document === 'undefined' ? null : document.activeElement
  if (at && at !== document.body && !at.closest('[data-pane]')) staysOn(at)
}
export function keyboardStays(): boolean {
  return stayingOn !== null && document.activeElement === stayingOn
}
export function takesCaret(showing: Showing | null, claims: Claims): boolean {
  if (showing?.kind !== 'note' || showing.reading) return false
  return !claims.overlaid && !claims.renaming && !claims.touch
}
