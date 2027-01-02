import { expect, test } from 'vitest'
import { trap } from './api'

test('nothing below a dialog takes the keyboard from it, and what asked for it has it once the dialog is gone', () => {
  document.body.innerHTML = `
    <main><textarea id="below"></textarea></main>
    <div id="dialog" aria-modal="true"><input id="first" data-lands /><input id="second" /></div>
    <div data-hung><input id="above" /></div>`
  const at = (id: string) => document.getElementById(id)!
  const focused = (id: string) => {
    at(id).focus()
    return document.activeElement?.id
  }
  const held = trap(at('dialog'))
  expect(document.activeElement?.id).toBe('first')
  expect(focused('second')).toBe('second')
  expect(focused('below')).toBe('second')
  expect(focused('above')).toBe('above')
  expect(focused('first')).toBe('first')
  held.destroy()
  expect(document.activeElement?.id).toBe('below')
  expect(focused('above')).toBe('above')
})
