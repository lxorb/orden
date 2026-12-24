import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { type Canvas, emptyCanvas, type InkStroke, packed, type PageNode, unpacked } from '@orden/markdown/canvas'
import { added, moved, newPage, pageAt, pagesOf, removed } from '@orden/markdown/pages'
import { stamped } from '@orden/markdown/canvas-stamp'
import { planeOf, pushPlane, readPlane, rootsOf, seedPlane } from './plane'
import { take } from './take'
import { walked } from './walk'

type Change = (canvas: Canvas) => Canvas
const below = (id: string) => 40 + ((Number(id.split('@')[0]) * 97) % 1000)
function wrote(canvas: Canvas, id: string): Canvas {
  const page = pagesOf(canvas).find((one) => one.id === id.split('@')[1])!
  const point = { pressure: 0.5, tiltX: 0, tiltY: 0 }
  const points = [0, 8].map((t) => ({ ...point, x: page.x + 100 + t, y: page.y + below(id) + t, t }))
  return { ...canvas, ink: [...canvas.ink, { id, tool: 'pen', color: '#000000', size: 3, points }] }
}
const START = Array.from({ length: 5 }, (_, at) => at).reduce<Canvas>(
  (canvas, at) => {
    const more = added(canvas).canvas
    return stamped(canvas, wrote(more, `${at}@${pagesOf(more).at(-1)!.id}`), 100 + at)
  },
  { ...emptyCanvas(), nodes: [newPage()] },
)
const filled = (many: number): Canvas =>
  Array.from({ length: many - START.ink.length }, (_, at) => at).reduce<Canvas>(
    (canvas, at) => stamped(canvas, wrote(canvas, `${9000 + at}@${pagesOf(canvas)[at % 6]!.id}`), 200 + at),
    START,
  )
class Device {
  readonly doc = new Y.Doc()
  private readonly history = new Y.UndoManager(rootsOf(this.doc), { trackedOrigins: new Set(['here']) })
  constructor(
    client: number,
    public canvas: Canvas = START,
  ) {
    this.doc.clientID = 99
    seedPlane(this.doc, canvas)
    this.doc.clientID = client
    this.doc.on('afterTransaction', (turn: Y.Transaction) => {
      if (turn.origin === 'here' || turn.origin === null) return
      const ids = new Set<string>()
      for (const [type, keys] of turn.changed) {
        for (const key of type._item ? [type._item.parentSub] : keys) if (key !== null) ids.add(key)
      }
      this.canvas = this.read(ids)
    })
  }
  read(ids?: ReadonlySet<string>): Canvas {
    return ids ? readPlane(this.doc, this.canvas, ids) : readPlane(this.doc)
  }
  edit(change: Change, now: number) {
    const before = this.canvas
    this.canvas = stamped(before, change(before), now)
    this.history.stopCapturing()
    this.write(before, this.canvas)
  }
  walk(way: 'undo' | 'redo') {
    walked(this.doc, this.history, way, 'walked')
  }
  protected write(before: Canvas, after: Canvas) {
    this.doc.transact(() => pushPlane(this.doc, before, after), 'here')
  }
}
class OldDevice extends Device {
  override read(): Canvas {
    const rows = [...planeOf(this.doc)].sort(([, one], [, other]) => Number(one.get('z')) - Number(other.get('z')))
    const fields = rows.map(([, record]) => record.toJSON())
    const nodes = fields.filter((one) => one.type === 'page') as PageNode[]
    const ink = fields.filter((one) => 'points' in one) as (Omit<InkStroke, 'points'> & { points: number[] })[]
    return { ...emptyCanvas(), nodes, ink: ink.map((one) => ({ ...one, points: unpacked(one.points) })) }
  }
  protected override write(before: Canvas, after: Canvas) {
    this.doc.transact(() => this.writeOld(before, after), 'here')
  }
  private writeOld(before: Canvas, after: Canvas) {
    const plane = planeOf(this.doc)
    pushPlane(this.doc, { ...before, nodes: [] }, { ...after, nodes: [], ink: before.ink })
    const kept = new Set([...after.nodes, ...after.ink].map((one) => one.id))
    for (const { id } of [...before.nodes, ...before.ink]) if (!kept.has(id)) plane.delete(id)
    for (const [z, thing] of [...after.nodes, ...after.ink].entries()) {
      const fields = { ...thing, ...('points' in thing ? { points: packed(thing), kind: 'ink' } : { kind: 'node' }), z }
      const record = plane.get(thing.id) ?? plane.set(thing.id, new Y.Map())
      const was = record.toJSON()
      const differs = Object.entries(fields).filter(
        ([key, value]) => JSON.stringify(was[key]) !== JSON.stringify(value),
      )
      for (const [key, value] of differs) record.set(key, value)
      if (differs.some(([key]) => key !== 'z')) record.delete('on')
    }
  }
}
function meet(one: Device, other: Device) {
  const first = Y.encodeStateAsUpdate(one.doc, Y.encodeStateVector(other.doc))
  const second = Y.encodeStateAsUpdate(other.doc, Y.encodeStateVector(one.doc))
  Y.applyUpdate(other.doc, first, 'room')
  Y.applyUpdate(one.doc, second, 'room')
}
const lying = (canvas: Canvas) =>
  canvas.ink.map(({ id, points }) => {
    const at = points[0]!
    const page = pageAt(pagesOf(canvas), at)
    return { id, page: page?.id, down: Math.round(at.y - (page?.y ?? 0)) }
  })
