import { describe, expect, test } from 'vitest'
import { type Canvas, type CanvasNode, emptyCanvas, type InkStroke, readCanvas, writeCanvas } from './canvas'
import { equal } from './canvas-diff'
import { mergeCanvasFiles, merged, mergedOver } from './canvas-merge'
import { stamped, TOMBSTONE_KEPT } from './canvas-stamp'
import { added, moved as turned, newPage, pagesOf, removed } from './pages'

function card(id: string, text = id, x = 0): CanvasNode {
  return { id, type: 'text', x, y: 0, width: 100, height: 50, text }
}
function stroke(id: string, x = 0): InkStroke {
  const at = { pressure: 0.5, tiltX: 0, tiltY: 0 }
  const points = [
    { ...at, x, y: 0, t: 0 },
    { ...at, x: x + 10, y: 10, t: 8 },
  ]
  return { id, tool: 'pen', color: '#000000', size: 3, points }
}
const plane = (over: Partial<Canvas> = {}): Canvas => ({ ...emptyCanvas(), ...over })
const base = (...ids: string[]) =>
  plane({ nodes: ids.map((id) => card(id)), at: Object.fromEntries(ids.map((id) => [id, 100])) })
const moved = (canvas: Canvas, ...ids: string[]) => ({
  ...canvas,
  nodes: ids.map((id) => canvas.nodes.find((node) => node.id === id)!),
})
const typed = (canvas: Canvas, id: string, text: string) => ({
  ...canvas,
  nodes: canvas.nodes.map((node) => (node.id === id ? card(id, text) : node)),
})
const spoken = (was: string, ours: string, theirs: string) => {
  if (ours === was || ours === theirs) return theirs
  return theirs === was ? ours : `${ours} ${was} ${theirs}`
}
const ids = (canvas: Canvas) => canvas.nodes.map((node) => node.id)
const words = (canvas: Canvas, id: string) => canvas.nodes.find((node) => node.id === id)
function either(ours: Canvas, theirs: Canvas, now = 1000): Canvas {
  const one = merged(ours, theirs, now)
  expect(writeCanvas(merged(theirs, ours, now))).toBe(writeCanvas(one))
  return one
}

