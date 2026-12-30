interface Caret {
  node: Text
  offset: number
}
interface Chosen {
  from: Caret
  to: Caret
}
export type Grain = 'caret' | 'word' | 'line'
interface Letter {
  node: Text
  from: number
  to: number
  after: boolean
}
const LETTERS = /\P{M}\p{M}*/gu
const LINES = '.words.live > div'
const outside = (low: number, high: number, at: number): number => Math.max(low - at, at - high, 0)
function least<One>(all: readonly One[], far: (one: One) => number): One | null {
  let [best = null] = all
  for (const one of all) if (best && far(one) < far(best)) best = one
  return best
}
function* textsIn(line: Element): Generator<{ node: Text; span: HTMLElement }> {
  for (const span of line.querySelectorAll<HTMLElement>('span')) {
    if (span.firstChild instanceof Text) yield { node: span.firstChild, span }
  }
}
function lineAt(root: Element, x: number, y: number): Element | null {
  const lines = [...root.querySelectorAll(LINES)].map((line) => {
    const turned = line.querySelector(':scope > [style*="rotate"]')
    const { left, right, top, bottom } = (turned ?? line).getBoundingClientRect()
    return { line, left, right, across: outside(left, right, x), down: outside(top, bottom, y) }
  })
  const near = least(lines, ({ across, down }) => Math.hypot(across, down))
  if (!near) return null
  const beside = lines.filter(({ left, right, down }) => !down && left < near.right && right > near.left)
  return (least(beside, ({ across }) => across) ?? near).line
}
function letterAt(root: Element, x: number, y: number): Letter | null {
  const line = lineAt(root, x, y)
  if (!line) return null
  const range = line.ownerDocument.createRange()
  const letters: (Letter & { far: number })[] = []
  for (const { node, span } of textsIn(line)) {
    const turn = Number.parseFloat(span.style.rotate) || 0
    for (const { 0: letter, index: from } of node.data.matchAll(LETTERS)) {
      const to = from + letter.length
      range.setStart(node, from)
      range.setEnd(node, to)
      const { left, right, top, bottom } = range.getBoundingClientRect()
      const past = (x - (left + right) / 2) * Math.cos(turn) + (y - (top + bottom) / 2) * Math.sin(turn)
      letters.push({ node, from, to, after: past > 0 !== (span.dir === 'rtl'), far: Math.abs(past) })
    }
  }
  return least(letters, ({ far }) => far)
}
function wordAround({ node, offset }: Caret): Chosen {
  const text = node.data
  let from = offset
  let to = offset
  while (from > 0 && !/\s/.test(text.charAt(from - 1))) from--
  while (to < text.length && !/\s/.test(text.charAt(to))) to++
  return { from: { node, offset: from }, to: { node, offset: to } }
}
function lineAround(at: Caret): Chosen {
  const line = at.node.parentElement?.closest(LINES)
  const nodes = line ? [...textsIn(line)].map(({ node }) => node) : []
  const [first, last] = [nodes[0] ?? at.node, nodes.at(-1) ?? at.node]
  return { from: { node: first, offset: 0 }, to: { node: last, offset: last.length } }
}
const GRAINS: Record<Grain, (at: Caret) => Chosen> = {
  caret: (at) => ({ from: at, to: at }),
  word: wordAround,
  line: lineAround,
}
function before(one: Caret, other: Caret): boolean {
  const range = one.node.ownerDocument.createRange()
  range.setStart(other.node, other.offset)
  return range.comparePoint(one.node, one.offset) < 0
}
export class Choosing {
  #held: Chosen | null = null
  #grain: Grain = 'caret'
  press(root: Element, x: number, y: number, how: { first?: Grain; then?: Grain; on?: boolean } = {}): void {
    const { first = 'caret', then = 'caret', on = false } = how
    const letter = letterAt(root, x, y)
    const selection = root.ownerDocument.getSelection()
    const { anchorNode, anchorOffset = 0 } = selection ?? {}
    const from =
      on && anchorNode instanceof Text && root.contains(anchorNode) && anchorNode.parentElement?.closest(LINES)
        ? { node: anchorNode, offset: anchorOffset }
        : letter && { node: letter.node, offset: letter.after ? letter.to : letter.from }
    this.#held = from && GRAINS[first](from)
    this.#grain = then
    this.to(root, x, y)
  }
  to(root: Element, x: number, y: number): void {
    const held = this.#held
    if (!held?.from.node.isConnected || !held.to.node.isConnected) return
    const letter = letterAt(root, x, y)
    if (!letter) return
    const at = GRAINS[this.#grain]({ node: letter.node, offset: letter.after ? letter.to : letter.from })
    const [base, extent] = before(at.from, held.from)
      ? [held.to, at.from]
      : before(held.to, at.to)
        ? [held.from, at.to]
        : [held.from, held.to]
    root.ownerDocument.getSelection()?.setBaseAndExtent(base.node, base.offset, extent.node, extent.offset)
  }
  get page(): string | undefined {
    return this.#held?.from.node.parentElement?.closest<HTMLElement>('.sheet')?.dataset.page
  }
  leave(): void {
    this.#held = null
  }
}
export function chosenAt(root: Element, x: number, y: number): boolean {
  const selection = choiceIn(root)
  const letter = selection && letterAt(root, x, y)
  if (!letter) return false
  const range = selection.getRangeAt(0)
  return range.isPointInRange(letter.node, letter.from) && range.isPointInRange(letter.node, letter.to)
}
function choiceIn(root: Element | undefined): Selection | null {
  const selection = root?.ownerDocument.getSelection()
  if (!root || !selection || selection.isCollapsed) return null
  const anchor = selection.anchorNode
  const layer = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('.words')
  return layer && root.contains(layer) ? selection : null
}
export const chosenIn = (root: Element | undefined): string => choiceIn(root)?.toString() ?? ''
export const letGo = (root: Element | undefined): void => choiceIn(root)?.removeAllRanges()
