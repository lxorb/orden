import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { matches } from '../src/find'
import { RightPan } from '../src/right-pan'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
test('the module stands on its own opens the canvas itself only through its door', () => {
  const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
  const loaded = [...api.matchAll(/from '([^']+)'/g)].map((one) => one[1])
  expect(loaded).not.toContain('./Canvas.svelte')
  expect(api).toMatch(/export const loadCanvas = \(\) =>[^;]*import\('\.\/Canvas\.svelte'\)/)
})
const asking = (words: RegExp): string[] => {
  const app = join(HERE, '../..')
  return readdirSync(app, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split('\\').join('/'))
    .filter((path) => /\.(ts|svelte)$/.test(path) && !path.endsWith('.test.ts'))
    .filter((path) => words.test(readFileSync(join(app, path), 'utf8')))
}
test('no drawing surface asks for a desynchronized backing, which drops its alpha and shows black on Chromium', () => {
  expect(asking(/desynchronized/)).toEqual([])
})
test('no drawing surface is opaque, as an opaque one shows black once the GPU process has died', () => {
  expect(asking(/getContext\([^)]*alpha: false/)).toEqual([])
})
const plane = {
  nodes: [
    {
      id: 'a',
      type: 'text' as const,
      text: 'Lecture  notes\non optics',
      x: 0,
      y: 0,
      width: 100,
      height: 40,
    },
    { id: 'b', type: 'file' as const, file: 'Optics.pdf', x: 200, y: 0, width: 100, height: 40 },
  ],
  edges: [{ id: 'e', fromNode: 'a', toNode: 'b', label: 'reads Optics' }],
  ink: [],
  at: {},
  gone: {},
}
describe('finding words on a plane', () => {
  test('meets cards and arrow labels in any case', () => {
    expect(matches(plane, 'OPTICS')).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'e' }])
  })
  test('finds nothing for nothing', () => {
    expect(matches(plane, '   ')).toEqual([])
  })
})
describe('a right-button drag', () => {
  const at = (x: number, extra: Partial<Parameters<RightPan['down']>[0]> = {}) => ({
    pointerId: 1,
    pointerType: 'mouse',
    button: 2,
    buttons: 2,
    clientX: x,
    clientY: 0,
    timeStamp: 0,
    ...extra,
  })
  test('pans once it is past the slop and leaves the menu to a click', () => {
    const pan = new RightPan()
    expect(pan.down(at(0))).toBe(true)
    expect(pan.move(at(2))).toBeNull()
    expect(pan.move(at(30))).toEqual({ dx: 30, dy: 0 })
    expect(pan.up(at(30, { buttons: 0 }))).toBe('panned')
  })
  test('takes no other button', () => {
    expect(new RightPan().down(at(0, { button: 0 }))).toBe(false)
  })
})
