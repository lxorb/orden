import { expect, test } from 'vitest'
import { renderMarkdown } from '@orden/markdown'
import { encodeTarget } from '@orden/markdown/links'
import { type Around, filesOf, pictureAt, resolvers } from '../src/sync-server-blog/src/around'

const file = (path: string, letter: string) => ({ path, hash: letter.repeat(64), size: 1, type: 'image/png' })
const files = filesOf([
  file('Bilder/Inbox/cat.png', 'a'),
  file('Bilder/same.png', 'b'),
  file('Reise/Tag/same.png', 'c'),
  file('Bilder/\u00dcbersicht.png'.normalize('NFD'), 'd'),
  file('Bilder/50% x.png', 'e'),
  file('Bilder/100%25.png', 'f'),
  file('Bilder/a#b.png', '1'),
  file('Bilder/a?b.png', '2'),
  file('Bilder/sun \u{1f31e}.png', '3'),
  file('Bilder/30%.png', '4'),
  file('Bilder/30%25.png', '5'),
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
test.each([
  ['50% x.png', 'e'],
  ['100%25.png', 'f'],
  ['a#b.png', '1'],
  ['a?b.png', '2'],
  ['sun \u{1f31e}.png', '3'],
  ['30%.png', '4'],
  ['30%25.png', '5'],
])('a published note shows %s, linked by its name or by an address', (name, letter) => {
  const { resolvePicture } = resolvers(around, 'Reise/Tag/eins.md')
  const shown = `/i/${letter.repeat(64)}.png`
  expect(resolvePicture(name, true)).toBe(shown)
  expect(resolvePicture(encodeTarget(name), false)).toBe(shown)
  expect(resolvePicture(encodeTarget(`../../Bilder/${name}`), false)).toBe(shown)
  const html = renderMarkdown(`![](${encodeTarget(name)})`, { escapeHtml: true, resolvePicture })
  expect(html).toContain(`src="${shown}"`)
})
