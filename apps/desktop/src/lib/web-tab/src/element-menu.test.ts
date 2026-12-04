import { describe, expect, test } from 'vitest'
import { built, type Asked } from './element-menu'

const ASKED: Asked = {
  x: 10,
  y: 20,
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  hasImageContents: false,
  isEditable: false,
  selectionText: '',
  misspelledWord: '',
  dictionarySuggestions: [],
  editFlags: {},
}
const labels = (asked: Partial<Asked>, back = true, forward = false) =>
  built({ ...ASKED, ...asked }, back, forward).items.map((one) => (one.kind === 'separator' ? '|' : one.label))
describe("a web page's menu in the Electron build", () => {
  test('on the page itself steps, prints and inspects', () => {
    expect(labels({})).toEqual(['Back', 'Forward', 'Reload', '|', 'Print…', '|', 'Inspect'])
    const { items } = built(ASKED, false, true)
    expect(items.find((one) => one.name === 'back')?.enabled).toBe(false)
    expect(items.find((one) => one.name === 'forward')?.enabled).toBe(true)
  })
  test('on a link opens it in a tab of the app and copies or saves it', () => {
    const { items, acts } = built({ ...ASKED, linkURL: 'https://a.test/b' }, true, true)
    const open = items.find((one) => one.does === 'open-link')
    expect(open?.label).toBe('Open link in new tab')
    expect(acts.has(open?.command ?? -1)).toBe(false)
    const copy = items.find((one) => one.name === 'copy-link')
    expect(acts.get(copy?.command ?? -1)).toEqual({ act: 'write', text: 'https://a.test/b' })
    expect(labels({ linkURL: 'https://a.test/b' })).not.toContain('Back')
  })
  test('on an image offers it, and on a selection copies', () => {
    expect(labels({ mediaType: 'image', srcURL: 'https://a.test/i.png' })).toEqual([
      'Open image in new tab',
      'Copy image',
      'Copy image address',
      'Save image as…',
      '|',
      'Inspect',
    ])
    expect(labels({ selectionText: 'words' })).toEqual(['Copy', '|', 'Inspect'])
  })
  test('in a field edits, and offers the spelling first', () => {
    const asked = {
      isEditable: true,
      misspelledWord: 'teh',
      dictionarySuggestions: ['the', 'ten'],
      editFlags: { canUndo: false, canPaste: true },
    }
    expect(labels(asked)).toEqual([
      'the',
      'ten',
      '|',
      'Undo',
      'Redo',
      '|',
      'Cut',
      'Copy',
      'Paste',
      'Delete',
      '|',
      'Select all',
      '|',
      'Inspect',
    ])
    const { items, acts } = built({ ...ASKED, ...asked }, false, false)
    expect(items.find((one) => one.name === 'undo')?.enabled).toBe(false)
    expect(acts.get(items[0]?.command ?? -1)).toEqual({ act: 'spell', word: 'the' })
    expect(new Set(items.filter((one) => one.kind === 'command').map((one) => one.command)).size).toBe(10)
  })
})
