import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { HIGHLIGHT_COLOURS, highlightTone, readHighlight, writeHighlight } from './highlights'
import { renderMarkdown } from './index'

describe('the colour a highlight names', () => {
  test('is the five emoji Obsidian writes, and nothing Orden invented; is read off the front of the words, with the space it was written with', () => {
    expect(HIGHLIGHT_COLOURS.map((one) => one.emoji)).toEqual([null, '🔴', '🟠', '🟢', '🔵', '🟣'])
    expect(readHighlight('🔴 careful')).toEqual({ colour: HIGHLIGHT_COLOURS[1], from: 3 })
    expect(readHighlight('🟣 careful').colour.tone).toBe(6)
  })
  test('is read without the space as well, since a file may hold either; is nothing for a highlight that never named one', () => {
    expect(readHighlight('🟢careful')).toEqual({ colour: HIGHLIGHT_COLOURS[3], from: 2 })
    expect(readHighlight('careful')).toEqual({ colour: HIGHLIGHT_COLOURS[0], from: 0 })
  })
  test('leaves an emoji that is the whole highlight as the words; is written back the way Obsidian writes it', () => {
    expect(readHighlight('🔴')).toEqual({ colour: HIGHLIGHT_COLOURS[0], from: 0 })
    expect(writeHighlight('careful', highlightTone(1))).toBe('🔴 careful')
    expect(writeHighlight('careful', highlightTone(null))).toBe('careful')
  })
  test('comes back from a remembered tone, and a tone nothing names is the plain one; skips the yellow tone, which has no emoji to write it with', () => {
    expect(highlightTone(2).emoji).toBe('🟠')
    expect(highlightTone(3).emoji).toBeNull()
    expect(highlightTone(null).emoji).toBeNull()
    expect(HIGHLIGHT_COLOURS.map((one) => one.tone)).toEqual([null, 1, 2, 4, 5, 6])
  })
})
describe('a coloured highlight rendered', () => {
  test('wears the tone as a class, and the emoji reaches the page as nothing; leaves a highlight with no colour exactly as it always was; still renders what is inside it', () => {
    const html = renderMarkdown('a ==🔴 careful== b')
    expect(html).toContain('<mark class="tone-1">careful</mark>')
    expect(html).not.toContain('🔴')
    expect(renderMarkdown('a ==marked== b')).toContain('<mark>marked</mark>')
    expect(renderMarkdown('==🔵 **bold** here==')).toContain('<mark class="tone-5"><strong>bold</strong> here</mark>')
  })
  test('is escaped like anything else when publishing', () => {
    const html = renderMarkdown('==🟠 <img src=x onerror=alert(1)>==', { escapeHtml: true })
    expect(html).toContain('class="tone-2"')
    expect(html).not.toContain('<img')
  })
})
describe('a paragraph of highlights that never close', () => {
  test('is read in linear time', () => {
    linearly((size) => expect(renderMarkdown('==a '.repeat(size))).not.toContain('<mark'), 12_500)
  }, 60_000)
  test('closes on the first `==` that follows a word and is not part of a longer run', () => {
    expect(renderMarkdown('==a == b== and ==c==')).toBe('<p><mark>a == b</mark> and <mark>c</mark></p>\n')
    expect(renderMarkdown('== a== ==b ==')).toBe('<p>== a== ==b ==</p>\n')
    expect(renderMarkdown('==a ===')).toBe('<p>==a ===</p>\n')
  })
})
