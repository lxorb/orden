import { describe, expect, test, vi } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { appliedEdits } from './edits'
import {
  blankCanvas,
  type Canvas,
  CANVAS_RUNS,
  canvasIconEdit,
  type CanvasNode,
  canvasRuns,
  clampOpacity,
  DEFAULT_INK,
  emptyCanvas,
  freshId,
  FURTHEST,
  holdsCanvas,
  type InkStroke,
  nodeOf,
  readCanvas,
  rulingStep,
  SHAPES,
  strokeOf,
  writeCanvas,
} from './canvas'
import { emptyPages, pagesFromPdf } from './pages'

type File = Record<'nodes' | 'edges', Record<string, unknown>[]> & { orden?: Record<string, unknown> }
const read = (file: object) => readCanvas(JSON.stringify(file))
const parse = (text: string) => JSON.parse(text) as File
const at = { x: 0, y: 0, width: 100, height: 50 }
const card = (id: string, more: object = {}) => ({ id, type: 'text' as const, ...at, text: '', ...more })
const plane = (over: Partial<Canvas> = {}): Canvas => ({ ...emptyCanvas(), ...over })
const point = (x: number, y = 2) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: x })
const stroke = (id: string, over: Partial<InkStroke> = {}): InkStroke => ({
  id,
  tool: 'pen',
  color: DEFAULT_INK,
  size: 3,
  points: [point(1), point(9)],
  ...over,
})

const SPEC_EXAMPLE = {
  nodes: [
    { id: 'a', type: 'text', ...at, text: '# Hello', color: '1' },
    { id: 'b', type: 'file', ...at, file: 'Notes/Plan.md', subpath: '#Heading' },
    { id: 'c', type: 'link', ...at, url: 'https://example.com' },
    { id: 'd', type: 'group', ...at, label: 'All', background: 'a.png', backgroundStyle: 'cover', color: '#ff0000' },
  ],
  edges: [
    {
      id: 'e1',
      fromNode: 'a',
      fromSide: 'right',
      fromEnd: 'arrow',
      toNode: 'b',
      toSide: 'left',
      toEnd: 'none',
      color: '4',
      label: 'leads to',
    },
    { id: 'e2', fromNode: 'b', toNode: 'c' },
  ],
}
const OURS: Record<string, CanvasNode[]> = {
  shapes: SHAPES.map((shape) => ({
    id: shape,
    type: 'shape',
    shape,
    ...at,
    ...(shape === 'rhombus' ? { text: 'Ready?', fill: true } : { up: true }),
  })),
  words: [card('words', { bare: true })],
  sizes: [card('large', { bare: true, size: 36 })],
  fit: [card('fitted', { fit: true, size: 20 })],
  align: [card('middle', { align: 'center' }), card('end', { align: 'right' })],
  locked: [
    card('held', { locked: true }),
    { id: 'photo', type: 'file', ...at, file: 'a.png', locked: true },
    { id: 'box', type: 'shape', shape: 'rect', ...at, locked: true },
  ],
}
const DRAWN = plane({
  nodes: [card('first', { text: 'a "quoted"\nline' }), ...Object.values(OURS).flat(), card('__proto__')],
  edges: [{ id: 'e', fromNode: 'first', toNode: 'rect' }],
  ink: [stroke('s'), stroke('soft', { tool: 'highlighter', color: '#123456', opacity: 0.3 })],
  at: { '12': 7, '4294967295': 1, '07': 2, first: 3 },
  gone: { '3': 1, old: 2 },
  moved: { first: 9 },
  icon: 'rocket',
  iconColor: 'teal',
})

