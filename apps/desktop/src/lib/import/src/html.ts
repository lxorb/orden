export const pageOf = (html: string): HTMLElement => new DOMParser().parseFromString(html, 'text/html').body
const spaced = (node: Node): string =>
  node.nodeType === 3 ? (node.nodeValue ?? '') : [...node.childNodes].map(spaced).join(' ')
export const wordsIn = (node: Node | null): string => (node ? spaced(node).replace(/\s+/g, ' ').trim() : '')
