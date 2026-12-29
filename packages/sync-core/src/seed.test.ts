import { type CanvasNode, emptyCanvas, readCanvas, writeCanvas, type Canvas } from '@orden/markdown/canvas'
import { readPlane } from '@orden/rooms/plane'
import { TEXT } from '@orden/rooms'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { note } from '../test/markdown'
import { hash32, seedPlane, seedUpdate } from './seed'

function textOf(...updates: Uint8Array[]): string {
  const doc = new Y.Doc()
  for (const update of updates) Y.applyUpdateV2(doc, update)
  return doc.getText(TEXT).toJSON()
}
describe('hash32', () => {
  test('is FNV-1a: fixed, unsigned, the same everywhere', () => {
    expect(hash32('note', 1)).toBe(hash32('note', 1))
    expect(hash32('note', 1)).toBeGreaterThanOrEqual(0)
    expect(hash32('note', 1)).toBeLessThan(2 ** 32)
    expect(hash32()).toBe(0x811c9dc5)
    expect(hash32('n1', 1)).toBe(hash32('n1', 1))
  })
  test('tells a number from its text, and the parts from their concatenation', () => {
    expect(hash32('a', 1)).not.toBe(hash32('a', '1'))
    expect(hash32('ab', 'c')).not.toBe(hash32('a', 'bc'))
    expect(hash32('note', 'account')).not.toBe(hash32('note', 1))
  })
})
describe('seedUpdate', () => {
  test('two seeds of one text are byte-identical and merge to one copy', () => {
    const one = seedUpdate('n1', 1, 'Hello\nworld')
    const other = seedUpdate('n1', 1, 'Hello\nworld')
    expect(one).toEqual(other)
    expect(textOf(one, other)).toBe('Hello\nworld')
    expect(textOf(Y.mergeUpdatesV2([one, other]))).toBe('Hello\nworld')
  })
  test('another epoch is another document', () => {
    expect(seedUpdate('n1', 1, 'x')).not.toEqual(seedUpdate('n1', 2, 'x'))
  })
  test('seeds with line feeds whatever the file used', () => {
    expect(seedUpdate('n1', 1, 'a\r\nb\rc')).toEqual(seedUpdate('n1', 1, 'a\nb\nc'))
    expect(textOf(seedUpdate('n1', 1, 'a\r\nb'))).toBe('a\nb')
  })
  test('an empty text seeds an empty document', () => {
    expect(textOf(seedUpdate('n1', 1, ''))).toBe('')
  })
})
describe('seedPlane', () => {
  const canvas: Canvas = {
    ...emptyCanvas(),
    nodes: [
      { id: 'a', type: 'text', text: 'One', x: 0, y: 0, width: 100, height: 60 },
      { id: 'b', type: 'text', text: 'Two', x: 200, y: 0, width: 100, height: 60 },
    ],
    at: { a: 5, b: 6 },
    gone: { z: 3, y: 4 },
  }
  test('reads back as the canvas it was seeded from', () => {
    const doc = new Y.Doc()
    Y.applyUpdateV2(doc, seedPlane('c1', 1, canvas))
    const read = readPlane(doc)
    expect(read.nodes.map((node) => node.id)).toEqual(['a', 'b'])
    expect(read.gone).toEqual({ y: 4, z: 3 })
  })
  test('the same canvas, its fields in another order, seeds the same bytes', () => {
    const shuffled: Canvas = {
      ...canvas,
      nodes: [
        { height: 60, width: 100, y: 0, x: 0, text: 'One', type: 'text', id: 'a' },
        { id: 'b', type: 'text', x: 200, y: 0, text: 'Two', width: 100, height: 60 },
      ],
      gone: { y: 4, z: 3 },
    }
    expect(seedPlane('c1', 1, shuffled)).toEqual(seedPlane('c1', 1, canvas))
  })
})
describe('seed property', () => {
  test('property: two seeds of one note are byte-identical and merge to one copy', () => {
    fc.assert(
      fc.property(note, fc.string({ minLength: 1, maxLength: 12 }), (text, id) => {
        const one = seedUpdate(id, 1, text)
        const other = seedUpdate(id, 1, text)
        expect(one).toEqual(other)
        expect(textOf(one, other)).toBe(text.replace(/\r\n?/g, '\n'))
        expect(textOf(Y.mergeUpdatesV2([one, other, one]))).toBe(text.replace(/\r\n?/g, '\n'))
      }),
      { numRuns: 1000 },
    )
  })
})
describe('the seed of a canvas with another app’s things in it', () => {
  const VAULT = readCanvas(
    JSON.stringify({
      nodes: [
        { id: 'x', type: 'excalidraw', x: 0, y: 0, width: 200, height: 100 },
        { id: 'a', type: 'text', text: 'a', x: 300, y: 0, width: 200, height: 60 },
      ],
      edges: [{ id: 'e', fromNode: 'x', toNode: 'a' }],
      orden: { version: 1, icon: 'star' },
    }),
  )
  const bare: Canvas = { ...VAULT, icon: null }
  delete bare.extras
  test('is the same bytes on every device', () => {
    expect(seedPlane('n1', 1, VAULT)).toEqual(seedPlane('n1', 1, readCanvas(writeCanvas(VAULT))))
  })
  test('holds the older seed whole, and adds only the extras and the icon', () => {
    const older = seedPlane('n1', 1, bare)
    const newer = seedPlane('n1', 1, VAULT)
    const doc = new Y.Doc()
    Y.applyUpdateV2(doc, newer)
    const before = Y.encodeStateVector(doc)
    Y.applyUpdateV2(doc, older)
    expect(Y.encodeStateVector(doc)).toEqual(before)
    expect(readPlane(doc).extras?.nodes.has('x')).toBe(true)
    expect(readPlane(doc).icon).toBe('star')
    expect(readPlane(doc).nodes.map((one) => one.id)).toEqual(['a'])
  })
})
type Whole<T extends CanvasNode['type']> = Required<Extract<CanvasNode, { type: T }>>
test('a canvas with every field it can have is printed from its document byte for byte as it was saved (lxorb/orden-issues#3267)', () => {
  const at = { x: 1, y: 2, width: 300, height: 40, color: '4', locked: true } as const
  const page = {
    ...at,
    x: -150,
    y: 0,
    type: 'page',
    paper: 'letter',
    pattern: 'grid',
    spacing: 'small',
    file: 'Book.pdf',
    page: 2,
  } as const
  const text = { ...at, type: 'text', text: 'One', bare: true, size: 20, fit: true, hug: 640, align: 'right' } as const
  const group = { ...at, type: 'group', label: 'All', background: 'a.png', backgroundStyle: 'cover' } as const
  const sides = { fromSide: 'top', toSide: 'left', fromEnd: 'arrow', toEnd: 'none' } as const
  const point = { x: 5.5, y: 6.5, pressure: 0.4, tiltX: 3, tiltY: 4, t: 9 }
  const whole = {
    nodes: [
      { id: 't', ...text } satisfies Whole<'text'>,
      { id: 'f', ...at, type: 'file', file: 'Plan.md', subpath: '#Goals' } satisfies Whole<'file'>,
      { id: 'l', ...at, type: 'link', url: 'https://a.example/' } satisfies Whole<'link'>,
      { id: 'g', ...group } satisfies Whole<'group'>,
      { id: 's', ...at, type: 'shape', shape: 'line', fill: true, up: true, text: 'Two' } satisfies Whole<'shape'>,
      { id: 'p', ...page } satisfies Whole<'page'>,
    ],
    edges: [{ id: 'e', fromNode: 't', toNode: 'f', ...sides, color: '#ff0000', label: 'to' }],
    ink: [{ id: 'i', tool: 'pen', color: '2', size: 2, opacity: 0.5, unit: 0.25, points: [{ ...point, x: 5.25 }] }],
    at: { t: 5, i: 6 },
    gone: { z: 7 },
    moved: { f: 8 },
    icon: 'star',
    iconColor: 'violet',
    extras: readCanvas('{"nodes":[{"id":"x","type":"other"}],"edges":[],"theme":"dark"}').extras ?? expect.fail(),
  } satisfies Required<Canvas>
  const [saved, doc] = [writeCanvas(whole), new Y.Doc()]
  expect(readCanvas(saved)).toMatchObject({ ...whole, extras: expect.anything() as unknown })
  Y.applyUpdateV2(doc, seedPlane('n1', 1, readCanvas(saved)))
  expect(writeCanvas(readPlane(doc))).toBe(saved)
})