const right = (canvas: Canvas) =>
  canvas.ink.map(({ id }) => ({ id, page: id.split('@')[1], down: Math.round(below(id)) }))
let seed = 7
const roll = (to: number) => ((seed = (seed * 16807) % 2147483647) >> 4) % to
let fresh = 10
function anything(takes = true): Change {
  const [way, one, to] = [roll(takes ? 7 : 5), roll(50), roll(50)]
  return (canvas) => {
    const pages = pagesOf(canvas)
    const { id } = pages[one % pages.length]!
    if (way === 0) return added(canvas, id).canvas
    if (way === 1) return moved(canvas, id, to % pages.length)
    if (way < 5) return way === 4 ? recoloured(canvas, one) : wrote(canvas, `${fresh++}@${id}`)
    return way === 5 ? removed(canvas, id) : { ...canvas, ink: canvas.ink.filter((_, at) => at !== one % 5) }
  }
}
const recoloured = (canvas: Canvas, one: number): Canvas => ({
  ...canvas,
  ink: canvas.ink.map((line, at) => (at === one % canvas.ink.length ? { ...line, color: '#ff0000' } : line)),
})
function apart(one: Device, other: Device, changes: (at: number) => [Change, Change]) {
  for (let step = 0; step < 3; step++) {
    const [here, there] = changes(step)
    one.edit(here, 1000 + step * 100)
    other.edit(there, 1050 + step * 100)
  }
}
const drawn = ({ canvas }: Device) => new Set(canvas.ink.map((one) => one.id))
describe('strokes on pages that change in a room', () => {
  test('stay on their page, nothing new is lost and no page lies on another, between two devices', () => {
    for (let turn = 0; turn < 60; turn++) {
      const [one, other] = [new Device(1 + (turn % 2) * 2), new Device(2)]
      for (let round = 0; round < 2; round++) {
        const was = drawn(one)
        apart(one, other, () => [anything(), anything()])
        const [mine, theirs] = [drawn(one), drawn(other)]
        meet(one, other)
        const wanted = [...new Set([...mine, ...theirs])].filter(
          (id) => !was.has(id) || (mine.has(id) && theirs.has(id)),
        )
        for (const canvas of [one.canvas, other.canvas, one.read()]) {
          expect(lying(canvas)).toEqual(right(canvas))
          expect(canvas.ink.map(({ id }) => id).sort()).toEqual(wanted.sort())
          expect(canvas).toEqual(one.canvas)
        }
      }
    }
  })
  test('written by this version stay on their page while an older one changes pages, on either side', () => {
    for (let turn = 0; turn < 60; turn++) {
      const [now, old] = [new Device(1 + (turn % 2) * 2), new OldDevice(2)]
      const pagesOnly = () => [added, moved][roll(2)]!
      apart(now, old, () => {
        const [page, to, way] = [roll(5), roll(5), pagesOnly()]
        return [
          (canvas) => wrote(canvas, `${fresh++}@${pagesOf(canvas)[page]!.id}`),
          (canvas) => {
            const { id } = pagesOf(canvas)[page]!
            return way === added ? added(canvas, id).canvas : moved(canvas, id, to)
          },
        ]
      })
      meet(now, old)
      expect(lying(now.canvas)).toEqual(right(now.canvas))
      expect(now.read()).toEqual(now.canvas)
    }
  })
  test('lie where the last one put them when an older version and this one take turns', () => {
    for (let turn = 0; turn < 40; turn++) {
      const pair = [new Device(1), new OldDevice(2)] as const
      for (let step = 0; step < 6; step++) {
        pair[roll(2)]!.edit(anything(), 1000 + step * 100)
        meet(...pair)
        for (const { canvas } of pair) expect(lying(canvas)).toEqual(right(canvas))
      }
    }
  })
  test('bring back no page that another app took out of the file and left them behind', () => {
    const [one, other] = [new Device(1), new Device(2)]
    const last = pagesOf(START)[5]!.id
    one.edit((canvas) => wrote(canvas, `7@${last}`), 1000)
    one.edit((canvas) => ({ ...canvas, nodes: canvas.nodes.filter((node) => node.id !== last) }), 1100)
    meet(one, other)
    for (const canvas of [one.read(), other.canvas]) {
      expect(pagesOf(canvas)).toHaveLength(5)
      expect(canvas.ink).toEqual(one.canvas.ink)
    }
  })
  test.each([5, 60])('keep the page they were written on when its adding is taken back, among %i', (many) => {
    const start = filled(many)
    const [one, other] = [new Device(1, start), new Device(2, start)]
    one.edit((canvas) => added(canvas, pagesOf(canvas)[1]!.id).canvas, 1000)
    meet(one, other)
    other.edit((canvas) => wrote(canvas, `7@${pagesOf(canvas)[2]!.id}`), 1100)
    meet(one, other)
    one.walk('undo')
    meet(one, other)
    for (const canvas of [one.canvas, other.canvas, one.read()]) {
      expect(pagesOf(canvas)).toHaveLength(7)
      expect(lying(canvas)).toEqual(right(canvas))
    }
  })
  test('come back whole when the erasing is taken back after their page moved elsewhere', () => {
    const start = filled(30)
    const [one, other] = [new Device(1, start), new Device(2, start)]
    one.edit((canvas) => ({ ...canvas, ink: canvas.ink.slice(7) }), 1000)
    other.edit((canvas) => moved(canvas, pagesOf(canvas)[1]!.id, 4), 1100)
    meet(one, other)
    one.walk('undo')
    meet(one, other)
    for (const canvas of [one.canvas, other.canvas, one.read()]) {
      expect(canvas.ink).toHaveLength(30)
      expect(lying(canvas)).toEqual(right(canvas))
    }
  })
  test('go with a page that moved while another deleted it and took that back', () => {
    const start = filled(30)
    const pages = pagesOf(start).map((page) => page.id)
    for (let turn = 0; turn < 36; turn++) {
      const [one, other] = [new Device(1, start), new Device(2, start)]
      one.edit((canvas) => moved(canvas, pages[2]!, turn % 6), 1000)
      other.edit((canvas) => removed(canvas, pages[2]!), 1100)
      other.walk('undo')
      other.edit((canvas) => added(canvas, pages[Math.floor(turn / 6)]).canvas, 1200)
      const [first, second] = [one, other].map(({ doc }) => Y.encodeStateAsUpdate(doc))
      take(one.doc, second!, 'room')
      take(other.doc, first!, 'room')
      for (let round = 0; round < 2; round++) meet(one, other)
      for (const canvas of [one.canvas, other.canvas, one.read()]) expect(lying(canvas)).toEqual(right(canvas))
    }
  })
  test('go along with the pages they bring back when two devices between them took every page out', () => {
    const pages = pagesOf(START).map((page) => page.id)
    const [one, other] = [new Device(1), new Device(2)]
    for (const [at, device] of [one, other].entries()) {
      const kept = pages[at === 0 ? 4 : 1]!
      for (const id of [...pages].reverse()) if (id !== kept) device.edit((canvas) => removed(canvas, id), 1000)
      device.edit((canvas) => wrote(canvas, `${7 + at}@${kept}`), 1100)
    }
    meet(one, other)
    expect(pages.some((id) => planeOf(one.doc).has(id))).toBe(false)
    for (const canvas of [one.canvas, other.canvas, one.read()]) {
      expect(pagesOf(canvas)).toHaveLength(2)
      expect(lying(canvas)).toEqual(right(canvas))
    }
  })
  test('stay on their page through undo and redo of what changed the pages, on both devices', () => {
    for (let turn = 0; turn < 80; turn++) {
      const start = filled(turn % 2 ? 5 : 30)
      const pair = [new Device(1 + (turn % 4 < 2 ? 0 : 2), start), new Device(2, start)] as const
      for (let step = 0; step < 12; step++) {
        const [one, way] = [pair[roll(2)]!, roll(6)]
        if (way < 3) one.edit(anything(), 1000 + step * 100)
        else if (way < 5) one.walk(way === 3 ? 'undo' : 'redo')
        else meet(...pair)
        expect(lying(one.canvas)).toEqual(right(one.canvas))
        const { nodes, ink } = one.read()
        expect([nodes, ink]).toEqual([one.canvas.nodes, one.canvas.ink])
      }
      meet(...pair)
      for (const { canvas } of pair) expect(lying(canvas)).toEqual(right(canvas))
    }
  })
})
