import { fold, sought } from '@orden/markdown/words'
import { composed, inWritten, type Range } from './composed'

export interface Piece {
  node: Text
  at: number
}
export interface Words {
  text: string
  pieces: Piece[]
  read?: Read
}
interface Read {
  folded: string
  inWritten: (place: Range) => Range
}
export const foldedOf = (text: string): string => fold(composed(text))
function readOf(text: string): Read {
  return { folded: foldedOf(text), inWritten: inWritten(text, composed(text)) }
}
function startsOf(folded: string, needle: string): number[] {
  const starts: number[] = []
  for (let at = folded.indexOf(needle); at !== -1; at = folded.indexOf(needle, at + 1)) starts.push(at)
  return starts
}
function scan(read: Read, query: string): Range[] {
  const needle = sought(query)
  return startsOf(read.folded, needle).map((at) => read.inWritten({ from: at, to: at + needle.length }))
}
export const countIn = (folded: string, query: string): number => (query ? startsOf(folded, sought(query)).length : 0)
export const placesOf = (text: string, query: string): Range[] => (query ? scan(readOf(text), query) : [])
export const placesIn = (words: Words, query: string): Range[] =>
  query ? scan((words.read ??= readOf(words.text)), query) : []
export function locate(pieces: readonly Piece[], offset: number): { piece: Piece; into: number } | null {
  let low = 0
  let high = pieces.length - 1
  let found: Piece | null = null
  while (low <= high) {
    const middle = (low + high) >> 1
    const piece = pieces[middle]
    if (!piece) break
    if (piece.at <= offset) {
      found = piece
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found ? { piece: found, into: offset - found.at } : null
}
