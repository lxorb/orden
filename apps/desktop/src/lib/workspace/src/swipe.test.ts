import { describe, expect, test, vi } from 'vitest'
import { claimsGesture, isFinger } from './drawer.svelte'
import { fromEdge, opensDrawer } from './swipe'

const SCREEN = 1280
vi.stubGlobal('window', { innerWidth: SCREEN })
describe('whose hand is on the screen', () => {
  test.each([
    ['touch', true],
    ['pen', false],
    ['mouse', true],
    ['', true],
  ])('%s drags the drawer: %s', (kind, finger) => {
    expect(isFinger(kind)).toBe(finger)
  })
})
describe('where a drag may start', () => {
  test.each([
    [8, false, true],
    [32, false, true],
    [400, false, false],
    [400, true, true],
    [8, true, true],
  ])('at %i on a phone %s opens the drawer: %s', (x, phone, opens) => {
    expect(opensDrawer(x, 32, phone)).toBe(opens)
  })
})
describe('how far a touch is from a drawer’s own edge', () => {
  test('the near drawer counts from the left, the far one from the right', () => {
    expect(fromEdge(40, 1)).toBe(40)
    expect(fromEdge(40, -1)).toBe(SCREEN - 40)
  })
  test('so one edge rule covers both sides of a tablet', () => {
    expect(opensDrawer(fromEdge(SCREEN - 8, -1), 32, false)).toBe(true)
    expect(opensDrawer(fromEdge(SCREEN / 2, -1), 32, false)).toBe(false)
  })
})
describe('claiming a swipe', () => {
  test.each([
    ['a movement too small to mean anything', 4, 1, false],
    ['a scroll, however far it goes', 6, 90, false],
    ['a clearly sideways drag', 40, 8, true],
    ['one going the other way, which is how it closes', -40, 8, true],
    ['a diagonal', 30, 40, false],
  ])('%s: %s', (_name, x, y, claims) => {
    expect(claimsGesture(x, y)).toBe(claims)
  })
})
