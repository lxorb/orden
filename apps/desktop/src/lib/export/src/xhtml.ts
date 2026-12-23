const ILLEGAL = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu
export const legalXml = (text: string): string => text.replace(/[\v\f]/g, ' ').replace(ILLEGAL, '')
const NAME = /^[a-z_][\w.-]*$/i
const ALIGNMENTS = new Set(['left', 'center', 'right', 'justify'])
function named(element: Element): void {
  if (!NAME.test(element.localName)) {
    element.replaceWith(...element.childNodes)
    return
  }
  for (const one of [...element.attributes]) {
    if (one.namespaceURI === null && (one.name === 'xmlns' || !NAME.test(one.name))) element.removeAttributeNode(one)
  }
}
export function wellFormed(html: string): Document {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const nodes = page.createNodeIterator(page, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT)
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    if (node instanceof Element) named(node)
    else node.parentNode?.removeChild(node)
  }
  for (const element of page.querySelectorAll('template')) element.remove()
  const labels = [...page.getElementsByTagName('foreignObject')].flatMap((one) => [...one.querySelectorAll('p')])
  for (const element of labels) {
    const span = page.createElement('span')
    for (const { name, value } of element.attributes) span.setAttribute(name, value)
    span.append(...element.childNodes)
    element.replaceWith(span)
  }
  for (const element of page.querySelectorAll('[align]')) {
    const side = element.getAttribute('align')?.toLowerCase() ?? ''
    if (!ALIGNMENTS.has(side)) continue
    element.removeAttribute('align')
    element.setAttribute('style', [`text-align: ${side}`, element.getAttribute('style')].filter(Boolean).join('; '))
  }
  return page
}
export const written = (node: Node): string => legalXml(new XMLSerializer().serializeToString(node))