describe('a canvas file', () => {
  test('is read as the spec writes it, every field of every kind', () => {
    expect(read(SPEC_EXAMPLE)).toEqual(plane(SPEC_EXAMPLE as Partial<Canvas>))
    for (const text of ['', 'nonsense', '[]', '{}']) expect(readCanvas(text)).toEqual(emptyCanvas())
    expect(['', '{}', '[]', '{"nodes":{}}', '{"edges":[]}'].map(holdsCanvas)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ])
  })
  test.each<[string, Canvas]>([
    ['an empty plane', plane()],
    ['the spec example', read(SPEC_EXAMPLE)],
    ['a drawn plane', DRAWN],
    ['a plane with no times and no colour', plane({ nodes: DRAWN.nodes, ink: DRAWN.ink, icon: 'rocket' })],
    ['a notebook', emptyPages()],
    [
      'a notebook of a PDF',
      pagesFromPdf('paper.pdf', [
        { width: 600, height: 800 },
        { width: 600, height: 800 },
      ]),
    ],
  ])('comes back as it went, and as a printer prints it: %s', (_, canvas) => {
    const written = writeCanvas(canvas)
    expect(readCanvas(written)).toEqual(canvas)
    expect(writeCanvas(readCanvas(written))).toBe(written)
    expect(written).toBe(`${JSON.stringify(JSON.parse(written), null, '\t')}\n`)
    expect(canvasRuns(canvas)).toHaveLength(CANVAS_RUNS)
  })
  test('says only what the spec defines, and all of ours under one key', () => {
    const file = parse(writeCanvas(DRAWN))
    expect(Object.keys(file)).toEqual(['nodes', 'edges', 'orden'])
    expect(file.nodes.map((node) => node.type)).not.toContain('shape')
    for (const node of file.nodes) {
      expect('id type x y width height color text file'.split(' ')).toEqual(expect.arrayContaining(Object.keys(node)))
    }
    expect(Object.keys(parse(writeCanvas(read(SPEC_EXAMPLE))))).toEqual(['nodes', 'edges'])
  })
  test.each(Object.entries(OURS))('of things with %s keeps them where a room does, field for field', (key, nodes) => {
    expect(parse(writeCanvas(plane({ nodes }))).orden).toHaveProperty(key)
    expect(nodes.map((node) => nodeOf({ ...node }))).toEqual(nodes)
  })
  test('puts what another app added over what is there', () => {
    const file = parse(writeCanvas(DRAWN))
    file.nodes.push(card('new'))
    expect(read(file).nodes.map((node) => node.id)).toEqual([...DRAWN.nodes.map((node) => node.id), 'new'])
  })
  test('prints a stroke once, however often the plane is written', () => {
    const before = plane({ ink: Array.from({ length: 200 }, (_, one) => stroke(`s${one}`)) })
    writeCanvas(before)
    const printing = vi.spyOn(JSON, 'stringify')
    const written = writeCanvas({ ...before, ink: [...before.ink, stroke('new')] })
    const printed = printing.mock.results.map((one) => (typeof one.value === 'string' ? one.value.length : 0))
    printing.mockRestore()
    expect(printed.reduce((sum, one) => sum + one, 0)).toBeLessThan(written.length / 5)
  })
})