describe('stamping an edit', () => {
  const before = stamped(plane(), plane({ nodes: [card('a'), card('b')], ink: [stroke('s')] }), 100)
  test('times what the edit made or changed, and buries what it took away', () => {
    expect(before.at).toEqual({ a: 100, b: 100, s: 100 })
    const [a, b] = before.nodes
    expect(stamped(before, { ...before, nodes: [a!, { ...b!, x: 40 }] }, 200).at).toEqual({ a: 100, b: 200, s: 100 })
    const less = stamped(before, { ...before, nodes: [a!] }, 200)
    expect([less.gone, less.at]).toEqual([{ b: 200 }, { a: 100, s: 100 }])
    const back = stamped(less, { ...less, nodes: [a!, card('b')] }, 300)
    expect([back.gone, back.at.b]).toEqual([{}, 300])
  })
  test.each([100, 40])('of two edits on one device the later one stands, whatever the clock says: %i', (now) => {
    const [first, second] = [typed(before, 'a', 'first'), typed(before, 'a', 'second')]
    const once = stamped(before, first, now)
    const twice = stamped(once, { ...once, nodes: second.nodes }, now)
    expect(words(either(once, twice), 'a')).toMatchObject({ text: 'second' })
    const less = stamped(twice, { ...twice, nodes: twice.nodes.slice(1) }, now)
    expect(ids(either(twice, less))).toEqual(['b'])
    const back = stamped(less, { ...less, nodes: twice.nodes }, now)
    expect(ids(either(less, back))).toEqual(['a', 'b'])
  })
  test('forgets a tombstone older than the window, and times nothing it did not touch', () => {
    const old = plane({ nodes: [card('a')], gone: { ancient: 1 } })
    const after = stamped(old, { ...old, nodes: [...old.nodes, card('b')] }, TOMBSTONE_KEPT + 2)
    expect([after.gone, after.at]).toEqual([{}, { b: TOMBSTONE_KEPT + 2 }])
  })
  test.each([
    ['one carried across others that stay', 'abcde', 'adbce', { d: 200 }],
    ['the bottom one brought to the front', 'abc', 'bca', { a: 200 }],
    ['nothing moved', 'abc', 'abc', undefined],
  ])('records a move even where every thing is the very same one: %s', (_, from, to, expected) => {
    const start = base(...Array.from(from))
    const after = stamped(start, moved(start, ...Array.from(to)), 200)
    expect(after.moved).toEqual(expected)
    expect(after.at).toEqual(start.at)
  })
  test('keeps the very same record of moves until one is made or dropped', () => {
    const start = base('a', 'b', 'c')
    const shifted = stamped(start, moved(start, 'b', 'c', 'a'), 200)
    expect(stamped(shifted, { ...shifted, nodes: [...shifted.nodes, card('d')] }, 300).moved).toBe(shifted.moved)
    expect(stamped(shifted, moved(shifted, 'c', 'a'), 300).moved).toBe(shifted.moved)
    expect(stamped(shifted, moved(shifted, 'b', 'c'), 300).moved).toBeUndefined()
  })
  test('looks at the strokes that were cut, not at all that lies between', () => {
    let asked = 0
    const ink = Array.from({ length: 600 }, (_, at) => ({
      ...stroke(`s${at}`, at),
      get id() {
        asked += 1
        return `s${at}`
      },
    }))
    const start = stamped(plane(), plane({ ink }), 1000)
    asked = 0
    const cut = start.ink.flatMap((one, at) =>
      [3, 300, 596].includes(at) ? [stroke(`s${at}`, at + 0.5), stroke(`piece${at}`, at + 0.7)] : [one],
    )
    const after = stamped(start, { ...start, ink: cut }, 2000)
    expect(asked).toBeLessThanOrEqual(ink.length + 12)
    expect([after.at.s3, after.at.piece300, after.at.s299]).toEqual([2000, 2000, 1000])
    expect([after.gone, after.moved]).toEqual([{}, undefined])
  })
})

