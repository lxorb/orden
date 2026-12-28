import { expect, test } from 'vitest'
import { marked, plain, wordParts } from './marked'

test('a changed sentence marks only the words that changed', () => {
  expect(wordParts('Check-in after three.', 'Check-in after three, not before.')).toEqual([
    { change: 'same', text: 'Check-in after ' },
    { change: 'removed', text: 'three.' },
    { change: 'added', text: 'three, not before.' },
  ])
})
test('the picked version reads as a page, with its changes marked in place', () => {
  const was = '# Trip\n\nA flat in Alfama.\n\n- Thursday: Baixa\r\n'
  const is = '# Trip to Lisbon\n\nA flat in Alfama.\n\n- Thursday: Baixa\n- Friday: Belém\n'
  const blocks = marked(was, is)
  expect(blocks.map((one) => one.shape)).toEqual(['heading', 'gap', 'text', 'gap', 'item', 'item', 'gap'])
  expect(blocks[0]?.parts).toEqual([
    { change: 'same', text: 'Trip' },
    { change: 'added', text: ' to Lisbon' },
  ])
  expect(blocks[5]?.parts).toEqual([{ change: 'added', text: 'Friday: Belém' }])
})
test('a version with nothing before it shows without marks', () => {
  expect(
    marked(null, 'one\ntwo')
      .flatMap((one) => one.parts)
      .every((part) => part.change === 'same'),
  ).toBe(true)
})
test('markup reads as its words', () => {
  expect(plain('**Bold** and [[Note|alias]], [[Other]] and [a link](https://x.y) `code`')).toBe(
    'Bold and alias, Other and a link code',
  )
})
test('lines inside a code fence stay code even when they look like headings', () => {
  expect(marked(null, '```\n# not a heading\n```').map((one) => one.shape)).toEqual(['code', 'code', 'code'])
})
test('a line rewritten from scratch shows as the old line struck and the new one added, not a word salad', () => {
  const blocks = marked('# Lisbon trip\n', '# Trip to Lisbon\n')
  expect(blocks.slice(0, 2).map((one) => one.parts)).toEqual([
    [{ change: 'removed', text: 'Lisbon trip' }],
    [{ change: 'added', text: 'Trip to Lisbon' }],
  ])
})
