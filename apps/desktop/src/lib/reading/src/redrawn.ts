const MARK = /^line \d+$/
const MARKS = /<!--line \d+-->/g
const wordsOf = (one: ChildNode): string =>
  one instanceof Element
    ? one.outerHTML.replace(MARKS, '')
    : `${one.nodeType} ${one.nodeValue?.replace(MARK, '') ?? ''}`
function marksIn(one: ChildNode): Comment[] {
  const walk = document.createTreeWalker(one, NodeFilter.SHOW_COMMENT)
  const marks: Comment[] = one instanceof Comment ? [one] : []
  while (walk.nextNode()) marks.push(walk.currentNode as Comment)
  return marks.filter((mark) => MARK.test(mark.data))
}
function sameAtStart(some: readonly string[], others: readonly string[]): number {
  const at = some.findIndex((one, index) => one !== others[index])
  return at < 0 ? some.length : at
}
export interface Redrawn {
  words: readonly string[]
  going: readonly ChildNode[]
  done: () => void
}
export function redrawn(surface: HTMLElement, head: Element, last: readonly string[], html: string): Redrawn {
  const page = document.createElement('template')
  page.innerHTML = html
  const made = [...page.content.childNodes]
  const stands = [...surface.childNodes].filter((one) => one !== head)
  const was = stands.length === last.length ? last : []
  const words = made.map(wordsOf)
  const top = sameAtStart(was, words)
  const end = sameAtStart(was.slice(top).reverse(), words.slice(top).reverse())
  const rest = stands.length - end
  made.forEach((one, at) => {
    const fromEnd = made.length - at
    if (at >= top && fromEnd > end) return
    const marks = marksIn(one)
    const stand = stands[at < top ? at : stands.length - fromEnd]
    if (stand) for (const [nth, mark] of marksIn(stand).entries()) mark.data = marks[nth]?.data ?? mark.data
    one.remove()
  })
  const start = document.createComment('')
  surface.insertBefore(start, stands[rest] ?? null)
  start.after(page.content)
  const going = stands.slice(top, rest)
  return {
    words,
    going,
    done() {
      for (const one of going) if (start.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_PRECEDING) one.remove()
      start.remove()
    },
  }
}
