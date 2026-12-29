import { expect, test } from 'vitest'
import { renderMarkdown } from './index'
import { mentionOf, namesOnly, personOf } from './links'

const MIRA = mentionOf('Mira [Lab]_x_', 'ab-12')
test('a mention is a link that reads as the name and still says who it is', () => {
  const target = /\]\((.*)\)$/.exec(MIRA)?.[1] ?? ''
  expect(personOf(target)).toBe('ab-12')
  expect(renderMarkdown(MIRA)).toBe('<p>@Mira [Lab]_x_</p>\n')
  expect(renderMarkdown(MIRA, { person: () => true })).toContain('<a class="mention" href="orden://person/ab-12">')
})
test.each([
  [`Ask ${MIRA} today`],
  [`\`${MIRA}\``],
  ['<a href="orden://person/ab-12">@Mira</a>'],
  ['[@Mira]: orden://person/ab-12'],
  [JSON.stringify({ text: MIRA })],
])('what goes out says no id: %s', (text) => {
  expect(namesOnly(text)).not.toContain('ab-12')
  expect(namesOnly(text)).toContain('@Mira')
  expect(namesOnly(text)).not.toContain('](')
})
