import { expect, test } from 'vitest'
import { keptAnswers, NONE_KEPT } from './kept-none'

test('with nothing mounted the real kept spaces answer what a phone build answers', async () => {
  expect(__WEB_BACKEND__).toBe(true)
  expect(await keptAnswers()).toEqual(NONE_KEPT)
})
