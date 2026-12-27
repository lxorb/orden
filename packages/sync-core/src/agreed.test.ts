import { expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { agreed, mergedOn } from './api'

const WORDS = ['alpha', 'beta', 'gamma', 'delta']
const ALL = Array.from({ length: 1 << WORDS.length }, (_, of) => WORDS.filter((_word, at) => (of >> at) & 1))

test('a word a file lacks is taken for deleted only where every text it may have held had it', () => {
  for (const one of ALL) {
    for (const other of ALL) {
      for (const file of ALL) {
        const texts = [file, one, other].map((words) => words.join(' ')) as [string, string, string]
        const gone = WORDS.filter((word) => !file.includes(word) && agreed(...texts).includes(word))
        const had = one.filter((word) => other.includes(word))
        expect(had, texts.join(' | ')).toEqual(expect.arrayContaining(gone))
        if (one === other) expect(agreed(...texts)).toBe(texts[1])
      }
    }
  }
})
test('a word another program deleted stays deleted, wherever a save that was refused had another word', () => {
  const lines = ['Buy00 milk01 and02', 'bread10', 'before20 noon21 today22']
  const base = `${lines.join('\n')}\n`
  const words = base.trim().split(/\s+/)
  const saves = words.flatMap((word) => [base.replace(word, `MINE ${word}`), base.replace(word, `${word} MINE`)])
  const files = [
    ...words.map((word) => base.replace(new RegExp(`${word} ?`), '')),
    ...lines.map((line) => base.replace(`${line}\n`, '')),
  ]
  const back = saves.flatMap((mine) =>
    files.flatMap((file) => {
      const now = mergedOn(agreed(file, base, mine), mine, file)
      const wrong = words.some((word) => now.includes(word) !== file.includes(word)) || now.split('MINE').length !== 2
      return wrong ? [[mine, file, now]] : []
    }),
  )
  expect(back).toEqual([])
})
test('a long file with many changes is read once for each text it may have held', () => {
  const text = (words: number, by: number) =>
    Array.from({ length: words }, (_, at) =>
      at % 67 === by ? `n${String(at)}` : `w${String((at * 7919) % 2003)}${at % 12 ? '' : '\n'}`,
    ).join(' ')
  const read = (words: number) => agreed(text(words, 1), text(words, -1), text(words, 2), text(words, 3))
  expect(growth(read, 1_500)).toBeLessThan(GROWS_AT_MOST)
})
