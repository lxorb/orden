import { describe, expect, test } from 'vitest'
import { EXPORT_FORMATS, EXPORT_VARIANTS, extensionFor, TEXTPACK } from '../../export-formats/src/formats'
import { stemOf } from '@orden/markdown/shown'
import { fileNameFor, freeName } from './naming'

describe('what an exported file is called', () => {
  test('is the note’s name with the format’s extension', () => {
    expect(fileNameFor('Export corpus.md', 'docx')).toBe('Export corpus.docx')
    expect(fileNameFor('Notes.markdown', 'epub')).toBe('Notes.epub')
  })
  test('holds what a disk cannot in look-alike characters, so it can always be saved', () => {
    expect(fileNameFor('What? Now.md', 'pdf')).toBe('What？ Now.pdf')
    expect(fileNameFor('CON.md', 'docx')).toBe('ＣON.docx')
  })
  test('a dot inside the name is not an extension', () => {
    expect(stemOf('Version 1.2 notes.md')).toBe('Version 1.2 notes')
    expect(fileNameFor('Version 1.2 notes.md', 'rtf')).toBe('Version 1.2 notes.rtf')
  })
  test('a dot in a name with no ending is not an ending either', () => {
    expect(fileNameFor('v1.2 plan', 'docx')).toBe('v1.2 plan.docx')
    expect(fileNameFor('v1.2', 'docx')).toBe('v1.2.docx')
    expect(fileNameFor('notes.mp3', 'docx')).toBe('notes.docx')
    expect(fileNameFor('a.7z', 'docx')).toBe('a.docx')
  })
})
describe('a name that is already taken', () => {
  test('gets a number before the extension, the way the app names a copy', () => {
    expect(freeName('Note.docx', new Set(['Note.docx']))).toBe('Note 2.docx')
  })
  test('takes a gap in the middle rather than the end', () => {
    expect(freeName('Note.docx', new Set(['Note.docx', 'Note 3.docx']))).toBe('Note 2.docx')
  })
  test('a name with no extension takes the number at the end', () => {
    expect(freeName('Exports', new Set(['Exports']))).toBe('Exports 2')
  })
  test('a dotfile is a name, not an extension', () => {
    expect(freeName('.keep', new Set(['.keep']))).toBe('.keep 2')
  })
})
describe('the export list', () => {
  test('is the nine formats Typora offers, plus PNG beside JPG', () => {
    expect(EXPORT_FORMATS.map((one) => one.id)).toEqual([
      'txt',
      'md',
      'textbundle',
      'rtf',
      'pdf',
      'jpg',
      'png',
      'html',
      'docx',
      'epub',
    ])
  })
  test('gives every variant an extension too', () => {
    for (const variant of EXPORT_VARIANTS) {
      expect(extensionFor(variant.id), variant.id).toBe(variant.extension)
    }
  })
  test('has an id nothing else has, across the formats and the variants', () => {
    const ids = [...EXPORT_FORMATS, ...EXPORT_VARIANTS].map((one) => one.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  test('zips a TextBundle where a folder cannot be handed over', () => {
    expect(TEXTPACK).toBe('textpack')
    expect(extensionFor('textbundle')).toBe('textbundle')
  })
})
