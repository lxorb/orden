import { shortcuts } from '../../shortcuts/src/api'
import { imeTook } from '../../ui-kit/src/api'
import { type Dictates, voice } from './voice.svelte'
import type { Field } from './spot'

export const HOLD = 350
export function tapOrHold(owner: () => Dictates) {
  let since: number | null = null
  return {
    down: (event: Event) => {
      const idle = voice.of(owner()) === 'idle'
      since = idle ? event.timeStamp : null
      void (idle ? voice.start(owner()) : voice.finish())
    },
    up: (event: Event) => {
      if (since !== null && event.timeStamp - since >= HOLD) void voice.finish()
      since = null
    },
  }
}
export function dictating(field: Field, owner: Dictates) {
  const press = tapOrHold(() => owner)
  const taken = (event: KeyboardEvent): boolean => {
    if (shortcuts.pressed('field.dictate', event)) {
      if (!event.repeat) press.down(event)
      return true
    }
    if (voice.of(owner) === 'idle') return false
    if (event.key === 'Escape') {
      voice.cancel()
      return true
    }
    if (event.key !== 'Enter' || event.shiftKey) return false
    const { ctrlKey, metaKey, altKey } = event
    const again = { key: 'Enter', code: 'Enter', ctrlKey, metaKey, altKey, bubbles: true, cancelable: true }
    void voice.finish().then((written) => {
      if (written) field.dispatchEvent(new KeyboardEvent('keydown', again))
    })
    return true
  }
  const down = (event: KeyboardEvent) => {
    if (imeTook(event) || !taken(event)) return
    event.preventDefault()
    event.stopPropagation()
  }
  const element: HTMLElement = field
  element.addEventListener('keydown', down)
  element.addEventListener('keyup', press.up)
  return {
    update(next: Dictates) {
      owner = next
    },
    destroy() {
      element.removeEventListener('keydown', down)
      element.removeEventListener('keyup', press.up)
      voice.gone(owner)
    },
  }
}
