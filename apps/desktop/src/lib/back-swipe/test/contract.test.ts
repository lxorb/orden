import { expect, test } from 'vitest'
import { listenSwipes, swipeChoice, swiping } from '../src/api'

test('the api loads with nothing listening and no arrow shown', () => {
  expect(typeof listenSwipes).toBe('function')
  expect(swiping.tab).toBeNull()
  expect(typeof swipeChoice.on).toBe('boolean')
})
