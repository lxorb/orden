import { describe, expect, test } from 'vitest'
import { clipNoteText } from './clip-note'
import { bodyFor } from './note-name'

describe('bodyFor, the words of a note whose name is shown above them', () => {
  test.each([
    ['# Plan\n\nWords\n', 'Words\n'],
    ['# Plan\nWords\n', 'Words\n'],
    ['# Plan', ''],
    ['#   Plan  \r\n\r\nWords\r\n', 'Words\r\n'],
    ['---\ntags: [a]\n---\n# Plan\n\nWords\n', '---\ntags: [a]\n---\nWords\n'],
    ['---\ntags: [a]\n---\n\n# Plan\n\nWords\n', '---\ntags: [a]\n---\n\nWords\n'],
    ['---\r\ntitle: Plan\r\n---\r\n\r\n# Plan\r\n\r\nWords\r\n', '---\r\ntitle: Plan\r\n---\r\n\r\nWords\r\n'],
  ])('drops a first heading that is exactly the name: %j', (text, body) => {
    expect(bodyFor('Plan', text)).toBe(body)
  })
  test.each(['# Plan trip\n', '# plan\n', '## Plan\n', 'Words\n\n# Plan\n', '#Plan\n', '\n# Plan\n', ''])(
    'keeps anything else as it came: %j',
    (text) => {
      expect(bodyFor('Plan', text)).toBe(text)
    },
  )
  test('keeps a title the name could not hold', () => {
    expect(bodyFor('a b', '# a/b\n\nWords\n')).toBe('# a/b\n\nWords\n')
    expect(bodyFor('What? Now', '# What? Now\n\nWords\n')).toBe('Words\n')
  })
  test('drops the heading a web clip writes under its front matter', () => {
    const clipped = clipNoteText(
      { kind: 'page', url: 'https://example.com/a', title: 'Plan', tags: [] },
      'Words',
      new Date('2026-11-29T10:00:00Z'),
    )
    const body = bodyFor('Plan', clipped)
    expect(body).not.toContain('# Plan')
    expect(body.endsWith('---\n\nWords\n')).toBe(true)
  })
  test('keeps a heading below other words after the front matter', () => {
    const text = '---\ntags: [a]\n---\n\nWords\n\n# Plan\n'
    expect(bodyFor('Plan', text)).toBe(text)
  })
  test('drops it once, so a second heading of the name stays', () => {
    expect(bodyFor('Plan', '# Plan\n\n# Plan\n')).toBe('# Plan\n')
  })
})
