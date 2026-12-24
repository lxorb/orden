import { expect, test } from 'vitest'
import { BROWSERS } from './catalog'
import { Picking } from './picking.svelte'

test.each([
  ['a main one', BROWSERS[0]?.id ?? '', ''],
  ['one not handed over yet', BROWSERS.find((one) => !one.preset)?.id ?? '', ''],
  ['Custom', 'custom', ''],
  ['one asked for by name', 'unlisted', 'Netscape: 4'],
])('%s comes back as it was picked', (_, id, query) => {
  const left = new Picking(BROWSERS)
  left.query = query
  left.take(id)
  const back = new Picking(BROWSERS, left.choice)
  expect([back.id, back.query]).toEqual([id, query])
  expect(back.others).toBe(!back.main.some((one) => one.id === id))
})
