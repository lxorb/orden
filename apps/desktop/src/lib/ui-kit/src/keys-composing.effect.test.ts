import { afterEach, expect, test } from 'vitest'
import { overlays } from './overlays'

afterEach(() => document.body.replaceChildren())
function heardIn(field: HTMLElement, init: KeyboardEventInit): boolean {
  let heard = false
  field.addEventListener('keydown', () => (heard = true))
  document.body.addEventListener('keydown', () => (heard = true))
  field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  return heard
}
function placed<T extends HTMLElement>(field: T, within?: string): T {
  const host = document.createElement('div')
  if (within) host.className = within
  host.append(field)
  document.body.append(host)
  return field
}
const ENDINGS: [string, KeyboardEventInit][] = [
  ['while composing', { key: 'Enter', keyCode: 229, isComposing: true }],
  ['as WebKit ends a composition', { key: 'Enter', keyCode: 229 }],
  ['as Windows composes', { key: 'Process', keyCode: 229, isComposing: true }],
]
test.each(ENDINGS)('an Enter %s never reaches a field or the window', (_, init) => {
  expect(heardIn(placed(document.createElement('input')), init)).toBe(false)
  expect(heardIn(placed(document.createElement('textarea')), init)).toBe(false)
})
test('an Enter typed outside a composition reaches the field', () => {
  expect(heardIn(placed(document.createElement('input')), { key: 'Enter' })).toBe(true)
})
test('an Enter the keyboard leaves alone reaches the field, though an Android keyboard is always composing', () => {
  const init = { key: 'Enter', keyCode: 13, isComposing: true }
  expect(heardIn(placed(document.createElement('input')), init)).toBe(true)
})
test('an editor and a terminal still hear the keys of a composition, which they follow themselves', () => {
  const init = { key: 'Enter', keyCode: 229 }
  expect(heardIn(placed(document.createElement('textarea'), 'xterm'), init)).toBe(true)
  const editable = placed(document.createElement('div'), 'cm-editor')
  editable.contentEditable = 'true'
  expect(heardIn(editable, init)).toBe(true)
})
test('a field that stands in a note is a plain field too', () => {
  expect(heardIn(placed(document.createElement('input'), 'cm-editor'), { key: 'Enter', keyCode: 229 })).toBe(false)
})
test('an Escape that ends a composition in an editor leaves the layer open, and the next one closes it', () => {
  const editor = placed(document.createElement('div'), 'cm-editor')
  const closed: string[] = []
  const off = overlays.show(() => closed.push('layer'))
  heardIn(editor, { key: 'Process', keyCode: 229, isComposing: true })
  heardIn(editor, { key: 'Escape', keyCode: 229 })
  expect(closed).toEqual([])
  heardIn(editor, { key: 'Escape' })
  expect(closed).toEqual(['layer'])
  off()
})
