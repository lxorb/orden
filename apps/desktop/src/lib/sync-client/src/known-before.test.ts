import { expect, test } from 'vitest'
import { agreed } from './ingest'

const WORDS = ['alpha', 'beta', 'gamma', 'delta']
const ALL = Array.from({ length: 1 << WORDS.length }, (_, of) => WORDS.filter((_word, at) => (of >> at) & 1))

test('a word a file lacks is taken for deleted only where every text it may have held had it', () => {
  for (const one of ALL) {
    for (const other of ALL) {
      for (const file of ALL) {
        const texts = [one, other, file].map((words) => words.join(' ')) as [string, string, string]
        const gone = WORDS.filter((word) => !file.includes(word) && agreed(...texts).includes(word))
        const had = one.filter((word) => other.includes(word))
        expect(had, texts.join(' | ')).toEqual(expect.arrayContaining(gone))
        if (one === other) expect(agreed(...texts)).toBe(texts[0])
      }
    }
  }
})
