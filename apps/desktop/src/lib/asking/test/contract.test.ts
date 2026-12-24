import { expect, test, vi } from 'vitest'
import { answering, Asking } from '../src/api'

class Away {
  static made: Away[] = []
  sent: { id: number }[] = []
  ended = false
  onmessage: ((event: { data: object }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    Away.made.push(this)
  }
  postMessage(message: { id: number }) {
    this.sent.push(structuredClone(message))
  }
  terminate() {
    this.ended = true
  }
}
test('every question gets an answer, its own or none, whatever becomes of the worker', async () => {
  const start = vi.fn(() => new Away() as unknown as Worker)
  const asking = new Asking<unknown>(start)
  const giving = new AbortController()
  const [first, second, third, uncloneable] = [
    asking.ask({ n: 1 }),
    asking.ask({ n: 2 }),
    asking.ask({ n: 3 }, [], giving.signal),
    asking.ask({ n: () => 4 }),
  ]
  const [away] = Away.made
  expect(await uncloneable).toBeNull()
  giving.abort()
  expect(await third).toBeNull()
  expect(away?.sent.at(-1)).toEqual({ kind: 'drop', id: 3 })
  const late = { close: vi.fn() }
  away?.onmessage?.({ data: { id: 3, answer: late } })
  expect(late.close).toHaveBeenCalledOnce()
  away?.onmessage?.({ data: { id: 2, answer: 'two' } })
  expect(await second).toBe('two')
  asking.end()
  expect([await first, away?.ended]).toEqual([null, true])
  const again = asking.ask({ n: 5 })
  Away.made[1]?.onerror?.()
  expect([await again, await asking.ask({ n: 6 })]).toEqual([null, null])
  expect(start).toHaveBeenCalledTimes(2)
  const none = new Asking(() => {
    throw new Error('no workers here')
  })
  expect(await none.ask({})).toBeNull()
})
test('a worker answers every question it is asked, one it fails at with nothing', async () => {
  class ImageBitmap {}
  vi.stubGlobal('ImageBitmap', ImageBitmap)
  const page = {} as Worker
  const inside = {
    onmessage: null as Away['onmessage'],
    postMessage: (data: object) => page.onmessage?.({ data } as MessageEvent),
  }
  vi.stubGlobal('self', inside)
  answering(({ n }: { n: number }) => {
    if (n > 1) throw new Error('too many')
    return Promise.resolve(n + 1)
  })
  page.postMessage = (data: object) => void queueMicrotask(() => inside.onmessage?.({ data }))
  const asking = new Asking<number>(() => page)
  expect(await Promise.all([asking.ask({ n: 1 }), asking.ask({ n: 2 })])).toEqual([2, null])
})
