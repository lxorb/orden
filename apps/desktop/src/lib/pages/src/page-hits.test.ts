import { expect, test } from 'vitest'
import { foldedOf } from '@orden/scan/search/find'
import { type PageHit, PageHits, PageText } from './page-hits'

const PAGES = ['a word, a word', 'none', 'the word', 'word word word']
const hitsOn = (read: readonly string[]) =>
  new PageHits(
    PAGES.map((said, at) => ({
      page: `p${String(at)}`,
      count: read.includes(said) ? new PageText(foldedOf(said)).count('Word') : 0,
    })),
    ['card'],
  )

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