describe('a canvas somebody else wrote', () => {
  const node = (more: object) => read({ nodes: [{ id: 'a', type: 'text', text: '', ...more }] }).nodes[0]
  const ink = (more: object) =>
    read({ orden: { ink: [{ id: 'a', tool: 'pen', color: '1', size: 2, points: [1, 2, 0.5, 0, 0, 0], ...more }] } })
      .ink[0]
  test.each([
    [{}, { x: 0, y: 0, width: 250, height: 60 }],
    [
      { x: 10.6, y: -3.2, width: 0 },
      { x: 11, y: -3, width: 1 },
    ],
    [
      { x: 1e308, y: -1e308, width: 1e308 },
      { x: FURTHEST, y: -FURTHEST, width: FURTHEST },
    ],
  ])('has every card on the plane: %o', (written, expected) => {
    expect(node(written)).toMatchObject(expected)
  })
  test.each([
    ['color', { color: 'red' }],
    ['color', { color: '7' }],
    ['subpath', { type: 'file', file: 'a.md', subpath: 'Top' }],
    ['backgroundStyle', { type: 'group', backgroundStyle: 'stretched' }],
  ])('loses a %s that is none: %o', (key, written) => {
    expect(node({ [key]: undefined, ...written })).toBeDefined()
    expect(node(written)).not.toHaveProperty(key)
  })
  test.each([
    [{ id: undefined }],
    [{ type: 'sticky' }],
    [{ text: undefined }],
    [{ type: 'file', file: '' }],
    [{ type: 'link' }],
  ])('has no card of %o', (written) => {
    expect(node(written)).toBeUndefined()
  })
  test('has only lines between cards it holds, with the sides and ends there are', () => {
    const edges = [
      { id: 'e', fromNode: 'a', toNode: 'gone' },
      { id: 'f', fromNode: 'a', toNode: 'a', fromSide: 'sideways', toEnd: 'circle' },
    ]
    expect(read({ nodes: [card('a')], edges }).edges).toEqual([{ id: 'f', fromNode: 'a', toNode: 'a' }])
  })
  test('opens with what can be read under our key', () => {
    expect(read({ nodes: [card('a')], orden: 'what' }).nodes).toHaveLength(1)
    const orden = {
      shapes: [
        { id: 'a', shape: 'rect', x: 0, y: 0, text: 7 },
        { id: 'b', shape: 'blob' },
      ],
      sizes: { c: 'big', large: 10_000, less: -3 },
      align: { c: 'justify', large: 3 },
    }
    expect(read({ nodes: [card('c'), card('large'), card('less')], orden }).nodes).toEqual([
      card('c'),
      card('large', { size: 400 }),
      card('less'),
      { id: 'a', type: 'shape', shape: 'rect', x: 0, y: 0, width: 250, height: 60 },
    ])
  })
  test.each([
    [{ points: [] }, undefined],
    [{ tool: 'quill' }, undefined],
    [{ points: [1e308, -1e308, 400, 0, 0, 0] }, { points: [{ x: FURTHEST, y: -FURTHEST, pressure: 1 }] }],
    [
      { points: [1, 2, 0.5, null, 0, 0, 3, 4, 0.5, 0, 0, 8] },
      {
        points: [
          { x: 1, tiltX: 0 },
          { x: 3, y: 4, t: 8 },
        ],
      },
    ],
    [{ color: '#abcdef' }, { color: '#abcdef' }],
    [{ color: '"><script>alert(1)</script>' }, { color: DEFAULT_INK }],
    [{ color: 'toString' }, { color: DEFAULT_INK }],
    [{ opacity: 40 }, { opacity: 1 }],
    [{ opacity: -3 }, { opacity: 0.05 }],
  ])('has the stroke %o as one that can be drawn', (written, expected) => {
    if (expected) expect(ink(written)).toMatchObject(expected)
    else expect(ink(written)).toBeUndefined()
  })
  test('keeps what Orden cannot read, through an edit as well', () => {
    const file = {
      nodes: [
        { id: 'x', type: 'excalidraw', ...at },
        { ...card('a'), styleAttributes: { s: 1 } },
      ],
      edges: [{ id: 'e', fromNode: 'x', toNode: 'a', weight: 3 }],
      orden: {
        version: 1,
        ink: [{ ...stroke('later'), tool: 'quill', flow: 2 }],
        shapes: [{ id: 'star', shape: 'star', ...at, arms: 5 }],
        soon: true,
      },
      metadata: { version: '1.0-1.0' },
    }
    const canvas = read(file)
    expect([canvas.nodes.map((one) => one.id), canvas.ink]).toEqual([['a'], []])
    const edited = parse(writeCanvas({ ...canvas, ink: [stroke('mine')] }))
    const again = parse(writeCanvas(read(edited)))
    expect(again).toEqual(edited)
    expect(again).toMatchObject({ edges: file.edges, metadata: file.metadata, orden: { soon: true } })
    expect(again.nodes).toEqual(expect.arrayContaining(file.nodes))
    expect(again.orden?.shapes).toEqual(file.orden.shapes)
    expect(again.orden?.ink).toEqual([expect.objectContaining({ id: 'mine' }), file.orden.ink[0]])
    expect(canvasRuns(canvas).flat().join('')).toBe(writeCanvas(canvas))
  })
  test('has every thing under an id of its own, the first of two keeping theirs, and loses none', () => {
    const file = {
      nodes: [card('1', { text: 'first' }), card('2'), card('1', { text: 'third' })],
      edges: [
        { id: '1', fromNode: '1', toNode: '2', weight: 3 },
        { id: '1', fromNode: '2', toNode: '1' },
      ],
      orden: { ink: [{ id: '2', tool: 'pen', color: '#000', size: 2, points: [0, 0, 0.5, 0, 0, 0] }] },
    }
    const canvas = read(file)
    expect(canvas.nodes).toMatchObject([{ id: '1', text: 'first' }, { id: '2' }, { text: 'third' }])
    const ids = [...canvas.nodes, ...canvas.edges, ...canvas.ink].map((one) => one.id)
    expect([ids.length, new Set(ids).size]).toEqual([6, 6])
    expect(read(file)).toEqual(canvas)
    expect(parse(writeCanvas(canvas)).edges.map((one) => one.weight)).toEqual([3, undefined])
    const shared = (count: number) => JSON.stringify({ nodes: Array.from({ length: count }, () => card('a')) })
    const many = linearly((count) => readCanvas(shared(count)), 4000)
    expect(many.nodes.map((one) => one.id).slice(0, 4)).toEqual(['a', 'a-card', 'a-card-2', 'a-card-3'])
  })
})

