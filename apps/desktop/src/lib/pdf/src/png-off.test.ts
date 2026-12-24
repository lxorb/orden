import { beforeEach, expect, test, vi } from 'vitest'

class Away {
  static failing = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  postMessage({ id, picture }: { id: number; picture: { drawn: number } }) {
    queueMicrotask(() => {
      if (Away.failing) this.onerror?.()
      else this.onmessage?.({ data: { id, answer: `away ${picture.drawn}` } })
    })
  }
  terminate() {
    return undefined
  }
}
class Sheet {
  drawn = 0
  getContext() {
    return { fillRect: () => (this.drawn += 1) }
  }
  transferToImageBitmap() {
    const { drawn } = this
    this.drawn = 0
    return { drawn }
  }
  convertToBlob() {
    return Promise.resolve(`here ${this.drawn}`)
  }
}
beforeEach(() => {
  vi.stubGlobal('Worker', Away)
  vi.stubGlobal('OffscreenCanvas', Sheet)
})
test('a picture is encoded by the worker, and drawn again and encoded here when the worker fails', async () => {
  const { pngOf } = await import('./png-off')
  const picture = () => pngOf(9, 4, (drawing) => drawing.fillRect(0, 0, 9, 4))
  expect(await Promise.all([picture(), picture()])).toEqual(['away 1', 'away 1'])
  Away.failing = true
  expect(await picture()).toBe('here 1')
})
