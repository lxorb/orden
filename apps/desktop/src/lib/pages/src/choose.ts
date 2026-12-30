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
const WORDS = new Intl.Segmenter(undefined, { granularity: 'word' })
const LINES = '.words.live > div'
const ALIKE = 0.1
const lineOf = (node: Node) => node.parentElement?.closest<HTMLElement>(LINES) ?? undefined
const turnOf = (line: HTMLElement): number => Number.parseFloat(line.style.rotate) || 0
const alike = (one: number, other: number): boolean => Math.abs(Math.sin((one - other) / 2)) < ALIKE / 2
function least<One>(all: readonly One[], far: (one: One) => number): One | null {
  let [best = null] = all
  for (const one of all) if (best && far(one) < far(best)) best = one
  return best
}
function textsIn(line: Element | undefined): Text[] {
  const spans = [...(line?.querySelectorAll('span') ?? [])]
  return spans.flatMap(({ firstChild }) => (firstChild instanceof Text ? [firstChild] : []))
}
function placed(line: HTMLElement, x: number, y: number) {
  const turn = turnOf(line)
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const { left, right, top, bottom, width, height } = line.getBoundingClientRect()
  const { offsetWidth, offsetHeight } = line
  const scale = (width + height) / (offsetWidth + offsetHeight) / (Math.abs(cos) + Math.abs(sin))
  const [half, tall] = [(offsetWidth * scale) / 2, offsetHeight * scale]
  const [over, below] = [(left + right) / 2 - x, (top + bottom) / 2 - y]
  const middle = over * cos + below * sin
  const across = Math.max(Math.abs(middle) - half, 0)
  const down = Math.max(Math.abs(below * cos - over * sin) - tall / 2, 0)
  return { line, turn, tall, from: middle - half, to: middle + half, across, down }
}
function lineAt(root: Element, x: number, y: number, along?: HTMLElement): HTMLElement | null {
  const lines = [...root.querySelectorAll<HTMLElement>(LINES)]
    .filter((line) => !along || alike(turnOf(line), turnOf(along)))
    .map((line) => placed(line, x, y))
  const under = lines.filter(({ across, down }) => !across && !down)
  const near = least(under, ({ tall }) => tall) ?? least(lines, ({ across, down }) => Math.hypot(across, down))
  if (!near) return null
  const beside = lines.filter(
    ({ turn, from, to, down }) => !down && alike(turn, near.turn) && from < near.to && to > near.from,
  )
  return (least(beside, ({ across }) => across) ?? near).line
}
function letterAt(root: Element, x: number, y: number, along?: HTMLElement): Letter | null {
  const line = lineAt(root, x, y, along)
  if (!line) return null
  const turn = turnOf(line)
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const range = line.ownerDocument.createRange()
  const letters: (Letter & { far: number })[] = []
  for (const node of textsIn(line)) {
    const leftward = node.parentElement?.dir === 'rtl'
    for (const { 0: letter, index: from } of node.data.matchAll(LETTERS)) {
      const to = from + letter.length
      range.setStart(node, from)
      range.setEnd(node, to)
      const { left, right, top, bottom } = range.getBoundingClientRect()
      const past = (x - (left + right) / 2) * cos + (y - (top + bottom) / 2) * sin
      letters.push({ node, from, to, after: past > 0 !== leftward, far: Math.abs(past) })
    }
  }
  return least(letters, ({ far }) => far)
}
const stay = (at: Caret): Chosen => ({ from: at, to: at })
function wordAround({ node, from, after }: Letter): Chosen {
  const letters = textsIn(lineOf(node)).flatMap((one) =>
    Array.from({ length: one.length }, (_letter, at) => ({ node: one, at })),
  )
  const words = WORDS.segment(letters.map((one) => one.node.data.charAt(one.at)).join(''))
  const under = words.containing(letters.findIndex((one) => one.node === node && one.at === from))
  const blank = under && !under.segment.trim()
  const beside = blank ? words.containing(under.index + (after ? under.segment.length : -1)) : under
  const { index = 0, segment = '' } = beside ?? under ?? {}
  const [first, last] = [letters[index], letters[index + segment.length - 1]]
  if (!first || !last) return stay({ node, offset: from })
  return { from: { node: first.node, offset: first.at }, to: { node: last.node, offset: last.at + 1 } }
}
function lineAround({ node }: Letter): Chosen {
  const nodes = textsIn(lineOf(node))
  const [first, last] = [nodes[0] ?? node, nodes.at(-1) ?? node]
  return { from: { node: first, offset: 0 }, to: { node: last, offset: last.length } }
}
const GRAINS: Record<Grain, (letter: Letter) => Chosen> = {
  caret: ({ node, from, to, after }) => stay({ node, offset: after ? to : from }),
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
    this.#held =
      on && anchorNode instanceof Text && root.contains(anchorNode) && lineOf(anchorNode)
        ? stay({ node: anchorNode, offset: anchorOffset })
        : letter && GRAINS[first](letter)
    this.#grain = then
    this.to(root, x, y)
  }
  to(root: Element, x: number, y: number): void {
    const held = this.#held
    if (!held?.from.node.isConnected) return
    const letter = letterAt(root, x, y, lineOf(held.from.node))
    if (!letter) return
    const at = GRAINS[this.#grain](letter)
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
