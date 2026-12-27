import { leadOf, type Spot } from '@orden/editor'
import { lineStarts } from '@orden/scan/search/lines'

const MARK = /^line (\d+)$/
const TOP: Spot = { line: -1, lift: -Infinity }
interface Part {
  element: Element
  line: number
}
interface Block extends Part {
  from: number
  inside: Part[]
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
  const marks = document.createTreeWalker(element, NodeFilter.SHOW_COMMENT)
  while (marks.nextNode()) {
    const mark = marks.currentNode as Comment
    const line = Number(MARK.exec(mark.data)?.[1] ?? NaN)
    const own = mark.parentNode === element
    const next = !own && mark.nextSibling instanceof Text ? mark.parentElement : mark.nextElementSibling
    if (!next || !(line >= 0)) continue
    if (own) blocks.push({ element: next, line, from: starts[line] ?? text.length, inside: [] })
    else blocks.at(-1)?.inside.push({ element: next, line })
  }
  return { element, text, starts, blocks }
}
const topOf = (one: Element): number => one.getBoundingClientRect().top
const wordsOf = (page: Page, { element }: Part): number => topOf(element) + leadOf(element, page.element)
const headIn = (page: Page): DOMRect | undefined =>
  page.element.querySelector(':scope > .orden-note-head')?.getBoundingClientRect()
function lastOf<One extends Part>(parts: readonly One[], passed: (part: One) => boolean): number {
  let low = -1
  let high = parts.length
  while (high - low > 1) {
    const middle = (low + high) >> 1
    const part = parts[middle]
    if (part && passed(part)) low = middle
    else high = middle
  }
  return low
}
function partOf(block: Block, passed: (part: Part) => boolean): Part {
  let at = lastOf(block.inside, passed)
  while (block.inside[at]?.element.closest('details:not([open])')) at--
  return block.inside[at] ?? block
}
export function spotIn(box: HTMLElement, page: Page): Spot {
  if (box.scrollTop <= 0) return TOP
  const edge = topOf(box)
  const head = headIn(page)
  if (head && head.bottom > edge) return { line: -1, lift: edge - head.top }
  const above = (one: Part) => topOf(one.element) <= edge
  const at = lastOf(page.blocks, above)
  const block = page.blocks[at]
  const passed = block && block.element.getBoundingClientRect().bottom <= edge ? page.blocks[at + 1] : undefined
  const shown = passed ?? block
  if (!shown) return head ? { line: -1, lift: edge - head.top } : TOP
  const part = partOf(shown, above)
  return { line: part.line, lift: edge - wordsOf(page, part) }
}
export function showSpot(box: HTMLElement, page: Page, spot: Spot): void {
  const upTo = (one: Part) => one.line <= spot.line
  const block = page.blocks[lastOf(page.blocks, upTo)]
  if (block?.element instanceof HTMLElement) block.element.style.contentVisibility = 'visible'
  const top = block ? wordsOf(page, partOf(block, upTo)) : headIn(page)?.top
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
  const index = lastOf(page.blocks, (one) => topOf(one.element) <= edge)
  const { top, bottom, from, to } = stretchOf(box, page, index)
  return Math.round(from + shareOf(box.scrollTop, top, bottom) * (to - from))
}
export function showOffset(box: HTMLElement, page: Page, offset: number): void {
  if (offset <= 0) {
    box.scrollTop = 0
    return
  }
  const index = lastOf(page.blocks, (one) => one.from <= offset)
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
