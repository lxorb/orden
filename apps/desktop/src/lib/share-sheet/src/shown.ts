import { type Component, mount, unmount } from 'svelte'
import SharedToast from './SharedToast.svelte'
import ShareSheet from './ShareSheet.svelte'

const LINGER = 5000
const GONE = 400
function showOver<Props extends Record<string, unknown>>(component: Component<Props>, props: Props): () => void {
  let shown: ReturnType<typeof mount> | null = mount(component, { target: document.body, props })
  return () => {
    if (!shown) return
    const going = shown
    shown = null
    void unmount(going, { outro: true })
  }
}
export interface Asking<Answer> {
  Sheet: typeof ShareSheet
  onanswer: (answer: Answer | null) => void
}
export function askOver<Props extends object, Answer>(
  component: Component<Props & Asking<Answer>>,
  props: Props,
): Promise<Answer | null> {
  return new Promise((settle) => {
    const onanswer = (answer: Answer | null) => {
      settle(answer)
      setTimeout(close, GONE)
    }
    const close = showOver(component, { ...props, Sheet: ShareSheet, onanswer })
  })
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
