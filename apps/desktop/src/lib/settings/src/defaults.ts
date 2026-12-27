import { onceLoaded, pressLoaded } from '@orden/contracts'
import { longPress } from '../../ui-kit/src/api'
import { choicesOf, type Field, put, type Value, wordOf } from './fields'

const resetMenu = onceLoaded(() => import('./reset-menu'))
export interface Default {
  said: string
  held: boolean
  locked: boolean
  reset(): void
}
const LONGEST = 32
function saidOf(field: Field, value: Value): string {
  if (field.kind !== 'text') return wordOf(field, value)
  return field.shows?.(String(value)) ?? (value === '' ? 'Empty' : String(value))
}
function offered(field: Field, value: Value): boolean {
  const one = choicesOf(field).find((choice) => choice.value === value)
  if (one) return !one.disabled
  if (field.kind === 'select') return field.open === true
  if (field.kind === 'swatches') return field.pair !== undefined
  return field.kind !== 'segmented' && !(field.kind === 'switch' && field.locked?.())
}
function short(text: string): string {
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text
}
export function defaultOf(field: Field, reset?: () => void): Default | null {
  if (field.kind === 'value' || field.kind === 'picture' || field.initial === undefined) return null
  const value = field.initial
  return {
    said: short(saidOf(field, value)),
    held: field.get() === value,
    locked: !offered(field, value),
    reset: reset ?? (() => put(field, value)),
  }
}
export function resettable(one: () => Default | null) {
  return (node: HTMLElement) => {
    const show = (event: MouseEvent) => {
      const found = one()
      if (!found) return
      event.preventDefault()
      event.stopPropagation()
      void pressLoaded(resetMenu).then((menu) => menu.showReset(event, found))
    }
    node.addEventListener('contextmenu', show)
    const held = longPress(node, show)
    return () => {
      node.removeEventListener('contextmenu', show)
      held.destroy()
    }
  }
}
