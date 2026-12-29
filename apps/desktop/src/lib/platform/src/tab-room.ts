import { type Component, mount, unmount } from 'svelte'
import { SHOWN } from './shown.svelte'

const rooms = new WeakMap<Node, () => boolean>()
export function tabRoom(node: Element, shown: () => boolean): void {
  rooms.set(node, shown)
}
function shownAt(node: Node): boolean {
  for (let at: Node | null = node; at; at = at.parentNode) {
    const shown = rooms.get(at)
    if (shown) return shown()
  }
  return true
}
export function placeBefore(parent: Element, node: Node, before: Node | null): void {
  const stands = parent as Element & { moveBefore?: typeof parent.insertBefore }
  if (parent.isConnected && node.isConnected && stands.moveBefore) stands.moveBefore(node, before)
  else parent.insertBefore(node, before)
}
export function mountInTab<Props extends Record<string, unknown>>(
  component: Component<Props>,
  target: HTMLElement,
  props: Props,
): () => void {
  const made = mount(component, { target, props, context: new Map([[SHOWN, () => shownAt(target)]]) })
  return () => void unmount(made)
}
