import { type Component, mount, unmount } from 'svelte'
import SharedToast from './SharedToast.svelte'

const LINGER = 5000
export function showOver<Props extends Record<string, unknown>>(component: Component<Props>, props: Props): () => void {
  let shown: ReturnType<typeof mount> | null = mount(component, { target: document.body, props })
  return () => {
    if (!shown) return
    const going = shown
    shown = null
    void unmount(going, { outro: true })
  }
}
let gone: (() => void) | null = null
export function sayShared(words: string, onopen?: () => void): void {
  gone?.()
  const end = () => {
    clearTimeout(timer)
    close()
    if (gone === end) gone = null
  }
  const close = showOver(SharedToast, { words, onopen, ongone: end })
  const timer = setTimeout(end, LINGER)
  gone = end
}
