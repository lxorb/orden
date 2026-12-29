import { expect, test } from 'vitest'
import { foldedOf } from '@orden/scan/search/find'
import { type PageHit, PageHits, PageText, sideBySide } from './page-hits'

const PAGES = ['a word, a word', 'none', 'the word', 'word word word']
const hitsOn = (read: readonly string[]) =>
  new PageHits(
    PAGES.map((said, at) => ({
      page: `p${String(at)}`,
      count: read.includes(said) ? new PageText(foldedOf(said)).count('Word') : 0,
    })),
    ['card'],
  )

const across = (x: number, width: number) => ({ x, y: 7, width, height: 20 })
const down = (y: number, height: number) => ({ x: 7, y, width: 20, height })
test.each([
  ['across', across],
  ['down', down],
])('the words of a hit that run on %s the page are one box, and parts of it that stand apart are not', (_way, box) => {
  const words = [box(10, 40), box(50.4, 5), box(55, 50)]
  expect([sideBySide(words), sideBySide([...words].reverse())]).toEqual([[box(10, 95)], [box(10, 95)]])
  const parted = [box(200, 40), { ...across(10, 60), y: 400 }]
  const askew = [0, 30, 60].map((at) => ({ x: at, y: at, width: 30, height: 30 }))
  expect([sideBySide(parted), sideBySide(askew)]).toEqual([parted, askew])
})
test('each number leads to one hit and back, and a hit stays itself while the pages around it are read', () => {
  const some = hitsOn(PAGES.slice(2))
  const all = hitsOn(PAGES)
  expect([some.length, all.length]).toEqual([5, 7])
  expect(all.before(2)).toBe(2)
  for (let at = 0; at < all.length; at++) expect(all.indexOf(all.at(at) ?? '')).toBe(at)
  const picked = some.at(0) as PageHit
  expect(picked).toEqual({ page: 'p2', nth: 0 })
  expect(all.indexOf(picked)).toBe(2)
  expect([all.at(7), all.indexOf({ page: 'p1', nth: 0 }), all.indexOf('gone')]).toEqual([undefined, -1, -1])
})
