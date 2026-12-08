import { expect, test } from 'vitest'
import { type Around, filesOf, pictureAt } from '../src/sync-server-blog/src/around'

const file = (path: string, letter: string) => ({ path, hash: letter.repeat(64), size: 1, type: 'image/png' })
const files = filesOf([
  file('Bilder/Inbox/cat.png', 'a'),
  file('Bilder/same.png', 'b'),
  file('Reise/Tag/same.png', 'c'),
  file('Bilder/\u00dcbersicht.png'.normalize('NFD'), 'd'),
])
const around = { files } as Partial<Around> as Around
test.each([
  ['cat.png', 'a'],
  ['![[cat.png|300]]', 'a'],
  ['Inbox/cat.png', 'a'],
  ['../../Bilder/Inbox/cat.png', 'a'],
  ['same.png', 'c'],
  ['../../Bilder/same.png', 'b'],
  ['\u00dcbersicht.png', 'd'],
])('a published note in a folder shows the picture %s names', (said, letter) => {
  expect(pictureAt(around, said, 'Reise/Tag/eins.md')).toBe(`/i/${letter.repeat(64)}.png`)
})
test('a picture nobody keeps has no address', () => {
  expect(pictureAt(around, '../gone.png', 'Reise/Tag/eins.md')).toBeUndefined()
})
