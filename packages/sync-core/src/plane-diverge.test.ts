import { type Canvas, type CanvasNode, emptyCanvas } from '@orden/markdown/canvas'
import { describe, expect, test } from 'vitest'
import { divergePlane, mergedPlane } from './plane-diverge'

const LOCAL_NEWER = { local: 2, remote: 1 }
const REMOTE_NEWER = { local: 1, remote: 2 }
function card(id: string, text: string, fields: Partial<CanvasNode> = {}): CanvasNode {
  return { id, type: 'text', text, x: 0, y: 0, width: 200, height: 100, ...fields } as CanvasNode
}
function plane(...nodes: CanvasNode[]): Canvas {
  return { ...emptyCanvas(), nodes }
}
function textOf(canvas: Canvas | null, id: string): string | undefined {
  const node = canvas?.nodes.find((one) => one.id === id)
  return node && 'text' in node ? node.text : undefined
}
describe('divergePlane', () => {
  test('one side moved a card, the other recoloured it: both stand, silently', () => {
    const base = plane(card('a', 'Idea'))
    const local = plane(card('a', 'Idea', { x: 300 }))
    const remote = plane(card('a', 'Idea', { color: '4' }))
    const result = divergePlane(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('clean')
    expect(result.resolution?.nodes[0]).toMatchObject({ x: 300, color: '4' })
  })
  test('a colour taken away on one side stays away while the other side moves the card', () => {
    const base = plane(card('a', 'Idea', { color: '2' }))
    const result = divergePlane(
      base,
      plane(card('a', 'Idea')),
      plane(card('a', 'Idea', { color: '2', y: 50 })),
      REMOTE_NEWER,
    )
    expect(result.resolution?.nodes[0]).toMatchObject({ y: 50 })
    expect(result.resolution?.nodes[0]).not.toHaveProperty('color')
  })
  test('both moved one card: the newer place, and no question', () => {
    const base = plane(card('a', 'Idea'))
    const result = divergePlane(
      base,
      plane(card('a', 'Idea', { x: 100 })),
      plane(card('a', 'Idea', { x: 900 })),
      REMOTE_NEWER,
    )
    expect(result.verdict).toBe('minor')
    expect(result.resolution?.nodes[0]).toMatchObject({ x: 900 })
  })
  test("both edited a card's text in different places: merged like prose", () => {
    const base = plane(card('a', 'The first line.\n\nThe second line.'))
    const local = plane(card('a', 'The first line, edited.\n\nThe second line.'))
    const remote = plane(card('a', 'The first line.\n\nThe second line, edited.'))
    const result = divergePlane(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('minor')
    expect(textOf(result.resolution, 'a')).toBe('The first line, edited.\n\nThe second line, edited.')
  })
  test('a card new on both sides keeps the words only one of them has', () => {
    const result = divergePlane(
      plane(),
      plane(card('a', 'The plan')),
      plane(card('a', 'The plan, longer')),
      LOCAL_NEWER,
    )
    expect(textOf(result.resolution, 'a')).toBe('The plan, longer')
  })
  test("both rewrote a card's sentence: it asks", () => {
    const base = plane(card('a', 'We should ship the release on Monday after the review.'))
    const local = plane(card('a', 'Let us hold the release until every reviewer has signed off.'))
    const remote = plane(card('a', 'The release goes out Friday morning, whatever they say.'))
    const result = divergePlane(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('diverged')
    expect(result.resolution).toBeNull()
    expect(result.overlaps).toEqual([{ id: 'a', field: 'text', newer: 'local', asks: true }])
  })
  test.each(['Buy milk!', 'Buy milk and eggs and bread and cheese'])(
    'a card deleted on one side in which the other wrote stays, without a question: %s',
    (text) => {
      const [base, written] = [plane(card('a', 'Buy milk')), plane(card('a', text))]
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        for (const result of [
          divergePlane(base, plane(), written, times),
          divergePlane(base, written, plane(), times),
        ]) {
          expect(result.verdict).toBe('clean')
          expect(textOf(result.resolution, 'a')).toBe(text)
        }
      }
    },
  )
  test.each([undefined, 'was'])('an arrow whose label one side wrote stays with its cards: before %s', (was) => {
    const arrow = (label?: string) => ({ id: 'e', fromNode: 'a', toNode: 'b', ...(label ? { label } : {}) })
    const cards = plane(card('a', 'A'), card('b', 'B'))
    const labelled = { ...cards, edges: [arrow('new')] }
    for (const base of [cards, { ...cards, edges: [arrow(was)] }]) {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        const { resolution } = divergePlane(base, labelled, plane(card('b', 'B')), times)
        expect(resolution?.edges).toEqual(labelled.edges)
        expect(resolution?.nodes.map((node) => node.id).sort()).toEqual(['a', 'b'])
      }
    }
  })
  test('a card deleted on one side and nudged on the other: the newer side decides', () => {
    const base = plane(card('a', 'Buy milk'))
    const nudged = plane(card('a', 'Buy milk', { x: 10 }))
    expect(divergePlane(base, plane(), nudged, LOCAL_NEWER).resolution?.nodes).toEqual([])
    expect(divergePlane(base, plane(), nudged, REMOTE_NEWER).resolution?.nodes).toHaveLength(1)
  })
})
type Step = (canvas: Canvas, side: string) => Canvas
const onA =
  (fields: (side: string) => object): Step =>
  (canvas, side) => ({
    ...canvas,
    nodes: canvas.nodes.map((one) => (one.id === 'a' ? { ...one, ...fields(side) } : one)),
  })
const without =
  (id: string): Step =>
  (canvas) => ({
    ...canvas,
    nodes: canvas.nodes.filter((one) => one.id !== id),
    edges: canvas.edges.filter((one) => ![one.id, one.fromNode, one.toNode].includes(id)),
  })
const STEPS: Step[] = [
  (canvas) => canvas,
  onA((side) => ({ x: side === 'left' ? 5 : 7 })),
  onA((side) => ({ text: `Idea ${side}` })),
  without('a'),
  without('b'),
  without('e'),
  (canvas, side) => ({ ...canvas, nodes: [...canvas.nodes, card(`${side}-card`, side)] }),
  (canvas, side) =>
    ['a', 'b'].every((id) => canvas.nodes.some((one) => one.id === id))
      ? { ...canvas, edges: [...canvas.edges, { id: `${side}-edge`, fromNode: 'b', toNode: 'a' }] }
      : canvas,
]
test('of any two edits on each side mergedPlane keeps every new card, word and edge that still has its ends, and once', () => {
  const base: Canvas = {
    ...plane(card('a', 'Idea'), card('b', 'Old')),
    edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }],
  }
  const edited = (side: string) => STEPS.flatMap((one) => STEPS.map((then) => then(one(base, side), side)))
  const ids = (canvas: Canvas) => [...canvas.nodes, ...canvas.edges].map((one) => one.id).sort()
  for (const local of edited('left')) {
    for (const remote of edited('right')) {
      const merged = mergedPlane(base, local, remote)
      const [mine, theirs, there] = [ids(local), ids(remote), ids(merged)]
      const nodes = merged.nodes.map((one) => one.id)
      const ends = new Map([...local.edges, ...remote.edges].map((one) => [one.id, [one.fromNode, one.toNode]]))
      const stands = (id: string) => (ends.get(id) ?? []).every((end) => nodes.includes(end))
      expect(there).toEqual([...new Set(there)])
      expect(ids(mergedPlane(base, remote, local))).toEqual(there)
      expect(mergedPlane(local, local, merged)).toEqual(merged)
      for (const id of new Set([...mine, ...theirs])) {
        const kept = mine.includes(id) && theirs.includes(id)
        if ((kept || !ids(base).includes(id)) && stands(id)) expect(there).toContain(id)
        if (there.includes(id)) expect(stands(id)).toBe(true)
      }
      for (const [canvas, word] of [
        [local, 'left'],
        [remote, 'right'],
      ] as const) {
        if (textOf(canvas, 'a')?.includes(word)) expect(textOf(merged, 'a')?.split(word)).toHaveLength(2)
      }
    }
  }
})
