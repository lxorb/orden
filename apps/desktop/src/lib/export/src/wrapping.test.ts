import JSZip from 'jszip'
import { describe, expect, test } from 'vitest'
import { paperTwips } from '../../files-out/src/api'
import { DEFAULT_PAGE_SETUP } from '@orden/contracts'
import { documentOf } from './document'
import { toDocx } from './docx'
import { toRtf } from './rtf'
import { toPlainText } from './text'

const PAPER = paperTwips(DEFAULT_PAGE_SETUP, 'Note', '2026-09-14')
const WRAPPED = 'one\ntwo\n'
describe('a single newline breaks the line in every document format', () => {
  const words = (source: string) => {
    const doc = documentOf(source, 'Note.md')
    const first = doc.blocks.find((block) => block.kind === 'paragraph')
    return first && 'spans' in first ? first.spans.map((span) => span.text).join('') : ''
  }
  test('in the blocks every format is written from', () => {
    expect(words('one\ntwo\nthree\n')).toBe('one\ntwo\nthree')
  })
  test('as do the breaks a writer marks by hand', () => {
    expect(words('one  \ntwo\n')).toBe('one\ntwo')
    expect(words('one\\\ntwo\n')).toBe('one\ntwo')
  })
  test('leaves a fence exactly as it was written', () => {
    const doc = documentOf('```\none\ntwo\n```\n', 'Note.md')
    const fence = doc.blocks.find((block) => 'code' in block)
    expect(fence && 'code' in fence ? fence.code : '').toBe('one\ntwo')
  })
  test('in the plain text file', () => {
    expect(toPlainText(documentOf(WRAPPED, 'Note.md'))).toContain('one\ntwo')
  })
  test('as a \\line in the RTF file', () => {
    const rtf = toRtf(documentOf(WRAPPED, 'Note.md'), [], PAPER)
    expect(rtf).toContain('one\\line two')
    expect(rtf).not.toContain('one two')
  })
  test('as a real break in the Word document', async () => {
    const bytes = await toDocx(documentOf(WRAPPED, 'Note.md'), [], PAPER)
    const zip = await JSZip.loadAsync(bytes)
    const file = zip.file('word/document.xml')
    expect(file).not.toBeNull()
    const xml = await file!.async('string')
    expect(xml).toContain('<w:br/>')
    expect(xml).not.toContain('one two')
  })
})
