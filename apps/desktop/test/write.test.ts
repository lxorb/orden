import { everySurface } from '@orden/themes/write'
import { expect, test } from 'vitest'

test('a rule about #write reaches every page a note is on, at the weight of the id, and nothing else', () => {
  const widened = ':is(#write, .orden-write) h1, .editor :is(#write, .orden-write), #write-later, #writer'
  expect(everySurface('#write h1, .editor #write, #write-later, #writer')).toBe(widened)
  expect(everySurface(widened)).toBe(widened)
})
