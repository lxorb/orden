import { host } from './host'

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
