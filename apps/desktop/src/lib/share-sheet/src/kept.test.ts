import { beforeEach, describe, expect, test, vi } from 'vitest'
import { KEPT, keepShared, lastShared, pathTo, placeFor, placeRows, type SharePlace, spaceFor } from './kept'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
})
const TREE: SharePlace[] = [
  { id: '/home', label: 'Top of space' },
  {
    id: '/home/Trips',
    label: 'Trips',
    children: [{ id: '/home/Trips/Alps', label: 'Alps', children: [{ id: '/home/Trips/Alps/Huts', label: 'Huts' }] }],
  },
  { id: '/home/Work', label: 'Work' },
]
beforeEach(() => held.clear())
describe('the last place a share went', () => {
  test('is nothing before the first share', () => {
    expect(lastShared('notes')).toEqual({ space: null, places: {} })
  })
  test('is kept per app, and per space within it', () => {
    keepShared('notes', 'home', '/home/Trips')
    keepShared('notes', 'work', '/work')
    keepShared('chat', 'home', 'c_1')
    expect(lastShared('notes')).toEqual({ space: 'work', places: { home: '/home/Trips', work: '/work' } })
    expect(lastShared('chat')).toEqual({ space: 'home', places: { home: 'c_1' } })
    expect(lastShared('todo')).toEqual({ space: null, places: {} })
  })
  test('anything unreadable kept under the key reads as nothing', () => {
    for (const bad of ['{', '[]', '{"notes":7}', '{"notes":{"space":1,"places":{"a":2}}}']) {
      held.set(KEPT, bad)
      expect(lastShared('notes')).toEqual({ space: null, places: {} })
    }
  })
})
describe('what the sheet starts on', () => {
  test('the space asked for first that still exists, else the first', () => {
    const spaces = [
      { id: 'home', name: 'Home' },
      { id: 'work', name: 'Work' },
    ]
    expect(spaceFor(spaces, 'gone', 'work')).toBe('work')
    expect(spaceFor(spaces, null, undefined)).toBe('home')
    expect(spaceFor([], 'home')).toBe(null)
  })
  test('the place kept, however deep, while it is still there, else the first row', () => {
    expect(placeFor(TREE, '/home/Trips/Alps/Huts')).toBe('/home/Trips/Alps/Huts')
    expect(placeFor(TREE, '/home/Gone')).toBe('/home')
    expect(placeFor(TREE, undefined)).toBe('/home')
    expect(placeFor([], 'x')).toBe(null)
  })
})
describe('the rows of the tree', () => {
  test('a closed folder hides what is in it, and the way to a place opens it', () => {
    expect(placeRows(TREE, () => false).map((one) => one.place.label)).toEqual(['Top of space', 'Trips', 'Work'])
    const open = new Set(pathTo(TREE, '/home/Trips/Alps/Huts'))
    expect([...open]).toEqual(['/home/Trips', '/home/Trips/Alps'])
    expect(placeRows(TREE, (id) => open.has(id)).map((one) => [one.place.label, one.depth, one.open])).toEqual([
      ['Top of space', 0, false],
      ['Trips', 0, true],
      ['Alps', 1, true],
      ['Huts', 2, false],
      ['Work', 0, false],
    ])
    expect(pathTo(TREE, '/home')).toEqual([])
    expect(pathTo(TREE, '/nowhere')).toBe(null)
  })
})
