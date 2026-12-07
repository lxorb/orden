export const FRESH = 'fresh-words'
export const FADE = 360
const HTML = 'http://www.w3.org/1999/xhtml'

function isElement(node: Node): node is Element {
  return node.nodeType === 1
}
function isText(node: Node): node is Text {
  return node.nodeType === 3
}
function isFresh(node: Node | null): node is HTMLSpanElement {
  return !!node && isElement(node) && node.tagName === 'SPAN' && node.classList.contains(FRESH)
}
function sameShell(mine: Node, theirs: Node): boolean {
  if (!isElement(mine) || !isElement(theirs) || mine.tagName !== theirs.tagName) return false
  if (mine.attributes.length !== theirs.attributes.length) return false
  for (const one of mine.attributes) {
    if (theirs.getAttribute(one.name) !== one.value) return false
  }
  return true
}
function deepestLast(node: Node): Node {
  let last = node
  while (last.lastChild) last = last.lastChild
  return last
}
function endsAlike(mine: Node, theirs: Node): boolean {
  return deepestLast(mine).isEqualNode(deepestLast(theirs))
}
function settle(span: HTMLSpanElement): void {
  const parent = span.parentNode
  if (!parent) return
  const text = span.textContent
  const before = span.previousSibling
  if (before && isText(before)) {
    before.appendData(text)
    span.remove()
  } else parent.replaceChild(span.ownerDocument.createTextNode(text), span)
}
function freshly(text: string, made: HTMLSpanElement[], doc: Document): HTMLSpanElement {
  const span = doc.createElement('span')
  span.className = FRESH
  span.textContent = text
  made.push(span)
  return span
}
function wrapTexts(node: Node, made: HTMLSpanElement[]): void {
  if (isText(node)) {
    const parent = node.parentNode
    if (!parent || !node.data.trim() || (isElement(parent) && parent.namespaceURI !== HTML)) return
    parent.replaceChild(freshly(node.data, made, node.ownerDocument), node)
    return
  }
  if (isElement(node) && (node.namespaceURI !== HTML || node.classList.contains('katex'))) return
  for (const child of [...node.childNodes]) wrapTexts(child, made)
}
function runOf(mine: ChildNode): ChildNode[] | null {
  if (!isText(mine) && !isFresh(mine)) return null
  const run: ChildNode[] = [mine]
  let next = mine.nextSibling
  while (isFresh(next)) {
    run.push(next)
    next = next.nextSibling
  }
  return run
}
function patchChildren(old: Node, fresh: Node, made: HTMLSpanElement[] | null): void {
  let mine = old.firstChild
  let theirs = fresh.firstChild
  while (mine && theirs) {
    const next = theirs.nextSibling
    const run = runOf(mine)
    if (run) {
      const after = run.at(-1)?.nextSibling ?? null
      const said = run.map((one) => one.textContent).join('')
      if (isText(theirs) && theirs.data === said) {
        mine = after
      } else if (made && isText(theirs) && theirs.data.startsWith(said)) {
        old.insertBefore(freshly(theirs.data.slice(said.length), made, theirs.ownerDocument), after)
        mine = after
      } else {
        for (const one of run.slice(1)) one.remove()
        old.replaceChild(theirs, mine)
        mine = after
      }
      theirs = next
      continue
    }
    if (!sameShell(mine, theirs)) {
      if (!mine.isEqualNode(theirs)) {
        old.replaceChild(theirs, mine)
        mine = theirs
      }
    } else if (!endsAlike(mine, theirs) || !mine.isEqualNode(theirs)) {
      patchChildren(mine, theirs, made)
    }
    mine = mine.nextSibling
    theirs = next
  }
  while (mine) {
    const next: ChildNode | null = mine.nextSibling
    mine.remove()
    mine = next
  }
  while (theirs) {
    const next: ChildNode | null = theirs.nextSibling
    old.appendChild(theirs)
    if (made) wrapTexts(theirs, made)
    theirs = next
  }
}
export function patchHtml(host: Element, html: string, fade = 0): void {
  const fresh = host.ownerDocument.createElement('template')
  fresh.innerHTML = html
  const made: HTMLSpanElement[] | null = fade > 0 ? [] : null
  patchChildren(host, fresh.content, made)
  if (made?.length) setTimeout(() => made.forEach(settle), fade)
}
