import { describe, expect, it } from 'vitest'
import { placeOf, pressedOf, readKeys } from '../src/page-keys'
import type { Input } from '../src/page-keys'

const KEYS = readKeys([
  { key: 'f', code: 'KeyF', ctrl: true, shift: false, alt: false, meta: false },
  { key: 't', code: 'KeyT', ctrl: false, shift: false, alt: false, meta: true },
  { key: '1', code: 'Digit1', ctrl: true, shift: false, alt: false, meta: false },
  { key: 'F6', code: 'F6', ctrl: false, shift: false, alt: false, meta: false },
  { key: 'a', code: 'KeyA', ctrl: false, shift: false, alt: false, meta: false },
])
const press = (said: Partial<Input>): Input => ({
  type: 'keyDown',
  key: '',
  code: '',
  control: false,
  shift: false,
  alt: false,
  meta: false,
  isAutoRepeat: false,
  ...said,
})
describe('a key pressed in a web page', () => {
  it('keeps only the app keys a page could not want: chords and function keys', () => {
    expect(KEYS.map((one) => one.code)).toEqual(['KeyF', 'KeyT', 'Digit1', 'F6'])
  })
  it("is the app's when the layout's letter is the app's", () => {
    expect(pressedOf(KEYS, press({ key: 'f', code: 'KeyF', control: true }))).toMatchObject({
      code: 'KeyF',
      down: true,
    })
    expect(pressedOf(KEYS, press({ key: 'f', code: 'KeyE', control: true }))?.code).toBe('KeyF')
    expect(pressedOf(KEYS, press({ key: 'e', code: 'KeyF', control: true }))).toBe(null)
  })
  it('falls back to the place of the key when the layout writes no Latin letter', () => {
    expect(placeOf({ key: 'а', code: 'KeyF' })).toBe('KeyF')
    expect(pressedOf(KEYS, press({ key: 'а', code: 'KeyF', control: true }))?.key).toBe('f')
  })
  it('needs the same holds, but lets a digit be shifted', () => {
    expect(pressedOf(KEYS, press({ key: 'F', code: 'KeyF', control: true, shift: true }))).toBe(null)
    expect(pressedOf(KEYS, press({ key: 'f', code: 'KeyF', control: true, alt: true }))).toBe(null)
    expect(pressedOf(KEYS, press({ key: '!', code: 'Digit1', control: true, shift: true }))?.code).toBe('Digit1')
    expect(pressedOf(KEYS, press({ key: 't', code: 'KeyT', meta: true }))?.meta).toBe(true)
    expect(pressedOf(KEYS, press({ key: 'F6', code: 'F6' }))?.code).toBe('F6')
    expect(pressedOf(KEYS, press({ key: 'a', code: 'KeyA' }))).toBe(null)
  })
  it('lets the page have the rest, and says when a key goes up or repeats', () => {
    expect(pressedOf(KEYS, press({ type: 'char', key: 'f', code: 'KeyF', control: true }))).toBe(null)
    expect(pressedOf(KEYS, press({ type: 'keyUp', key: 'f', code: 'KeyF', control: true }))?.down).toBe(false)
    expect(pressedOf(KEYS, press({ key: 'f', code: 'KeyF', control: true, isAutoRepeat: true }))?.repeat).toBe(true)
  })
})
