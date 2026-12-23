import { expect, test } from 'vitest'
import { encodeTarget, findLinks } from '@orden/markdown/links'

test('a path written into a link reads back as the same path, blanks and marks and all', () => {
  for (const name of [
    'a\u00a0b.pdf',
    'Shot 9.41\u202fAM.png',
    'tab\there.pdf',
    'a b.pdf',
    'a\\_b.pdf',
    'what?.pdf',
    '<x>.pdf',
    '50%.pdf',
  ]) {
    const text = `[p](${encodeTarget(name)})`
    expect(
      findLinks(text).map((link) => link.target),
      name,
    ).toEqual([name])
  }
  expect(encodeTarget('Café.md')).toBe('Café.md')
})
