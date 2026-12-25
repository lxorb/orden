// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString('base64')
const lent: Record<number, string> = {
  1: PNG,
  2: Buffer.from('PK').toString('base64'),
  3: Buffer.from('%PDF-1.4').toString('base64'),
}
const asked = vi.hoisted(() => [] as unknown[])
const drawn = vi.hoisted((): { dataUrl: string | null; decoded: number; words: string } => ({
  dataUrl: null,
  decoded: 0,
  words: '',
}))
vi.mock('../../feedback/src/api', () => ({
  pictureOf: () => {
    drawn.decoded++
    return Promise.resolve(drawn.dataUrl && { dataUrl: drawn.dataUrl })
  },
}))
vi.mock('../../platform/src/api', async (real) => ({
  ...(await real<object>()),
  invoke: (command: string, args: { from: { held: number } }) => {
    asked.push([command, args])
    const body = lent[args.from.held]
    return Promise.resolve(
      body ? { status: 'ok', result: { body, base64: true } } : { status: 'error', code: 'failed', message: 'gone' },
    )
  },
}))
vi.mock('../../pdf/src/api', async (real) => ({
  ...(await real<object>()),
  openBytes: () =>
    Promise.resolve({
      close: () => Promise.resolve(),
      doc: {
        numPages: 2,
        getPage: (page: number) =>
          Promise.resolve({
            getTextContent: () => Promise.resolve({ items: [{ str: `${drawn.words}${String(page)}` }] }),
            cleanup: () => undefined,
          }),
      },
    }),
}))
vi.mock('./pdf-text', async (real) => ({ ...(await real<object>()), runsOf: (items: unknown) => items }))
const { answerTheCrate } = await import('./crate')
const read = (name: string, held: number) => answerTheCrate('agent.file', { path: `/home/ada/Downloads/${name}`, held })
const size = { width: 40, height: 30 }
beforeEach(() => {
  asked.length = 0
  Object.assign(drawn, { dataUrl: 'data:image/webp;base64,UklGR', decoded: 0, words: 'heron ' })
  Object.assign(size, { width: 40, height: 30 })
  URL.createObjectURL = () => 'blob:held'
  URL.revokeObjectURL = () => undefined
  vi.stubGlobal(
    'Image',
    class {
      onload: () => void = () => undefined
      get naturalWidth() {
        return size.width
      }
      get naturalHeight() {
        return size.height
      }
      set src(_address: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
})
describe('a file the crate read for an agent', () => {
  test('is drawn at a size a model takes when it is a picture, from the bytes the crate lent and nothing else', async () => {
    expect(await read('heron.png', 1)).toEqual({ picture: { mime: 'image/webp', data: 'UklGR' } })
    expect(asked).toEqual([['agents_picture', { by: 'reader', from: { held: 1 } }]])
  })
  test('is its text when it is a PDF, whatever it is called, and says when that was cut', async () => {
    const text = 'Page 1\nheron 1\n\nPage 2\nheron 2'
    expect(await read('bill.pdf', 3)).toEqual({ text, truncated: false })
    expect(await read('bill', 3)).toEqual({ text, truncated: false })
    drawn.words = 'x'.repeat(150_000)
    expect(await read('bill.pdf', 3)).toMatchObject({ truncated: true })
  })
  test('is left as it is when it is neither or is not lent', async () => {
    expect(await read('plans.zip', 2)).toBeNull()
    expect(await read('gone.png', 9)).toBeNull()
  })
  test('that cannot be drawn is refused with the way to go on', async () => {
    drawn.dataUrl = null
    await expect(read('heron.png', 1)).rejects.toThrow('PNG of it with process')
    await expect(read('IMG_1.HEIC', 1)).rejects.toThrow('PNG of it with process')
  })
  test('with more pixels than a window can hold is refused before it is drawn', async () => {
    Object.assign(size, { width: 23_000, height: 23_000 })
    await expect(read('heron.png', 1)).rejects.toThrow('PNG of it with process')
    expect(drawn.decoded).toBe(0)
  })
})
