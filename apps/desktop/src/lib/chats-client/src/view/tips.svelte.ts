import type { Box } from '../../../chat-kit/src/api'
import { host } from './host'

export function boxOf(element: Element): Box {
  const box = element.getBoundingClientRect()
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
}
export function tip(node: HTMLElement, words: () => string) {
  let say = words
  const off = host().keyTip(() => say(), null)(node)
  return {
    update(next: () => string) {
      say = next
    },
    destroy: () => off?.(),
  }
}