test('two things are the same only where every part of them can be compared and is', () => {
  expect(equal({ a: [1, { b: 2 }], c: undefined }, { a: [1, { b: 2 }] })).toBe(true)
  expect(equal(new Map([['a', { b: 1 }]]), new Map([['a', { b: 1 }]]))).toBe(true)
  for (const [one, other] of [
    [new Map([['a', 1]]), new Map([['a', 2]])],
    [new Set([1]), new Set([2])],
    [[], {}],
    [[1], [1, 2]],
    [null, {}],
  ])
    expect(equal(one, other)).toBe(false)
})
describe('merging two copies of a canvas, the same whichever side asks', () => {
  const shared = stamped(plane(), plane({ nodes: [card('a'), card('b')], ink: [stroke('s')] }), 100)
  test('keeps what each side added, cards and strokes', () => {
    const ours = { ...shared, nodes: [...shared.nodes, card('mine')], ink: [...shared.ink, stroke('m', 50)] }
    const theirs = { ...shared, nodes: [...shared.nodes, card('yours')], ink: [...shared.ink, stroke('y', 90)] }
    const both = either(stamped(shared, ours, 200), stamped(shared, theirs, 210))
    expect(ids(both)).toEqual(['a', 'b', 'mine', 'yours'])
    expect(both.ink.map((one) => one.id)).toEqual(['s', 'm', 'y'])
  })
  test('takes the later of two versions of a card, and settles a tie', () => {
    const ours = stamped(shared, typed(shared, 'a', 'ours'), 200)
    const both = either(ours, stamped(shared, typed(shared, 'a', 'theirs'), 300))
    expect([words(both, 'a'), both.at.a]).toMatchObject([{ text: 'theirs' }, 300])
    either(ours, stamped(shared, typed(shared, 'a', 'theirs'), 200))
  })
  test('settles a tie the same on every device, however each one spells its card', () => {
    const spelled = (canvas: Canvas): Canvas => ({
      ...canvas,
      nodes: canvas.nodes.map((node) => Object.fromEntries(Object.entries(node).reverse()) as unknown as CanvasNode),
    })
    const one = stamped(shared, typed(shared, 'a', 'one'), 200)
    const two = stamped(shared, { ...shared, nodes: [card('a', 'two', -5), card('b')] }, 200)
    expect(words(merged(one, spelled(two)), 'a')).toEqual(words(merged(two, spelled(one)), 'a'))
    expect(words(merged(spelled(one), two), 'a')).toEqual(words(merged(spelled(two), one), 'a'))
  })
  test('of a file with a time past counting the next edit still stands', () => {
    const far = readCanvas(writeCanvas({ ...shared, at: { a: 2 ** 60, b: 1 } }))
    const next = readCanvas(writeCanvas(stamped(far, typed(far, 'a', 'next'), 200)))
    expect(words(either(far, next), 'a')).toMatchObject({ text: 'next' })
  })
  test('a file with no times keeps each side’s edit to its own card', () => {
    const file = plane({ nodes: [card('a'), card('b')] })
    const both = either(stamped(file, typed(file, 'b', 'B'), 100), stamped(file, typed(file, 'a', 'A'), 200))
    expect(both.nodes).toMatchObject([{ text: 'A' }, { text: 'B' }])
  })
  test('of a delete and an edit the later one stands, and an edge goes with its card', () => {
    const joined = stamped(shared, { ...shared, edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }] }, 150)
    const less = stamped(joined, { ...joined, nodes: joined.nodes.slice(0, 1) }, 300)
    const gone = either(stamped(joined, typed(joined, 'b', 'early'), 200), less)
    expect([ids(gone), gone.edges, gone.gone.b]).toEqual([['a'], [], 300])
    const kept = either(stamped(joined, typed(joined, 'b', 'late'), 400), less)
    expect(words(kept, 'b')).toMatchObject({ text: 'late' })
  })
  test('a line or a stroke kept over a tombstone keeps its time, merge after merge', () => {
    const nodes = [card('a'), card('b')]
    const kept = { edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }], ink: [stroke('s')] }
    const theirs = plane({ nodes, gone: { e: 500, s: 500 } })
    const once = either(plane({ nodes, ...kept, at: { e: 900, s: 900 } }), theirs)
    expect(either(once, theirs)).toMatchObject({ ...kept, at: { e: 900, s: 900 } })
    const taken = either(plane({ ink: kept.ink, at: { s: 400 } }), plane({ gone: { s: 500 } }))
    expect([taken.ink, taken.at, taken.gone]).toEqual([[], {}, { s: 500 }])
  })
  test('ids an object would answer from its prototype have only the times written for them', () => {
    const before = readCanvas(JSON.stringify({ nodes: [card('constructor'), card('toString')], edges: [] }))
    expect(stamped(before, { ...before, nodes: [...before.nodes, card('a')] }, 100).at).toEqual({ a: 100 })
    const ours = stamped(plane(), plane({ nodes: [card('__proto__'), card('constructor')] }), 100)
    expect(readCanvas(writeCanvas(ours)).at).toEqual(ours.at)
    const both = either(ours, stamped(ours, { ...ours, nodes: [card('constructor', 'typed')] }, 200))
    expect(both.nodes).toMatchObject([{ id: 'constructor', text: 'typed' }])
    expect(Object.entries(both.gone)).toEqual([['__proto__', 200]])
  })
  test.each([
    [{ icon: 'rocket' }, {}, { icon: 'rocket' }],
    [{ icon: 'rocket', iconColor: 'violet' }, { icon: 'rocket' }, { icon: 'rocket', iconColor: 'violet' }],
    [
      { icon: 'anchor', iconColor: 'teal' },
      { icon: 'rocket', iconColor: 'violet' },
      { icon: 'anchor', iconColor: 'teal' },
    ],
  ])('an icon %o beside %o is kept with its own colour', (ours, theirs, kept) => {
    expect(either(plane(ours), plane({ ...theirs, nodes: [card('a')] }))).toMatchObject(kept)
  })
  test('an icon that one side changed or took off is not brought back by the other, nor by one that never heard of it', () => {
    const worn = (icon?: string | null) => {
      const made: Canvas = { ...plane({ nodes: [card('a')] }), iconColor: null }
      if (icon === undefined) delete made.icon
      else made.icon = icon
      return made
    }
    for (const [was, one, other, kept] of [
      ['star', null, 'star', null],
      ['star', 'rocket', 'star', 'rocket'],
      ['star', 'star', undefined, 'star'],
      ['star', null, undefined, null],
      [null, 'star', undefined, 'star'],
      ['star', null, 'rocket', 'rocket'],
    ] as const) {
      const sides = [worn(one), worn(other)] as const
      expect(mergedOver(worn(was), ...sides, spoken, 300).icon).toBe(kept)
      expect(mergedOver(worn(was), sides[1], sides[0], spoken, 300).icon).toBe(kept)
    }
  })
  test('hands back the side that holds something, and of two that hold nothing one and the same', () => {
    const ours = writeCanvas(shared)
    for (const nothing of ['', 'not json', '{}']) {
      expect(mergeCanvasFiles(ours, ours, nothing, spoken)).toBe(ours)
      expect(mergeCanvasFiles(ours, nothing, ours, spoken)).toBe(ours)
      const held = mergeCanvasFiles('', '{"nodes": []}', nothing, spoken)
      expect(mergeCanvasFiles('', nothing, '{"nodes": []}', spoken)).toBe(held)
    }
  })
  test('of files without times, takes what one side did to a card, and picks no side where both did', () => {
    const file = (...nodes: CanvasNode[]) => writeCanvas(plane({ nodes }))
    const settles = (ours: string, theirs: string) => {
      const one = mergeCanvasFiles(file(card('a'), card('b')), ours, theirs, spoken, 300)
      expect(mergeCanvasFiles(file(card('a'), card('b')), theirs, ours, spoken, 300)).toBe(one)
      return one && readCanvas(one).nodes
    }
    expect(settles(file(card('a', 'A'), card('b')), file(card('a'), card('c')))).toEqual([card('a', 'A'), card('c')])
    expect(settles(file(card('a', 'A'), card('b')), file(card('a', 'other'), card('b')))).toEqual([
      card('a', 'A a other'),
      card('b'),
    ])
    expect(settles(file(card('a', 'a', 5), card('b')), file(card('a', 'a', 9), card('b')))).toBeNull()
    expect(settles(file(card('a', 'A'), card('b')), file(card('b')))).toBeNull()
  })
})

