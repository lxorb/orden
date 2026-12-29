import { mount, unmount } from 'svelte'
import type { Into } from '@orden/contracts'
import type { TextNode, WordsSize } from '../../plane/src/api'
import CanvasNode from './CanvasNode.svelte'

const EDGES = 2
export function wordsSize(host: HTMLElement, node: TextNode, from: { path: Into; trusted: boolean }): WordsSize {
  const target = document.createElement('div')
  target.style.cssText = 'position: absolute; visibility: hidden'
  host.append(target)
  const card = mount(CanvasNode, {
    target,
    props: {
      node: { ...node, text: node.text.replace(/\n$/, '\n.'), height: 0 },
      canvasPath: from.path,
      trusted: from.trusted,
      root: null,
      picked: false,
      editing: false,
      offset: { x: 0, y: 0 },
    },
  })
  const box = target.querySelector<HTMLElement>('.node')
  const height = box?.querySelector<HTMLElement>('.card')?.offsetHeight ?? 0
  const width = box ? parseFloat(getComputedStyle(box).width) : 0
  void unmount(card)
  target.remove()
  return { width, height: height && height + EDGES }
}
