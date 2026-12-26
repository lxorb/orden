import { hear, type TextField } from '../../ui-kit/src/api'
import { act } from './clipboard'

export function writeField(field: TextField | null | undefined, now: string): void {
  if (!field || field.value === now) return
  const { value, selectionStart, selectionEnd, scrollTop } = field
  const kept = (at: number) => now.length - (now.endsWith(value.slice(at)) ? value.length - at : 0)
  const inUse = field === document.activeElement
  if (inUse) {
    const loud = hear(window, { input: (event) => event.stopImmediatePropagation() }, true)
    try {
      field.select()
      act(now ? 'insertText' : 'delete', now)
    } finally {
      loud()
    }
  }
  if (field.value !== now) field.value = now
  if (inUse && selectionStart !== null) field.setSelectionRange(kept(selectionStart), kept(selectionEnd ?? 0))
  field.scrollTop = scrollTop
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