describe('with a base, a change is what differs from it, whatever the times say', () => {
  const start = base('a', 'b')
  type Change = 'none' | 'text' | 'x' | 'color' | 'text x' | 'gone'
  const CHANGES: Change[] = ['none', 'text', 'x', 'color', 'text x', 'gone']
  const TIMES = [40, 90, 100, 110, 160]
  const changed = (change: Change, at: number, who: 'left' | 'right'): Canvas => {
    const [x, color] = who === 'left' ? ([50, '1'] as const) : ([90, '2'] as const)
    const plain = card('a', change.includes('text') ? who : 'a', change.includes('x') ? x : 0)
    const node = change === 'color' ? { ...plain, color } : plain
    if (change === 'gone') return { ...start, nodes: [card('b')], at: { b: 100 }, gone: { a: at } }
    return { ...start, nodes: [node, card('b')], at: { a: at, b: 100 } }
  }
  const cases = CHANGES.flatMap((left) => CHANGES.map((right) => [left, right] as const))
  const dated = (change: Change, at: number) => (at === 100 && change !== 'gone' ? 1000 : Math.max(at, 101))
  test.each(cases)('here %s, there %s', (left, right) => {
    for (const [here, there] of TIMES.flatMap((one) => TIMES.map((other) => [one, other] as const))) {
      const [ours, theirs] = [changed(left, here, 'left'), changed(right, there, 'right')]
      const both = mergedOver(start, ours, theirs, spoken, 1000)
      expect(writeCanvas(mergedOver(start, theirs, ours, spoken, 1000))).toBe(writeCanvas(both))
      const node = words(both, 'a')
      for (const side of [start, ours, theirs]) expect(words(merged(both, side, 1000), 'a')).toEqual(node)
      expect(both.at.a ?? both.gone.a).toBeGreaterThanOrEqual(Math.max(here, there))
      const lead = dated(left, here) - dated(right, there)
      const either = <T>(part: string, mine: T, yours: T, was: T): readonly T[] => {
        const [one, other] = [left.includes(part), right.includes(part)]
        if (one && other) return lead > 0 ? [mine] : lead < 0 ? [yours] : [mine, yours]
        return [one ? mine : other ? yours : was]
      }
      const [away, ...others] = [left, right].sort((one) => (one === 'gone' ? -1 : 1))
      if (away === 'gone') {
        const over = left === 'gone' ? -lead : lead
        expect(!!node).toBe(!['none', 'gone'].includes(others[0]!) && over > 0)
        continue
      }
      const said = left.includes('text') && right.includes('text') ? ['left a right'] : null
      expect(said ?? either('text', 'left', 'right', 'a')).toContain(node && 'text' in node && node.text)
      expect(either('x', 50, 90, 0)).toContain(node?.x)
      expect(either<string | undefined>('color', '1', '2', undefined)).toContain(node?.color)
    }
  })
  test.each(cases.filter((sides) => !sides.includes('gone')))('without one, here %s and there %s', (left, right) => {
    for (const [here, there] of TIMES.flatMap((one) => TIMES.map((other) => [one, other] as const))) {
      const [ours, theirs] = [changed(left, here, 'left'), changed(right, there, 'right')]
      const both = writeCanvas(mergedOver(emptyCanvas(), ours, theirs, spoken, 1000))
      for (const [change, word] of [
        [left, 'left'],
        [right, 'right'],
      ] as const) {
        if (change.includes('text')) expect(both).toContain(word)
      }
    }
  })
  test('an order changed on one side stands over the untouched one, whatever its time', () => {
    const three = { ...base('a', 'b', 'c'), moved: { c: 500 } }
    for (const at of [40, 500, 900]) {
      const other = { ...moved(three, 'c', 'a', 'b'), moved: { c: at } }
      for (const both of [
        mergedOver(three, three, other, spoken, 1000),
        mergedOver(three, other, three, spoken, 1000),
      ]) {
        expect(ids(both)).toEqual(['c', 'a', 'b'])
        expect(both.moved?.c).toBeGreaterThan(500)
      }
    }
  })
})

