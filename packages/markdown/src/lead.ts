export interface Lead {
  quotes: number
  quote: number
  indent: number
  marker: string
  item: number
  words: number
}
const QUOTE = /[ \t]*>[ \t]?/y
const ITEM = /^([ \t]*)(?:([-*+]|\d{1,9}[.)])([ \t]+|$)(?:\[[ xX]\][ \t]+)?)?/
const HOLDERS = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)(?:\[[ xX]\][ \t]+)?))*[ \t]*/
export function quoteEnd(text: string): number
export function quoteEnd(text: string, quotes: number): number | null
export function quoteEnd(text: string, quotes = Infinity): number | null {
  let at = 0
  for (let left = quotes; left > 0; left--) {
    QUOTE.lastIndex = at
    if (!QUOTE.test(text)) return quotes === Infinity ? at : null
    at = QUOTE.lastIndex
  }
  return at
}
export const quoteOf = (text: string): string => text.slice(0, quoteEnd(text)).trimEnd()
export const quotesIn = (quote: string): number => quote.split('>').length - 1
export function leadOf(text: string, quote = quoteEnd(text)): Lead {
  const [whole = '', space = '', marker = '', gap = ''] = ITEM.exec(text.slice(quote)) ?? []
  const indent = quote + space.length
  const item = indent + marker.length + gap.length
  return { quotes: quotesIn(text.slice(0, quote)), quote, indent, marker, item, words: quote + whole.length }
}
export function underOf(holders: string): string {
  const { indent, marker, item, words } = leadOf(holders)
  const own = holders.slice(0, indent)
  if (!marker) return own
  return own + ' '.repeat(marker.length) + holders.slice(indent + marker.length, item) + underOf(holders.slice(words))
}
const CALLOUT = /^\[![^[\]\s]+\][+-]?[ \t]*/
export const calloutEnd = (words: string): number => CALLOUT.exec(words)?.[0].length ?? 0
export const isItem = (text: string): boolean => /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(text)
export const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])[ \t]/
export const isNumbered = ({ marker }: Lead): boolean => /^\d/.test(marker)
export const isHeading = (text: string): boolean => /^ {0,3}#{1,6}(?:[ \t]|\r?$)/.test(text)
export const headingMark = (text: string): string => /^ {0,3}#{1,6}[ \t]+/.exec(text)?.[0] ?? ''
export const HEADING_LINE = /^ {0,3}#{1,6}((?:[ \t][^\n]*?)?)\r?$/
export const holdersEnd = (text: string): number => HOLDERS.exec(text)?.[0].length ?? 0
export function bareOf(text: string): string {
  const held = text.slice(holdersEnd(text))
  return held.slice(headingMark(held).length)
}
export function columnOf(text: string): number {
  let column = 0
  for (const character of text) column += character === '\t' ? 4 - (column % 4) : 1
  return column
}
export const indentOf = (text: string): number => columnOf(/^[ \t]*/.exec(text)?.[0] ?? '')
export function offsetAt(text: string, column: number): number {
  let at = 0
  while (/[ \t]/.test(text.charAt(at)) && columnOf(text.slice(0, at)) < column) at++
  return at
}
