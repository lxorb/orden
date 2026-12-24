import type { Branded } from './ids'

export const unixLines = (text: string): string => (text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text)
export interface WholeText {
  text: string
  rev: Branded<string, 'Rev'>
}
export function wholeText(text: string): WholeText {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return { text, rev: (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) as WholeText['rev'] }
}
export const unreadWords = (path: string, reading: string): string =>
  `${path} holds words this call has not read: ${reading}, then send its rev as if_rev`