describe('the order of the stack', () => {
  const start = base('a', 'b', 'c')
  const add = (canvas: Canvas, at: number, ...nodes: string[]) =>
    stamped(canvas, { ...canvas, nodes: [...canvas.nodes, ...nodes.map((id) => card(id))] }, at)
  const shift = (at: number, to: string) => stamped(start, moved(start, ...Array.from(to)), at)
  test.each([
    ['a swap', shift(200, 'bac'), start, 'bac'],
    ['one sent to the back', shift(200, 'cab'), start, 'cab'],
    ['one brought to the front, over what came before it', shift(300, 'bca'), add(start, 200, 'x', 'y'), 'bcxya'],
    ['and under what came after it', shift(200, 'bca'), add(start, 300, 'x'), 'bcax'],
    [
      'what each side added, where that side put it',
      stamped(start, { ...start, nodes: [card('m'), ...start.nodes] }, 200),
      add(start, 200, 'n'),
      'mabcn',
    ],
    [
      'the word of the side that moved it later',
      { ...base('b', 'a'), at: { a: 200, b: 100 } },
      base('a', 'b', 'c'),
      'bac',
    ],
    ['a move told of a thing only the other side holds', base('x'), { ...base('y'), moved: { x: 900 } }, 'yx'],
  ])('is kept through a merge: %s', (_, ours, theirs, expected) => {
    const both = either(ours, theirs)
    expect(ids(both).join('')).toBe(expected)
    expect(ids(either(both, theirs)).join('')).toBe(expected)
  })
  test.each([
    [200, 300],
    [400, 300],
  ])('words typed at %i and a move at %i both stand', (type, move) => {
    const both = either(stamped(start, typed(start, 'a', 'typed'), type), shift(move, 'bca'))
    expect(ids(both)).toEqual(['b', 'c', 'a'])
    expect(words(both, 'a')).toMatchObject({ text: 'typed' })
    expect([both.at.a, both.moved]).toEqual([type, { a: move }])
  })
  test('a delete is not outlived by a move made after it', () => {
    const both = either(stamped(start, moved(start, 'b', 'c'), 200), shift(300, 'bca'))
    expect([ids(both), both.moved]).toEqual([['b', 'c'], undefined])
  })
  test.fails('words typed on one side outlive a later drag of a stale copy', () => {
    const dragged = stamped(start, { ...start, nodes: [card('a', 'a', 50), ...start.nodes.slice(1)] }, 300)
    const both = merged(dragged, stamped(start, typed(start, 'a', 'final'), 200), 1000)
    expect(words(both, 'a')).toMatchObject({ text: 'final', x: 50 })
  })
})

