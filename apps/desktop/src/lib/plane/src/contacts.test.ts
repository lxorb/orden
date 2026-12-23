import { describe, expect, test } from 'vitest'
import { Contacts, type PenAsk, penKind, Stylus } from './contacts'

const pen = (button: number, buttons: number) => ({ pointerType: 'pen', button, buttons })
const mouse = (button: number, buttons: number) => ({ pointerType: 'mouse', button, buttons })
const glass = (button: PenAsk | null, over: Partial<Parameters<typeof penKind>[1]> = {}) => ({
  penSeen: true,
  touch: true,
  button,
  sideErases: () => false,
  ...over,
})
describe('what kind of pointer an event really is', () => {
  test.each([
    ['Windows, held as the tip lands', pen(2, 2)],
    ['Linux and macOS, pressed with the tip down', pen(-1, 3)],
    ['Chrome on Android, as a mouse', mouse(2, 2)],
  ])('is a pen asking for what its button is set to: %s', (_name, event) => {
    for (const one of ['erase', 'lasso', 'hand', null] as const) {
      expect(penKind(event, glass(one))).toEqual({ kind: 'pen', asks: one })
    }
  })
  test('is the eraser at the end of the pen, whatever the button is set to', () => {
    for (const event of [pen(5, 32), pen(-1, 34), pen(5, 0)]) {
      expect(penKind(event, glass('lasso'))).toEqual({ kind: 'pen', asks: 'erase' })
    }
  })
  test('is the button in the Android app, which hands an S Pen button over as the eraser (#1736)', () => {
    const app = { sideErases: () => true }
    expect(penKind(pen(5, 32), glass('lasso', app))).toEqual({ kind: 'pen', asks: 'lasso' })
    expect(penKind(pen(-1, 32), glass(null, app))).toEqual({ kind: 'pen', asks: null })
  })
  test('is a pen that asks nothing with no button held, or one mapped to the middle', () => {
    for (const event of [pen(0, 1), pen(-1, 0), pen(1, 5)]) {
      expect(penKind(event, glass('erase'))).toEqual({ kind: 'pen', asks: null })
    }
  })
  test('is a mouse away from glass a pen has written on, and a finger always a finger', () => {
    expect(penKind(mouse(2, 2), glass('erase', { touch: false })).kind).toBe('mouse')
    expect(penKind(mouse(2, 2), glass('erase', { penSeen: false })).kind).toBe('mouse')
    expect(penKind({ pointerType: 'touch', button: 0, buttons: 1 }, glass('erase'))).toEqual({
      kind: 'touch',
      asks: null,
    })
  })
})
describe('a contact that changes its story', () => {
  test('says once that a finger is a pen, and once that a button came down after the nib', () => {
    const held = new Contacts()
    held.came(1, { pen: false, asks: null })
    expect(held.turned(1, { pen: false, asks: null })).toBeNull()
    expect(held.turned(1, { pen: true, asks: null })).toEqual({ asks: null, first: true })
    expect(held.turned(1, { pen: true, asks: null })).toBeNull()
    expect(held.turned(1, { pen: true, asks: 'erase' })).toEqual({ asks: 'erase', first: false })
    expect(held.turned(1, { pen: true, asks: 'erase' })).toBeNull()
    held.went(1)
    expect(held.turned(1, { pen: true, asks: null })).toBeNull()
  })
})
describe('the same nib arriving twice', () => {
  test('is an echo while a pen is on the glass, though an older lift never arrived', () => {
    const held = new Contacts()
    held.came(1, { pen: true, asks: null })
    held.came(2, { pen: false, asks: null })
    held.came(3, { pen: true, asks: null })
    expect(held.echo(mouse(0, 1))).toBe(true)
    expect(held.echo(pen(0, 1))).toBe(false)
    held.went(3)
    expect(held.echo(mouse(0, 1))).toBe(false)
    expect(held.has(2)).toBe(true)
  })
})
describe('the pen this glass has', () => {
  const agent = (userAgent: string, maxTouchPoints = 5) => new Stylus({ userAgent, maxTouchPoints })
  const down = (pressure: number) => ({ ...pen(-1, 1), pressure, tiltX: 0, tiltY: 0 })
  test('has the gain of a Pencil on an iPad, which may call itself a Macintosh, and nowhere else', () => {
    expect(agent('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)').gain).toBeLessThan(1)
    expect(agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)').gain).toBeLessThan(1)
    expect(agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0).gain).toBe(1)
    expect(agent('Mozilla/5.0 (Linux; Android 15; SM-X910)').gain).toBe(1)
  })
  test('is not believed about a pressure that never changes, until it does', () => {
    const stylus = agent('')
    for (let one = 0; one < 40; one++) stylus.saw({ ...down(0), buttons: 0 })
    expect(stylus.flat).toBe(false)
    for (let one = 0; one < 40; one++) stylus.saw(down(0.5))
    expect(stylus.flat).toBe(true)
    stylus.saw(down(0.62))
    expect(stylus.flat).toBe(false)
    for (let one = 0; one < 40; one++) stylus.saw(down(0.5))
    expect(stylus.flat).toBe(false)
  })
})
