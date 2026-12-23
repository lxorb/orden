import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { locate, placesIn, placesOf, type Piece, type Words } from '@orden/scan/search/find'

const from = (places: readonly { from: number }[]) => places.map((one) => one.from)
const text = 'The word, and the word again, and a wordy one.'
describe('every place a word appears', () => {
  test('is found however it was capitalised', () => {
    expect(from(placesOf(text, 'word'))).toEqual([4, 18, 36])
    expect(from(placesOf(text, 'WORD'))).toEqual([4, 18, 36])
    expect(from(placesOf(text, 'The'))).toEqual([0, 14])
  })
  test('includes one inside a longer word, which is what a find bar does', () => {
    expect(from(placesOf('a wordy word', 'word'))).toEqual([2, 8])
  })
  test('overlaps count, since each is a place a reader can be taken to', () => {
    expect(from(placesOf('aaaa', 'aa'))).toEqual([0, 1, 2])
  })
  test('is nothing at all for an empty query', () => {
    expect(placesOf(text, '')).toEqual([])
  })
  test('is nothing when the word is not there', () => {
    expect(placesOf(text, 'sentence')).toEqual([])
  })
  test('stays where the words are after a letter that lowercases into two', () => {
    expect(from(placesOf('İstanbul beta', 'beta'))).toEqual([9])
    expect(from(placesIn({ text: 'İİ beta İ beta', pieces: [] }, 'BETA'))).toEqual([3, 10])
  })
})
describe('a letter stored with its mark apart', () => {
  test('is found by the letter typed, over the whole of it', () => {
    expect(placesOf('fu\u0308r u\u0308ber', 'über')).toEqual([{ from: 5, to: 10 }])
    expect(placesOf('für über', 'u\u0308ber')).toEqual([{ from: 4, to: 8 }])
  })
})
describe('the same over a page read once', () => {
  test('answers what asking the text itself would', () => {
    const words: Words = { text, pieces: [] }
    expect(placesIn(words, 'WORD')).toEqual(placesOf(text, 'word'))
    expect(placesIn(words, '')).toEqual([])
  })
  test('folds the page once, however many letters are typed after it', () => {
    const words: Words = { text, pieces: [] }
    placesIn(words, 'wo')
    const first = words.read
    placesIn(words, 'wor')
    expect(first).toBeDefined()
    expect(words.read).toBe(first)
  })
})
const pieces = (...offsets: number[]): Piece[] => offsets.map((at) => ({ node: { at } as unknown as Text, at }))
describe('which piece of the page an offset falls in', () => {
  const parts = pieces(0, 10, 25, 40)
  test('the one that starts at or before it', () => {
    expect(locate(parts, 0)).toMatchObject({ into: 0, piece: { at: 0 } })
    expect(locate(parts, 9)).toMatchObject({ into: 9, piece: { at: 0 } })
    expect(locate(parts, 10)).toMatchObject({ into: 0, piece: { at: 10 } })
    expect(locate(parts, 24)).toMatchObject({ into: 14, piece: { at: 10 } })
    expect(locate(parts, 41)).toMatchObject({ into: 1, piece: { at: 40 } })
  })
  test('nothing, when the page has no words', () => {
    expect(locate([], 0)).toBeNull()
  })
  test('the first piece, for an offset before it - which nothing asks for', () => {
    expect(locate(pieces(5), 2)).toBeNull()
  })
})
describe('painting the places found', () => {
  class Highlight {
    readonly ranges: Range[]
    constructor(...ranges: Range[]) {
      this.ranges = ranges
    }
  }
  const highlights = new Map<string, Highlight>()
  vi.stubGlobal('CSS', { highlights })
  vi.stubGlobal('Highlight', Highlight)
  let paint: typeof import('./find').paint
  beforeEach(async () => {
    vi.resetModules()
    ;({ paint } = await import('./find'))
  })
  afterEach(() => highlights.clear())
  const range = (at: number) => ({ at }) as unknown as Range
  const painted = (name: string) => highlights.get(name)?.ranges ?? []
  test("one page's paint leaves another page's in place", () => {
    const left = {}
    const right = {}
    paint(left, 'orden-find', [range(1), range(2)])
    paint(right, 'orden-find', [range(3)])
    expect(painted('orden-find')).toEqual([range(1), range(2), range(3)])
    paint(right, 'orden-find', [])
    expect(painted('orden-find')).toEqual([range(1), range(2)])
    paint(left, 'orden-find', [])
    expect(highlights.has('orden-find')).toBe(false)
  })
  test('a page painting again replaces only its own', () => {
    const left = {}
    const right = {}
    paint(left, 'orden-find', [range(1)])
    paint(right, 'orden-find', [range(2)])
    paint(left, 'orden-find', [range(4)])
    expect(painted('orden-find')).toHaveLength(2)
    expect(painted('orden-find')).toEqual(expect.arrayContaining([range(2), range(4)]))
  })
})
