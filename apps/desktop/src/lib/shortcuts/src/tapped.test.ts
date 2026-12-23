import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const { hear, hearTaps, heard } = await import('./tapped')
const { shortcuts } = await import('./shortcuts.svelte')
let page: EventTarget
let ran: string[]
let stop: () => void
const fire = (type: string, more: object = {}) =>
  page.dispatchEvent(Object.defineProperties(new Event(type), Object.getOwnPropertyDescriptors(more)))
function tap(key = 'Shift') {
  fire('keydown', { key })
  fire('keyup', { key })
}
beforeEach(() => {
  localStorage.clear()
  shortcuts.restore()
  page = new EventTarget()
  ran = []
  const palette = (mode?: 'commands', again?: boolean) =>
    void ran.push(mode ?? `palette${again ? ', asked again by a tap' : ''}`)
  stop = hear(() => ({ palette, fullscreen: () => undefined }), page as Window)
})
afterEach(() => stop())
test('a double tap runs the command it is bound to, follows a rebind, and runs nothing once the app is gone', () => {
  tap()
  tap()
  expect(ran).toEqual([])
  fire('pointerdown')
  shortcuts.set('app.palette', 'Shift Shift')
  tap()
  tap()
  expect(ran).toEqual(['palette, asked again by a tap'])
  shortcuts.set('app.palette', null)
  heard('Shift')
  shortcuts.set('app.palette', 'Meta Meta')
  heard('Meta')
  expect(ran).toHaveLength(2)
  stop()
  heard('Meta')
  tap('Meta')
  tap('Meta')
  expect(ran).toHaveLength(2)
})
test('a double tap somebody gave a command is not taken by the command that starts on it', () => {
  shortcuts.set('app.commands.alt', 'Alt Alt')
  heard('Alt')
  expect(ran).toEqual(['commands'])
})
test('two quick taps that are heard late count by when they were made', () => {
  shortcuts.set('app.commands', 'Shift Shift')
  const late = vi.spyOn(performance, 'now')
  for (const [at, type] of ['keydown', 'keyup', 'keydown', 'keyup'].entries()) {
    late.mockReturnValue(at * 2000)
    fire(type, { key: 'Shift', timeStamp: at * 40 })
  }
  late.mockRestore()
  expect(ran).toEqual(['commands'])
})
test('whoever listened last hears a double tap, then whoever was listening before', () => {
  shortcuts.set('app.commands', 'Shift Shift')
  const recorder: string[] = []
  const unhear = hearTaps((key) => recorder.push(key))
  heard('Shift')
  unhear()
  heard('Shift')
  expect([recorder, ran]).toEqual([['Shift'], ['commands']])
})
test('a press, or the window losing focus, comes between two taps; a field losing focus does not', () => {
  shortcuts.set('app.commands', 'Shift Shift')
  tap()
  fire('pointerdown')
  tap()
  fire('blur')
  tap()
  expect(ran).toEqual([])
  fire('blur', { target: {} })
  tap()
  expect(ran).toEqual(['commands'])
})
