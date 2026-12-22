import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { TheirCursors } from './api'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
function watched() {
  let here: { id: number; said: Record<string, unknown> }[] = []
  let shown: number[] = []
  const show = () => (shown = theirs.moving(here, 'caret').map((one) => one.id))
  const theirs = new TheirCursors(show)
  return {
    says(id: number, caret: unknown) {
      here = [...here.filter((one) => one.id !== id), { id, said: structuredClone({ caret }) }]
      show()
    },
    leaves(id: number) {
      here = here.filter((one) => one.id !== id)
      show()
    },
    shown: () => shown,
  }
}
test('a cursor that was already there is not shown until it moves', () => {
  const room = watched()
  room.says(1, { head: 3 })
  expect(room.shown()).toEqual([])
  room.says(1, { head: 3 })
  expect(room.shown()).toEqual([])
  room.says(1, { head: 4 })
  expect(room.shown()).toEqual([1])
})
test('a cursor renewed without moving, as an older build sends it, goes after a minute', async () => {
  const room = watched()
  room.says(1, undefined)
  room.says(1, { head: 3 })
  for (let quarter = 0; quarter < 3; quarter++) {
    await elapse(15_000)
    room.says(1, { head: 3 })
    expect(room.shown()).toEqual([1])
  }
  await elapse(15_000)
  expect(room.shown()).toEqual([])
  room.says(1, { head: 3 })
  expect(room.shown()).toEqual([])
  room.says(1, { head: 9 })
  expect(room.shown()).toEqual([1])
})
test('each cursor goes by itself when its sender falls silent, and nothing is left waiting', async () => {
  const room = watched()
  for (const id of [1, 2]) room.says(id, null)
  room.says(1, { head: 1 })
  await elapse(30_000)
  room.says(2, { head: 2 })
  await elapse(30_000)
  expect(room.shown()).toEqual([2])
  await elapse(30_000)
  expect(room.shown()).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
})
test('a cursor taken back goes at once, and one whose sender left and came back waits for a move', () => {
  const room = watched()
  room.says(1, null)
  room.says(1, { head: 3 })
  room.says(1, null)
  expect(room.shown()).toEqual([])
  room.says(1, { head: 3 })
  expect(room.shown()).toEqual([1])
  room.leaves(1)
  room.says(1, { head: 3 })
  expect(room.shown()).toEqual([])
})
