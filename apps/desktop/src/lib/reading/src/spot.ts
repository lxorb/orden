import type { Spot } from '@orden/editor'
import { lineStarts } from '@orden/scan/search/lines'

const MARK = /^line (\d+)$/
const TOP: Spot = { line: -1, lift: -Infinity }
function marked(page: HTMLElement): { element: Element; line: number }[] {
  const found: { element: Element; line: number }[] = []
  for (let node = page.firstChild; node; node = node.nextSibling) {
    const line = node instanceof Comment ? MARK.exec(node.data)?.[1] : undefined
    let next = line === undefined ? null : node.nextSibling
    while (next && !(next instanceof Element)) next = next.nextSibling
    if (line !== undefined && next instanceof Element) found.push({ element: next, line: Number(line) })
  }
  return found
}
export function placesOf(page: HTMLElement, text: string): { elements: Element[]; offsets: number[] } {
  const drawn = marked(page)
  const starts = lineStarts(text)
  return { elements: drawn.map((one) => one.element), offsets: drawn.map((one) => starts[one.line] ?? text.length) }
}
const headIn = (page: HTMLElement): DOMRect | undefined =>
  page.querySelector(':scope > .orden-note-head')?.getBoundingClientRect()
export function spotIn(box: HTMLElement, page: HTMLElement): Spot {
  if (box.scrollTop <= 0) return TOP
  const edge = box.getBoundingClientRect().top
  const head = headIn(page)
  if (head && head.bottom > edge) return { line: -1, lift: edge - head.top }
  const blocks = marked(page)
  let low = -1
  let high = blocks.length
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if ((blocks[middle]?.element.getBoundingClientRect().top ?? Infinity) <= edge) low = middle
    else high = middle
  }
  const block = blocks[low]
  const passed = block && block.element.getBoundingClientRect().bottom <= edge ? blocks[low + 1] : undefined
  const shown = passed ?? block
  if (!shown) return head ? { line: -1, lift: edge - head.top } : TOP
  return { line: shown.line, lift: edge - shown.element.getBoundingClientRect().top }
}
export function showSpot(box: HTMLElement, page: HTMLElement, spot: Spot): void {
  const edge = box.getBoundingClientRect().top
  let top: DOMRect | undefined
  if (spot.line < 0) top = headIn(page)
  else {
    let best: Element | undefined
    for (const one of marked(page)) {
      if (one.line > spot.line) break
      best = one.element
    }
    top = best?.getBoundingClientRect() ?? headIn(page)
  }
  const want = top ? Math.max(0, box.scrollTop + top.top - edge + spot.lift) : 0
  if (Math.abs(box.scrollTop - want) > 0.5) box.scrollTop = want
}
export interface Size {
  readonly tag: string
  readonly height: number
}
const blocksOf = (page: HTMLElement): HTMLElement[] =>
  [...page.children].filter(
    (one): one is HTMLElement => one instanceof HTMLElement && !one.classList.contains('orden-note-head'),
  )
export const sizesOf = (page: HTMLElement): Size[] =>
  blocksOf(page).map((one) => ({ tag: one.tagName, height: one.getBoundingClientRect().height }))
export function carrySizes(page: HTMLElement, sizes: readonly Size[]): void {
  blocksOf(page).forEach((one, at) => {
    const was = sizes[at]
    if (was?.tag === one.tagName) one.style.containIntrinsicSize = `auto ${String(was.height)}px`
  })
}
