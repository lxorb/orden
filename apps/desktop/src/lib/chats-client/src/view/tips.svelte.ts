import type { Box } from '../../../chat-kit/src/api'
import { shortcuts } from '../../../shortcuts/src/api'

export function boxOf(element: Element): Box {
  const box = element.getBoundingClientRect()
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
}
export function tip(node: HTMLElement, words: () => string) {
  let say = words
  const off = shortcuts.tip(() => say())(node)
  return {
    update(next: () => string) {
      say = next
    },
    destroy: off,
  }
}
