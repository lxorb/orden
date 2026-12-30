import { lineDiff } from '@orden/markdown/line-diff'

type Change = 'added' | 'removed'
const WORDS = /\s*\S+|\s+$/g
const CODE = /\n|[^\S\n]*\S+|[^\S\n]+/g
const PLACES = /<!--line \d+-->| id="[^"]*"| href="#[^"]*"|orden-export-\d+/g
const WHOLE = '[data-tex], [data-file], [data-base-code], svg'
const CELL = 'th, td'
const INLINE =
  'a, abbr, b, br, code, del, em, i, img, input, ins, kbd, mark, q, s, small, span, strong, sub, sup, svg, u'
const NEAR = 30
const ALIKE = 0.4
interface Piece {
  space: Text | null
  node: ChildNode
  says: string
}
function piecesOf(parent: ParentNode): Piece[] {
  const code = parent instanceof Element && parent.closest('pre') !== null
  for (const one of [...parent.childNodes])
    if (one instanceof Text) one.replaceWith(...(one.data.match(code ? CODE : WORDS) ?? []))
  const pieces: Piece[] = []
  let space: Text | null = null
  for (const node of parent.childNodes) {
    if (node instanceof Text && !code && !node.data.trim()) space = node
    else if (node instanceof Element) pieces.push({ space, node, says: node.outerHTML.replace(PLACES, '') })
    else if (node instanceof Text) pieces.push({ space, node, says: code ? node.data : node.data.trim() })
    else continue
    if (node !== space) space = null
  }
  return pieces
}
const wordsOf = (one: Element): string[] => one.textContent.match(/\S+/g) ?? []
const sizeOf = (words: readonly string[]): number => words.join('').length
function alike(was: Element, is: Element): boolean {
  const [old, now] = [wordsOf(was), wordsOf(is)]
  const known = new Set(old)
  const kept = sizeOf(now.filter((word) => known.has(word)))
  return kept > 0 && kept >= ALIKE * Math.min(sizeOf(old), sizeOf(now))
}
const ticked = (one: Element): boolean => one.querySelector(':scope > input[checked]') !== null
const samePart = (was: ChildNode, is: ChildNode): boolean =>
  was instanceof Element &&
  is instanceof Element &&
  was.tagName === is.tagName &&
  !is.matches(WHOLE) &&
  ticked(was) === ticked(is) &&
  (is.matches(CELL) || alike(was, is))
function mark(one: ChildNode, change: Change): ChildNode {
  if (one instanceof Element && !one.matches(INLINE)) {
    one.classList.add(`orden-${change}`)
    return one
  }
  const tag = change === 'added' ? 'ins' : 'del'
  const beside = one.previousSibling
  if (beside instanceof Element && beside.matches(`${tag}.orden-${change}`)) {
    beside.append(one)
    return beside
  }
  const word = one instanceof Text ? one.splitText(Math.max(0, one.data.search(/\S/))) : one
  const around = document.createElement(tag)
  around.className = `orden-${change}`
  word.replaceWith(around)
  around.append(word)
  return around
}
function markIn(was: ParentNode, is: ParentNode): boolean {
  const [old, now] = [piecesOf(was), piecesOf(is)]
  const said = (pieces: readonly Piece[]) => pieces.map((one) => JSON.stringify(one.says)).join('\n')
  let last: ChildNode | null = null
  let gone: Piece[] = []
  let come: ChildNode[] = []
  let changed = false
  const settle = () => {
    let fresh: ChildNode[] = []
    const write = (removed: readonly Piece[]) => {
      for (const { space, node } of removed) {
        const both = [...(space ? [space] : []), node]
        if (last) last.after(...both)
        else is.prepend(...both)
        last = mark(node, 'removed')
      }
      for (const one of fresh) last = mark(one, 'added')
      fresh = []
    }
    for (const one of come) {
      const at = gone.slice(0, NEAR).findIndex(({ node }) => samePart(node, one))
      const twin = gone[at]
      if (!twin) {
        fresh.push(one)
        continue
      }
      write(gone.splice(0, at + 1).slice(0, -1))
      if (markIn(twin.node as Element, one as Element) || (one as Element).matches(CELL)) last = one
      else {
        fresh = [one]
        write([twin])
      }
    }
    write(gone)
    gone = []
    come = []
  }
  for (const { change, before = 0, after = 0 } of lineDiff(said(old), said(now))) {
    const [was, is] = [old[before - 1], now[after - 1]?.node]
    if (change !== 'same') changed = true
    if (change === 'removed' && was) gone.push(was)
    else if (change === 'added' && is) come.push(is)
    else if (is) {
      settle()
      last = is
    }
  }
  settle()
  return changed
}
export function markChanges(was: DocumentFragment, is: DocumentFragment): void {
  for (const one of was.querySelectorAll('[id]')) if (!one.closest('svg')) one.removeAttribute('id')
  const cover = was.firstElementChild
  if (cover?.matches('.orden-cover') && cover.outerHTML !== is.firstElementChild?.outerHTML) cover.remove()
  markIn(was, is)
  is.normalize()
}
