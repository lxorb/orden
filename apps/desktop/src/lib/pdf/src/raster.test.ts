import { providePort } from '@orden/contracts'
import { afterEach, expect, test, vi } from 'vitest'

const paper = vi.hoisted(() => ({ widths: [] as number[], asked: 0 }))
const drawn = vi.hoisted(() => vi.fn())
vi.mock('./png-off', () => ({
  pngOf: async (_width: number, _height: number, draw: (on: unknown) => void) => {
    draw({ drawImage: drawn })
    return new Blob([new Uint8Array([0])], { type: 'image/png' })
  },
}))
vi.mock('./paper', () => ({
  paperOf: () => {
    const width = paper.widths[paper.asked++] ?? 0
    return Promise.resolve({ image: { width, height: width }, width, height: width })
  },
}))
const { paperPicture } = await import('./raster')
const said: string[] = []
providePort('shell.notice', { say: (words: string) => said.push(words) })
vi.stubGlobal(
  'FileReader',
  class {
    result: string | null = null
    onloadend: () => void = () => undefined
    readAsDataURL(png: Blob) {
      void png.arrayBuffer().then((bytes) => {
        this.result = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`
        this.onloadend()
      })
    }
  },
)
afterEach(() => {
  paper.asked = 0
  drawn.mockClear()
})
const AT = { file: 'Paper.pdf', note: '/n/P.pages', root: '/n', card: false }
test('a page let go of on the way is drawn again', async () => {
  paper.widths = [0, 100]
  expect(await paperPicture(AT, 1)).toBe('data:image/png;base64,AA==')
  expect(paper.asked).toBe(2)
  expect(drawn).toHaveBeenCalledTimes(1)
})
test('a page that will not stay is no page, and that is said', async () => {
  paper.widths = [0, 0]
  expect(await paperPicture(AT, 1)).toBeNull()
  expect(said).toEqual(['The paper could not be read'])
  expect(drawn).not.toHaveBeenCalled()
})
