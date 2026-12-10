import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { expect, test } from 'vitest'

const script = readFileSync(join(import.meta.dirname, '../src-tauri/src/window_drag.js'), 'utf8')
function opened(): {
  inside: Window & typeof globalThis
  sheets: () => string
  move: (one: Element, x: number, y: number) => void
} {
  const dom = new JSDOM('<main id="page"><button id="tab">tab</button><p id="text">text</p></main>', {
    runScripts: 'outside-only',
  })
  const inside = dom.window as unknown as Window & typeof globalThis
  Object.assign(inside, { innerWidth: 800, innerHeight: 600, outerWidth: 800, outerHeight: 600 })
  Object.defineProperty(inside.screen, 'availWidth', { value: 1920 })
  Object.defineProperty(inside.screen, 'availHeight', { value: 1080 })
  inside.eval(script)
  inside.document.dispatchEvent(new inside.Event('DOMContentLoaded'))
  const sheets = () => [...inside.document.querySelectorAll('style')].map((one) => one.textContent).join('\n')
  const move = (one: Element, x: number, y: number) =>
    one.dispatchEvent(new inside.MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true, composed: true }))
  return { inside, sheets, move }
}
test('the pointer at a window edge shows a resize cursor only on what it is over, changing no style sheet', () => {
  const { inside, sheets, move } = opened()
  const tab = inside.document.getElementById('tab')!
  const text = inside.document.getElementById('text')!
  move(text, 400, 300)
  const before = sheets()
  move(tab, 2, 300)
  expect(inside.getComputedStyle(tab).cursor).toBe('ew-resize')
  expect(inside.getComputedStyle(text).cursor).not.toBe('ew-resize')
  expect(sheets()).toBe(before)
  move(text, 2, 2)
  expect(inside.getComputedStyle(tab).cursor).not.toBe('ew-resize')
  expect(inside.getComputedStyle(text).cursor).toBe('nwse-resize')
  move(text, 400, 300)
  expect(inside.getComputedStyle(text).cursor).not.toBe('nwse-resize')
  expect(sheets()).toBe(before)
})
