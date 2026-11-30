import { longPress } from '../../ui-kit/src/api'
import type { Field } from './fields'

export interface Default {
  said: string
  held: boolean
  locked: boolean
  reset(): void
}
type Value = boolean | number | string
const LONGEST = 32
interface Option {
  value: string
  label: string
  disabled?: boolean
}
function optionOf(field: { options: readonly Option[] }, value: Value): Option | undefined {
  return field.options.find((one) => one.value === value)
}
function saidOf(field: Field, value: Value): string {
  switch (field.kind) {
    case 'switch':
      return value ? 'On' : 'Off'
    case 'slider':
      return `${String(value)}${field.unit ?? ''}`
    case 'select':
    case 'segmented':
    case 'swatches':
      return optionOf(field, value)?.label ?? String(value)
    case 'text':
    case 'picture':
    case 'value': {
      const text = String(value)
      return field.shows?.(text) ?? (text === '' ? 'Empty' : text)
    }
  }
}
function offered(field: Field, value: Value): boolean {
  if (field.kind === 'select' || field.kind === 'segmented' || field.kind === 'swatches') {
    const one = optionOf(field, value)
    if (one) return !one.disabled
    return field.kind === 'select' ? field.open === true : field.kind === 'swatches' && field.pair !== undefined
  }
  return field.kind !== 'switch' || !(field.locked?.() ?? false)
}
function short(text: string): string {
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text
}
export function defaultOf(field: Field, reset?: () => void): Default | null {
  if (field.kind === 'value' || field.kind === 'picture' || field.initial === undefined) return null
  const value = field.initial
  const setting = field as { set(value: Value): void }
  return {
    said: short(saidOf(field, value)),
    held: field.get() === value,
    locked: !offered(field, value),
    reset: reset ?? (() => setting.set(value)),
  }
}
export function resettable(one: () => Default | null) {
  return (node: HTMLElement) => {
    const show = (event: MouseEvent) => {
      const found = one()
      if (!found) return
      event.preventDefault()
      event.stopPropagation()
      void import('./reset-menu').then((menu) => menu.showReset(event, found))
    }
    node.addEventListener('contextmenu', show)
    const held = longPress(node, show)
    return () => {
      node.removeEventListener('contextmenu', show)
      held.destroy()
    }
  }
}
