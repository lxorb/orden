// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInThisContext } from 'node:vm'
import { afterEach, describe, expect, test, vi } from 'vitest'

const SCRIPT = readFileSync(join(import.meta.dirname, '../../../../src-tauri/crates/web/src/web_lock.js'), 'utf8')
const wear = (on: boolean) => {
  Object.assign(globalThis, { ordenLockOn: on })
  runInThisContext(SCRIPT)
}
function pressed(target: EventTarget, key: string, how: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how })
  target.dispatchEvent(event)
  return event.defaultPrevented
}
function sent(target: EventTarget, event: Event): boolean {
  target.dispatchEvent(event)
  return event.defaultPrevented
}
afterEach(() => {
  wear(false)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})
describe('a web page locked', () => {
  test('takes no typing, pasting, cutting, dropping or sending, in a field or anywhere', () => {
    document.body.innerHTML = '<input id="field"><div id="words">words</div><form id="form"></form>'
    wear(true)
    const field = document.getElementById('field')!
    const words = document.getElementById('words')!
    expect(pressed(field, 'a')).toBe(true)
    expect(pressed(words, 'j')).toBe(true)
    expect(pressed(field, 'Backspace')).toBe(true)
    expect(pressed(field, ' ')).toBe(true)
    expect(sent(field, new InputEvent('beforeinput', { bubbles: true, cancelable: true }))).toBe(true)
    for (const name of ['paste', 'cut', 'drop']) {
      expect(sent(field, new Event(name, { bubbles: true, cancelable: true })), name).toBe(true)
    }
    expect(sent(document.getElementById('form')!, new Event('submit', { bubbles: true, cancelable: true }))).toBe(true)
  })
  test('still scrolls, selects, copies and finds', () => {
    document.body.innerHTML = '<div id="words">words</div>'
    wear(true)
    const words = document.getElementById('words')!
    for (const key of ['ArrowDown', 'PageDown', 'Home', 'End', 'Tab', 'Escape', ' ']) {
      expect(pressed(words, key), key).toBe(false)
    }
    expect(pressed(words, 'c', { ctrlKey: true })).toBe(false)
    expect(pressed(words, 'a', { metaKey: true })).toBe(false)
    expect(pressed(words, 'f', { ctrlKey: true })).toBe(false)
    expect(pressed(words, 'v', { ctrlKey: true })).toBe(true)
  })
  test('opens a link in a new tab and stays where it is, but follows a link within the page', () => {
    document.body.innerHTML = '<a id="away" href="https://elsewhere.test/a">away</a><a id="here" href="#part">part</a>'
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    wear(true)
    expect(sent(document.getElementById('away')!, new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(
      true,
    )
    expect(opened).toHaveBeenCalledWith('https://elsewhere.test/a', '_blank', 'noopener')
    expect(sent(document.getElementById('here')!, new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(
      false,
    )
    expect(opened).toHaveBeenCalledTimes(1)
  })
  test('unlocked, takes every listener off again, and locking twice listens once', () => {
    document.body.innerHTML = '<input id="field">'
    wear(true)
    wear(true)
    const field = document.getElementById('field')!
    const counted = vi.fn()
    window.addEventListener('keydown', counted)
    pressed(field, 'a')
    expect(counted).not.toHaveBeenCalled()
    wear(false)
    expect(pressed(field, 'a')).toBe(false)
    expect(counted).toHaveBeenCalledTimes(1)
  })
})