describe('the icon a canvas wears', () => {
  const worn = (text: string, name: string | null, tint: string | null = null) => {
    const edit = canvasIconEdit(text, name, tint)
    return edit === null ? null : appliedEdits(text, [edit])
  }
  test.each([
    ['{"orden":{"icon":"🚀"}}', '🚀'],
    ['{"orden":{"icon":"   "}}', null],
    ['{"orden":{"icon":42}}', null],
    ['not json', null],
  ])('is read off the key that carries the ink: %s', (text, icon) => {
    expect(readCanvas(text).icon).toBe(icon)
  })
  test('is put on, changed and taken off, and nothing else in the file is', () => {
    const vault = {
      nodes: [
        { id: 'b', type: 'excalidraw', ...at },
        { ...card('c'), styleAttributes: { shape: 'pill' } },
      ],
      edges: [{ id: 'e', fromNode: 'b', toNode: 'c' }],
      metadata: { version: '1.0-1.0' },
    }
    const before = `${JSON.stringify(vault, null, '\t')}\n`
    const marked = worn(before, 'rocket', 'violet') ?? ''
    expect(JSON.parse(marked)).toEqual({ ...vault, orden: { version: 1, icon: 'rocket', iconColor: 'violet' } })
    expect(readCanvas(worn(marked, 'rocket', 'teal') ?? '')).toMatchObject({ icon: 'rocket', iconColor: 'teal' })
    expect(readCanvas(worn(marked, 'anchor') ?? '')).toMatchObject({ icon: 'anchor', iconColor: null })
    for (const tint of [null, 'violet']) expect(worn(marked, null, tint)).toBe(before)
    const later = JSON.stringify({ nodes: [], orden: { version: 1, later: [1, 2] } })
    expect(parse(worn(later, 'rocket') ?? '').orden).toEqual({ version: 1, icon: 'rocket', later: [1, 2] })
  })
  test('is no edit where the file says so already, nor on a file that is no canvas', () => {
    expect(canvasIconEdit(blankCanvas(), null)).toBeNull()
    expect(canvasIconEdit(worn('', 'rocket') ?? '', 'rocket')).toBeNull()
    expect(canvasIconEdit('not json at all', 'rocket')).toBeNull()
    expect(canvasIconEdit('[1, 2, 3]', 'rocket')).toBeNull()
  })
})

describe('how closely a stroke is kept', () => {
  const through = (points: InkStroke['points'], unit?: number) =>
    readCanvas(writeCanvas(plane({ ink: [stroke('s', { points, ...(unit ? { unit } : {}) })] }))).ink[0]
  test.each([
    [undefined, undefined, 1.3],
    [4, undefined, 1.3],
    [1 / 4, 1 / 4, 1.28],
    [1 / 32, 1 / 64, 1.2766],
    [1 / 5000, 1 / 64, 1.2766],
  ])('a unit of %s is read back as %s from the decimals alone', (unit, back, x) => {
    const one = through([point(1.27658), point(3, 4)], unit)
    expect([one?.unit, one?.points[0]?.x]).toEqual([back, x])
  })
  test.each([1 / 2, 1 / 5, 1 / 10, 1 / 16, 1 / 32])('whole tenths written at a unit of %s stay so', (unit) => {
    const one = through([point(0.5, 0.2), point(-3, 4)], unit)
    expect(one?.unit).toBeLessThan(1)
    expect(one?.points[0]?.x).toBeCloseTo(0.5, 1)
    expect(one && through(one.points, one.unit)).toEqual(one)
  })
  test('numbers of any length are drawn as they are, and one that is none is no hole', () => {
    const points = [1 / 3, 2 / 3, 0.5, 0, 0, 0, 4, 5, 0.5, 0, 0, 8]
    expect(strokeOf({ ...stroke('s'), points })).not.toHaveProperty('unit')
    expect(through([{ ...point(1), tiltX: NaN }, point(2)])?.points).toEqual([point(1), point(2)])
    expect([0, 1, 0.4449, Number.NaN].map(clampOpacity)).toEqual([0.05, 1, 0.44, 1])
  })
})

test('a fresh id is sixteen hex characters, as Obsidian writes them, and not the last one', () => {
  expect(freshId()).toMatch(/^[0-9a-f]{16}$/)
  expect(new Set(Array.from({ length: 200 }, freshId)).size).toBe(200)
})
test('a ruling steps wider with each size, and as it always did where none is given', () => {
  const steps = (['lines', 'grid', 'dots', 'blank'] as const).map((pattern) =>
    ([undefined, 'small', 'medium', 'large'] as const).map((spacing) => rulingStep(pattern, spacing)),
  )
  expect(steps).toEqual([
    [30, 22, 30, 38],
    [19, 15, 19, 30],
    [19, 15, 19, 30],
    [0, 0, 0, 0],
  ])
})
