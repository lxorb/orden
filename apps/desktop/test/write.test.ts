import { everySurface, inScheme } from '@orden/themes/write'
import { expect, test } from 'vitest'

test('a rule about #write reaches every page a note is on, at the weight of the id, and nothing else', () => {
  const widened = ':is(#write, .orden-write) h1, .editor :is(#write, .orden-write), #write-later, #writer'
  expect(everySurface('#write h1, .editor #write, #write-later, #writer')).toBe(widened)
  expect(everySurface(widened)).toBe(widened)
})
test('a sheet put in one scheme asks for it wherever the page says it wears a theme, in a picture and a book too', () => {
  const sheet = ":root, [data-theme='dark'] { --a: 1 } html:not([data-theme=light]) { --a: 2 }"
  expect(inScheme(sheet, 'light')).toBe("[data-theme], [data-theme=''] { --a: 1 } html:not([data-theme]) { --a: 2 }")
})
