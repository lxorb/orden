import { expect, test, vi } from 'vitest'
import { type Canvas, emptyCanvas, type InkStroke } from '@orden/markdown/canvas'
import { type Box, BoxIndex, overlaps, reach, strokeBox } from '../src/api'

const stroke = (id: string, x: number, y: number, wide = 20, tall = 8): InkStroke => ({
  id,
  tool: 'pen',
  color: 'ink',
  size: 3,
  points: [
    { x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 },
    { x: x + wide, y: y + tall, pressure: 0.5, tiltX: 0, tiltY: 0, t: 10 },
  ],
})
const ids = (strokes: readonly InkStroke[]): string[] => strokes.map((one) => one.id).sort()
function numbers(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31
    return state / 2 ** 31
  }
}

test('the strokes near a part of the plane are those a walk of every stroke finds, each once, as strokes come and go', () => {
  const next = numbers(7)
  const place = () => next() * 6000 - 3000
  const huge = stroke('huge', -4e8, -4e8, 8e8, 8e8)
  let ink = [huge, stroke('far', 9e6, 9e6)]
  for (let one = 0; one < 600; one++) {
    ink.push(one % 37 ? stroke(`s${one}`, place(), place()) : stroke(`s${one}`, place(), place(), 1500, 900))
  }
  const index = new BoxIndex(strokeBox)
  const asks: Box[] = [
    { x: -1e7, y: -1e7, width: 2e7, height: 2e7 },
    { x: 5e8, y: 5e8, width: 256, height: 256 },
  ]
  for (let ask = 0; ask < 80; ask++) {
    asks.push({ x: place(), y: place(), width: 5 + next() * 2000, height: 5 + next() * 2000 })
  }
  for (const [at, box] of asks.entries()) {
    expect(ids(index.near(ink, box))).toEqual(ids(ink.filter((one) => overlaps(strokeBox(one), box))))
    ink = ink.filter((one) => one !== huge || at < 40).filter(() => next() > 0.01)
    ink.push(stroke(`new${at}`, place(), place()), stroke(`brief${at}`, place(), place()))
    index.follow(ink)
    index.file(at % 3)
    ink = ink.filter((one) => one.id !== `brief${at}`)
  }
})
test('what a group carries is found again without filing everything anew, for the last plane asked about alone', () => {
  const filed = vi.spyOn(BoxIndex.prototype, 'file')
  const plane = (): Canvas => ({
    ...emptyCanvas(),
    nodes: [{ id: 'g', type: 'group', x: 0, y: 0, width: 400, height: 400 }],
    ink: [stroke('inside', 10, 10)],
  })
  const asked = (on: Canvas) => {
    filed.mockClear()
    expect([...reach(on, ['g'])]).toEqual(['g', 'inside'])
    return filed.mock.results.reduce((sum, one) => sum + Number(one.value), 0)
  }
  const [one, other] = [plane(), plane()]
  expect([one, one, other, one].map(asked)).toEqual([2, 0, 2, 2])
  filed.mockRestore()
})
