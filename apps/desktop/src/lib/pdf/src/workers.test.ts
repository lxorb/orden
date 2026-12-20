import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { loading } from './api'

const LENT_FOR = 10_000
interface Task {
  promise: Promise<unknown>
  destroy: () => Promise<void>
}
const opened = loading as unknown as (library: unknown, data: Uint8Array) => Task
let workers: { destroyed: boolean }[] = []
let next: () => Task
const library = {
  PDFWorker: class {
    destroyed = false
    promise = Promise.resolve()
    constructor() {
      workers.push(this)
    }
    destroy() {
      this.destroyed = true
    }
  },
  getDocument: () => next(),
}
const read = (): Task => ({ promise: Promise.resolve({}), destroy: () => Promise.resolve() })
beforeEach(() => {
  vi.useFakeTimers()
  workers = []
  next = read
})
afterEach(async () => {
  await elapse(LENT_FOR)
  vi.useRealTimers()
})
test('the shared pdf.js worker serves every document open at once, and ends LENT_FOR after the last is destroyed (lxorb/orden-issues#2321)', async () => {
  const first = opened(library, new Uint8Array())
  const second = opened(library, new Uint8Array())
  expect(workers).toHaveLength(1)
  await first.destroy()
  await first.destroy()
  await elapse(LENT_FOR * 2)
  expect(workers[0]?.destroyed).toBe(false)
  await second.destroy()
  await elapse(LENT_FOR - 1)
  expect(workers[0]?.destroyed).toBe(false)
  await elapse(1)
  expect(workers[0]?.destroyed).toBe(true)
  await opened(library, new Uint8Array()).destroy()
  expect(workers).toHaveLength(2)
})
test('a document opened within LENT_FOR of the last one keeps the worker, as one read after another does', async () => {
  await opened(library, new Uint8Array()).destroy()
  await elapse(LENT_FOR - 1)
  const again = opened(library, new Uint8Array())
  await elapse(LENT_FOR * 2)
  expect(workers).toHaveLength(1)
  expect(workers[0]?.destroyed).toBe(false)
  await again.destroy()
  await elapse(LENT_FOR)
  expect(workers[0]?.destroyed).toBe(true)
})
test('a document that fails to load lets the worker go though nobody destroys it', async () => {
  next = () => ({ promise: Promise.reject(new Error('not a PDF')), destroy: () => Promise.resolve() })
  const broken = opened(library, new Uint8Array())
  await broken.promise.catch(() => undefined)
  await elapse(LENT_FOR)
  expect(workers[0]?.destroyed).toBe(true)
})
