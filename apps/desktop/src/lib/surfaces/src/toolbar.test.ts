import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { barFor, glyphFor, markFor } = await import('./toolbar.svelte')
const { nameFor, runnable } = await import('../../shortcuts/src/api')
describe('the phone bar (#2581, #2245)', () => {
  test('is the same ten, Undo and Redo first, in this order, for everyone', () => {
    expect(barFor(true).map(nameFor)).toEqual([
      'Undo',
      'Redo',
      'Task list',
      'Bulleted list',
      'Heading 2',
      'Bold',
      'Italic',
      'Outdent',
      'Indent',
      'Handwriting',
    ])
  })
  test('carries no highlight and no link', () => {
    expect(barFor(true)).not.toContain('format.highlight')
    expect(barFor(true)).not.toContain('format.link')
  })
  test('draws undo and redo, the lists, the indents and the pen as icons', () => {
    for (const id of [
      'edit.undo',
      'edit.redo',
      'paragraph.task-list',
      'paragraph.bullet-list',
      'edit.outdent',
      'edit.indent',
      'app.handwriting',
    ])
      expect(glyphFor(id)).not.toBeNull()
  })
})
describe('the bar over a selection', () => {
  test('is the nine it has always been', () => {
    expect(barFor(false)).toEqual([
      'format.bold',
      'format.italic',
      'format.strikethrough',
      'format.highlight',
      'format.code',
      'paragraph.heading-2',
      'paragraph.quote',
      'format.link',
      'format.clear',
    ])
  })
  test('draws highlight as the marker it is, not a letter', () => {
    expect(glyphFor('format.highlight')).not.toBeNull()
  })
  test('and every button on either bar is a command something can press', () => {
    for (const id of [...barFor(false), ...barFor(true)]) expect(runnable(id)).toBe(true)
  })
})
describe('what a button wears', () => {
  test('its own mark where it has one', () => {
    expect(markFor('format.bold')).toBe('B')
    expect(markFor('paragraph.heading-2')).toBe('H')
    expect(markFor('paragraph.bullet-list')).toBe('•')
  })
  test('and the first letter of its name where it has none', () => {
    expect(markFor('app.settings')).toBe('S')
    expect(markFor('paragraph.table')).toBe('T')
  })
  test('and says what it is behind that', () => {
    expect(nameFor('format.bold')).toBe('Bold')
    expect(nameFor('nothing.at.all')).toBe('nothing.at.all')
  })
})
