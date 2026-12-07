import { beforeEach, expect, test, vi } from 'vitest'

const sent: unknown[] = []
class Away {
  static failing = false
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(said: { id: number; picture: { width: number }; as: string }, moved: unknown[]) {
    sent.push({ id: said.id, moved: moved.length })
    queueMicrotask(() => {
      if (Away.failing) this.onerror?.()
      else
        this.onmessage?.({
          data: {
            id: said.id,
            png:
              said.as === 'bytes'
                ? new Uint8Array([said.picture.width]).buffer
                : `data:image/png;base64,${said.picture.width}`,
          },
        } as MessageEvent)
    })
  }
  terminate() {
    sent.push('ended')
  }
}
function canvas(width: number) {
  return {
    width,
    toBlob: (done: (png: Blob) => void) => done(new Blob([new Uint8Array([1, 2])], { type: 'image/png' })),
  } as unknown as HTMLCanvasElement
}
beforeEach(() => {
  sent.length = 0
  Away.failing = false
  vi.resetModules()
  vi.stubGlobal('Worker', Away)
  vi.stubGlobal('OffscreenCanvas', Object)
  vi.stubGlobal('createImageBitmap', (canvas: { width: number }) => Promise.resolve({ width: canvas.width }))
})
test('the picture is handed to the worker and its PNG comes back', async () => {
  const { pngData } = await import('./png-off')
  expect(await pngData(canvas(7))).toBe('data:image/png;base64,7')
  expect(sent).toEqual([{ id: 1, moved: 1 }])
})
test('a worker that fails leaves the picture to be encoded here, and later ones too', async () => {
  const { pngData } = await import('./png-off')
  Away.failing = true
  expect(await pngData(canvas(3))).toBe('data:image/png;base64,AQI=')
  expect(sent).toEqual([{ id: 1, moved: 1 }, 'ended'])
  expect(await pngData(canvas(4))).toBe('data:image/png;base64,AQI=')
  expect(sent).toHaveLength(2)
})
test('a picture drawn for its bytes is drawn off the page and encoded by the worker', async () => {
  const drawn: number[] = []
  class Sheet {
    constructor(
      readonly width: number,
      readonly height: number,
    ) {}
    getContext() {
      return { drawImage: () => drawn.push(this.width) }
    }
    transferToImageBitmap() {
      return { width: this.width }
    }
  }
  vi.stubGlobal('OffscreenCanvas', Sheet)
  const { pngDrawn } = await import('./png-off')
  const png = await pngDrawn(9, 4, async () => (drawing) => drawing.drawImage({} as ImageBitmap, 0, 0))
  expect(drawn).toEqual([9])
  expect(png).toEqual(new Uint8Array([9]))
  expect(sent.at(-1)).toEqual({ id: 1, moved: 1 })
})