describe('a notebook whose pages change on one side while the other writes', () => {
  const below = (id: string) => 40.3 + ((Number(id.split('@')[0]) * 97.61) % 1000)
  function wrote(canvas: Canvas, id: string): Canvas {
    const page = pagesOf(canvas).find((one) => one.id === id.split('@')[1])!
    const point = { pressure: 0.5, tiltX: 0, tiltY: 0 }
    const points = [0, 8].map((t) => ({ ...point, x: page.x + 100 + t, y: page.y + below(id) + t, t }))
    return { ...canvas, ink: [...canvas.ink, { ...stroke(id), points }] }
  }
  const written = (canvas: Canvas) =>
    canvas.ink.map(({ id, points }) => {
      const at = points[0]!
      const page = pagesOf(canvas).find((one) => at.y >= one.y && at.y < one.y + one.height)
      return { id, page: page?.id, off: Math.abs(at.y - (page?.y ?? 0) - below(id)) > 0.5 }
    })
  const START = Array.from({ length: 5 }, (_, at) => at).reduce<Canvas>(
    (canvas, at) => {
      const more = added(canvas).canvas
      return stamped(canvas, wrote(more, `${at}@${pagesOf(more).at(-1)!.id}`), 100 + at)
    },
    { ...emptyCanvas(), nodes: [newPage()] },
  )
  function changed(roll: () => number, from: number, first: number): Canvas {
    let canvas = START
    for (let step = 0; step < 4; step++) {
      const pages = pagesOf(canvas)
      const { id } = pages[roll() % pages.length]!
      const way = roll() % 6
      const rubbed = roll() % 5
      const next =
        way === 0
          ? added(canvas, id).canvas
          : way === 1
            ? removed(canvas, id)
            : way === 2
              ? turned(canvas, id, roll() % pages.length)
              : way === 3
                ? { ...canvas, ink: canvas.ink.filter((_, at) => at !== rubbed) }
                : wrote(canvas, `${first + step}@${id}`)
      canvas = stamped(canvas, next, from + step * 100)
    }
    return canvas
  }
  test('leaves every stroke on its page, whatever the order of both', () => {
    let seed = 11
    const roll = () => (seed = (seed * 16807) % 2147483647) >> 4
    const old = new Set(START.ink.map((one) => one.id))
    for (let turn = 0; turn < 400; turn++) {
      const [ours, theirs] = [changed(roll, 1000 + (turn % 3) * 400, 10), changed(roll, 1400, 20)]
      const together = either(ours, theirs, 5000)
      const base = writeCanvas(START)
      const files = readCanvas(mergeCanvasFiles(base, writeCanvas(ours), writeCanvas(theirs), spoken, 5000)!)
      const [mine, yours] = [new Set(ours.ink.map((one) => one.id)), new Set(theirs.ink.map((one) => one.id))]
      const wanted = [...new Set([...mine, ...yours])].filter((id) => !old.has(id) || (mine.has(id) && yours.has(id)))
      for (const canvas of [ours, theirs, together, files]) {
        for (const one of written(canvas)) expect(one).toEqual({ id: one.id, page: one.id.split('@')[1], off: false })
      }
      for (const canvas of [together, files]) expect(canvas.ink.map((one) => one.id).sort()).toEqual(wanted.sort())
    }
  })
})
describe('what another app wrote in a canvas', () => {
  const drawing = (id = 'x', x = 100) => ({ id, type: 'excalidraw', x, y: 0, width: 200, height: 100 })
  const pill = { ...card('c', 'hello'), styleAttributes: { shape: 'pill' } }
  const file = (nodes: object[], more: object = {}) => JSON.stringify({ nodes, edges: [], ...more })
  const written = writeCanvas(
    readCanvas(
      file([drawing(), pill], {
        edges: [{ id: 'e', fromNode: 'x', toNode: 'c' }],
        metadata: null,
        orden: { version: 1, at: { c: 100 }, later: true },
      }),
    ),
  )
  interface File {
    nodes: { id: string; x: number; styleAttributes?: { shape: string } }[]
    edges: { id: string }[]
    metadata?: unknown
    orden: { later?: boolean }
  }
  const outside = (edit: (file: File) => void) => {
    const parsed = JSON.parse(written) as File
    edit(parsed)
    return JSON.stringify(parsed, null, '\t')
  }
  const both = (ours: string, theirs: string) => {
    const one = mergeCanvasFiles(written, ours, theirs, spoken, 300)
    expect(mergeCanvasFiles(written, theirs, ours, spoken, 300)).toBe(one)
    return one ?? ''
  }
  const parse = (text: string) => JSON.parse(text) as File
  const names = (text: string) => parse(text).nodes.map((node) => node.id)
  const shifted = outside((parsed) => {
    for (const node of parsed.nodes) {
      if (node.id === 'x') node.x = 50
      else node.styleAttributes = { shape: 'square' }
    }
  })
  const thrown = outside((parsed) => {
    parsed.nodes = parsed.nodes.filter((one) => one.id !== 'x')
    parsed.edges = []
  })
  test('is kept from whichever side held it, in one order for both', () => {
    const merged = parse(both(written, file([card('c', 'hello'), card('d'), drawing('z')])))
    expect(merged.nodes.map((node) => node.id).sort()).toEqual(['c', 'd', 'x', 'z'])
    expect(merged.nodes.find((node) => node.id === 'x')).toEqual(drawing())
    expect(merged.nodes.find((node) => node.id === 'c')?.styleAttributes).toEqual({ shape: 'pill' })
    expect(merged.edges.map((edge) => edge.id)).toEqual(['e'])
    expect([merged.metadata, merged.orden.later]).toEqual([null, true])
    expect(names(both(file([drawing()]), file([card('c')]))).sort()).toEqual(['c', 'x'])
    expect(names(both(file([drawing('y'), drawing()]), file([drawing(), drawing('z')]))).sort()).toEqual([
      'x',
      'y',
      'z',
    ])
  })
  test('is a change of its own when an earlier version is brought back', () => {
    const [now, back] = [readCanvas(shifted), readCanvas(written)]
    expect(writeCanvas({ ...stamped(now, back, 500), at: back.at })).toBe(written)
    expect(stamped(now, readCanvas(shifted), 500)).toBe(now)
  })
  test('and goes with the card it hung on', () => {
    const merged = parse(both(written, file([drawing()], { orden: { version: 1, gone: { c: 250 } } })))
    expect([merged.nodes.map((node) => node.id), merged.edges]).toEqual([['x'], []])
  })
  test('is changed or thrown away as that app left it, also against a copy that never saw it', () => {
    const changed = both(written, shifted)
    for (const text of [changed, both(changed, written)]) {
      expect(parse(text).nodes.find((node) => node.id === 'x')?.x).toBe(50)
      expect(parse(text).nodes.find((node) => node.id === 'c')?.styleAttributes).toEqual({ shape: 'square' })
    }
    const less = both(written, thrown)
    for (const text of [less, both(less, written)]) {
      expect([names(text), parse(text).edges]).toEqual([['c'], []])
    }
  })
  test('is kept where one side threw it away and the other changed it: it was still wanted', () => {
    expect(parse(both(thrown, shifted)).nodes.find((node) => node.id === 'x')?.x).toBe(50)
  })
})
