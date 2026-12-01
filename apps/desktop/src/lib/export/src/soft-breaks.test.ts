import { describe, expect, test } from 'vitest'
import { documentOf } from './document'
import { toPlainText } from './text'

describe('a newline between marked words in Word, RTF and text exports', () => {
  test('a line ending in italics breaks before the next as the reading view draws it', () => {
    expect(toPlainText(documentOf('Some *words*\n*more* here\n', 'Note'))).toBe('Some words\nmore here\n')
  })
  test('two links on following lines stay on their own lines', () => {
    const doc = documentOf('[one](https://a.com)\n[two](https://b.com)\n', 'Note')
    const spans = doc.blocks[0] && 'spans' in doc.blocks[0] ? doc.blocks[0].spans : []
    expect(spans.map((span) => span.text)).toEqual(['one', '\n', 'two'])
  })
  test('a backslash hard break is a line break too', () => {
    expect(toPlainText(documentOf('line one\\\nline two\n', 'Note'))).toBe('line one\nline two\n')
  })
})
