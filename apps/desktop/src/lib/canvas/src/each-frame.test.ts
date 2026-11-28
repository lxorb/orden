import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { eachFrame } from './each-frame'

let queued: [number, FrameRequestCallback][] = []
let next = 0
let frame = 0
beforeEach(() => {
  queued = []
  frame = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    next += 1
    queued.push([next, callback])
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queued = queued.filter(([one]) => one !== id)
  })
})
afterEach(() => vi.unstubAllGlobals())
async function runFrame() {
  frame += 1
  const due = queued
  queued = []
  for (const [, callback] of due) {
    callback(frame * 16.7)
    await Promise.resolve()
  }
}

test('a change made by an animation frame is painted in that same frame, every frame', async () => {
  const painted: number[] = []
  const paint = eachFrame(() => painted.push(frame))
  const step = () => {
    requestAnimationFrame(step)
    queueMicrotask(() => paint.now())
  }
  requestAnimationFrame(step)
  for (let one = 0; one < 60; one++) await runFrame()
  expect(painted).toEqual(Array.from({ length: 60 }, (_, one) => one + 1))
})

test('many changes in one frame paint once now and once more on the next frame', async () => {
  let painted = 0
  const paint = eachFrame(() => (painted += 1))
  for (let one = 0; one < 10; one++) paint.now()
  expect(painted).toBe(1)
  await runFrame()
  expect(painted).toBe(2)
  await runFrame()
  expect(painted).toBe(2)
})

test('cancel drops a paint still owed', async () => {
  let painted = 0
  const paint = eachFrame(() => (painted += 1))
  paint.now()
  paint.now()
  paint.cancel()
  await runFrame()
  expect(painted).toBe(1)
})
