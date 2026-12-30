import { describe, expect, test } from 'vitest'
import { clipNoteText } from './clip-note'
import { addressed, bodyFor, titleFrom, unturned } from './note-name'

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

test.each([
  ['> ```sh\n> npm i\n> ```\n\nInstalling\n', 'Installing'],
  ['1.  ```sh\n    # not this\n    ```\n\n# Real\n', 'Real'],
  ['- a\n\n    ```\n# Real\n', 'Real'],
  ['- ```sh\n# install\n', 'install'],
  ['    indented words\n', 'indented words'],
])('the name of %j is not taken from code, wherever it stands', (text, name) => {
  expect(titleFrom(text.split('\n'))).toBe(name)
})
describe('a name that somebody else chose', () => {
  test('holds nothing that turns the words around it, and keeps its own letters', () => {
    const turning = [0x61c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]
    for (const one of turning) expect(unturned(`Ada${String.fromCodePoint(one)} L`)).toBe('Ada L')
    for (const name of ['שרה', 'می\u200Cخواهم', '👩\u200D💻 Ada']) expect(unturned(name)).toBe(name)
  })
  test('stands behind the address', () => {
    expect(addressed({ name: ' Ada ', email: 'ada@example.com' })).toBe('ada@example.com (Ada)')
    expect(addressed({ name: null, email: 'ada@example.com' })).toBe('ada@example.com')
    expect(addressed({ name: 'Ada', email: null })).toBe('Ada')
  })
})
