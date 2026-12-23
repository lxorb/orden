import type { Spot } from '@orden/editor'
import { lineStarts } from '@orden/scan/search/lines'

const MARK = /^line (\d+)$/
const TOP: Spot = { line: -1, lift: -Infinity }
interface Block {
  element: Element
  line: number
  from: number
}
export interface Page {
  readonly element: HTMLElement
  readonly text: string
  readonly starts: readonly number[]
  readonly blocks: readonly Block[]
}
export function pageOf(element: HTMLElement, text: string): Page {
  const starts = lineStarts(text)
  const blocks: Block[] = []
  for (let node = element.firstChild; node; node = node.nextSibling) {
    const said = node instanceof Comment ? MARK.exec(node.data)?.[1] : undefined
    let next = said === undefined ? null : node.nextSibling
    while (next && !(next instanceof Element)) next = next.nextSibling
    const line = Number(said)
    if (next instanceof Element) blocks.push({ element: next, line, from: starts[line] ?? text.length })
  }
  return { element, text, starts, blocks }
}
const topOf = (one: Element): number => one.getBoundingClientRect().top
const headIn = (page: Page): DOMRect | undefined =>
  page.element.querySelector(':scope > .orden-note-head')?.getBoundingClientRect()
function lastOf({ blocks }: Page, passed: (block: Block) => boolean): number {
  let low = -1
  let high = blocks.length
  while (high - low > 1) {
    const middle = (low + high) >> 1
    const block = blocks[middle]
    if (block && passed(block)) low = middle
    else high = middle
  }
  return low
}
export function spotIn(box: HTMLElement, page: Page): Spot {
  if (box.scrollTop <= 0) return TOP
  const edge = topOf(box)
  const head = headIn(page)
  if (head && head.bottom > edge) return { line: -1, lift: edge - head.top }
  const at = lastOf(page, (one) => topOf(one.element) <= edge)
  const block = page.blocks[at]
  const passed = block && block.element.getBoundingClientRect().bottom <= edge ? page.blocks[at + 1] : undefined
  const shown = passed ?? block
  if (!shown) return head ? { line: -1, lift: edge - head.top } : TOP
  return { line: shown.line, lift: edge - topOf(shown.element) }
}
export function showSpot(box: HTMLElement, page: Page, spot: Spot): void {
  const block = page.blocks[lastOf(page, (one) => one.line <= spot.line)]
  const top = block ? topOf(block.element) : headIn(page)?.top
  const want = top === undefined ? 0 : Math.max(0, box.scrollTop + top - topOf(box) + spot.lift)
  if (Math.abs(box.scrollTop - want) > 0.5) box.scrollTop = want
}
function stretchOf(box: HTMLElement, { element, text, blocks }: Page, index: number) {
  const base = topOf(box) - box.scrollTop
  const block = blocks[index]
  const next = blocks[index + 1]
  const end = element.lastElementChild?.getBoundingClientRect().bottom
  return {
    top: block ? topOf(block.element) - base : 0,
    bottom: next ? topOf(next.element) - base : end === undefined ? box.scrollHeight : end - base,
    from: block?.from ?? 0,
    to: next?.from ?? text.length,
  }
}
const shareOf = (at: number, from: number, to: number): number =>
  to > from ? Math.min(1, Math.max(0, (at - from) / (to - from))) : 0
export function offsetIn(box: HTMLElement, page: Page): number {
  const edge = topOf(box) + 1
  const index = lastOf(page, (one) => topOf(one.element) <= edge)
  const { top, bottom, from, to } = stretchOf(box, page, index)
  return Math.round(from + shareOf(box.scrollTop, top, bottom) * (to - from))
}
export function showOffset(box: HTMLElement, page: Page, offset: number): void {
  if (offset <= 0) {
    box.scrollTop = 0
    return
  }
  const index = lastOf(page, (one) => one.from <= offset)
  const { top, bottom, from, to } = stretchOf(box, page, index)
  const share = shareOf(offset, from, to)
  const block = page.blocks[index]
  if (block && !share) block.element.scrollIntoView({ block: 'start' })
  else box.scrollTop = Math.max(0, Math.min(top + (bottom - top) * share, box.scrollHeight - box.clientHeight))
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
