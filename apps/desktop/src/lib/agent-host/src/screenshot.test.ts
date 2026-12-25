// @vitest-environment jsdom
import { Blob as Bytes } from 'node:buffer'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import type { Call } from '../../agent-verbs/src/api'

const seen = vi.hoisted(() => ({ looks: [] as unknown[], reaches: [] as unknown[], reach: () => false, wide: 10 }))
vi.mock('../../agent-verbs/src/api', () => ({
  sharedSource: () => null,
  onDisk: (_place: unknown, relative: string) => `/s/${relative}`,
  placeOf: () => ({ space: { root: '/s', id: 'Home', name: 'Home' } }),
}))
vi.mock('../../reader-verbs/src/api', () => ({
  agentReach: () => seen.reach,
  judged: (_place: unknown, relative: string) => relative,
  readable: (_call: unknown, path: string) => {
    if (path.includes('Locked')) return Promise.reject(new Error('locked'))
    return Promise.resolve(path)
  },
}))
vi.mock('../../platform/src/api', async (real) => ({
  ...(await real<object>()),
  fileBytes: (path: string) =>
    Promise.resolve(new Uint8Array(path === '/s/heron.jpg' ? [0xff, 0xd8, 0xff] : [1, 2, 3])),
}))
vi.mock('./canvas', () => ({
  isPlaneCall: (call: Call) => !String(call.args.path).endsWith('.md'),
  canvasShown: (call: Call) =>
    Promise.resolve({
      canvas: { nodes: [], edges: [], ink: [] },
      pages: String(call.args.path).endsWith('.pages'),
      path: `/s/${String(call.args.path)}`,
      root: '/s',
      name: String(call.args.path),
      source: null,
    }),
}))
vi.mock('./notes', () => ({
  noteOf: () => ({ relative: 'Plan.md', place: { space: { root: '/s', id: 'Home', name: 'Home' } } }),
}))
vi.mock('./docs', () => ({ notes: { readNote: () => Promise.resolve({ text: '# Plan' }) } }))
const WHOLE = { x: 0, y: 0, width: 10, height: 10 }
vi.mock('../../plane/src/api', () => ({
  paletteOf: (scheme: string) => ({ text: scheme }),
  readPalette: (element: Element) => ({ text: element === document.documentElement ? 'window' : 'elsewhere' }),
  drawingOf: (open: object, reach: unknown) => ({ ...open, palette: { text: 'window' }, reach }),
  canvasPng: (drawing: { reach: unknown }, palette: unknown) => {
    seen.looks.push(palette)
    seen.reaches.push(drawing.reach)
    return Promise.resolve({ blob: new Blob(['png']), box: WHOLE })
  },
}))
vi.mock('../../pages/src/api', () => ({
  pagesOut: () =>
    Promise.resolve({
      pagesOutOf: (open: object, reach: unknown) => ({ ...open, palette: { text: 'light' }, reach }),
      pagePng: (out: { palette: unknown; scheme?: string; reach: unknown }) => {
        seen.looks.push({ palette: out.palette, scheme: out.scheme })
        seen.reaches.push(out.reach)
        return Promise.resolve({ bytes: new Uint8Array([1]), page: WHOLE })
      },
    }),
}))
providePort('export.notePicture', {
  png: (_note, _width, look, reach) => {
    seen.looks.push(look)
    seen.reaches.push(reach)
    return Promise.resolve(new Uint8Array([1]))
  },
})
const { noteScreenshot } = await import('./screenshot')
beforeEach(() => {
  seen.looks = []
  seen.reaches = []
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 10, height: 10, close: () => undefined }))
  seen.wide = 10
  URL.createObjectURL = () => 'blob:held'
  URL.revokeObjectURL = () => undefined
  vi.stubGlobal(
    'Image',
    class {
      onload: () => void = () => undefined
      naturalWidth = seen.wide
      naturalHeight = seen.wide
      set src(_address: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => undefined })) as never
  HTMLCanvasElement.prototype.toBlob = function (done: BlobCallback) {
    done(new Bytes(['png']) as unknown as Blob)
  }
})
const call = (args: Record<string, unknown>) => ({ args, caller: {} }) as unknown as Call
describe('a screenshot of a note', () => {
  test('of a note, a canvas or a notebook draws only what the agent reaches', async () => {
    await noteScreenshot(call({ path: 'Plan.md' }))
    await noteScreenshot(call({ path: 'Board.canvas' }))
    await noteScreenshot(call({ path: 'Reading.pages' }))
    expect(seen.reaches).toEqual([seen.reach, seen.reach, seen.reach])
  })
  test('of a picture file in the space is that picture, when the agent may read the file', async () => {
    expect(await noteScreenshot(call({ path: 'heron.jpg' }))).toMatchObject({ result: { width: 10, height: 10 } })
    await expect(noteScreenshot(call({ path: 'words.png' }))).rejects.toThrow('words.png is not a picture')
    await expect(noteScreenshot(call({ path: 'Locked/heron.jpg' }))).rejects.toThrow('locked')
  })
  test('of a picture file that cannot be drawn is refused with the way to go on', async () => {
    seen.wide = 23_000
    await expect(noteScreenshot(call({ path: 'heron.jpg' }))).rejects.toThrow('PNG of it with process')
    seen.wide = 10
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('no size', 'InvalidStateError')))
    await expect(noteScreenshot(call({ path: 'heron.jpg' }))).rejects.toThrow('PNG of it with process')
  })
  test('is drawn in the window’s own theme when none is named, for a note, a canvas and a notebook', async () => {
    await noteScreenshot(call({ path: 'Plan.md' }))
    await noteScreenshot(call({ path: 'Board.canvas' }))
    await noteScreenshot(call({ path: 'Reading.pages' }))
    expect(seen.looks).toEqual(['app', { text: 'window' }, { palette: { text: 'window' }, scheme: 'app' }])
  })
  test('is drawn dark when dark is asked, and light when light is', async () => {
    for (const theme of ['dark', 'light']) {
      seen.looks = []
      await noteScreenshot(call({ path: 'Plan.md', theme }))
      await noteScreenshot(call({ path: 'Board.canvas', theme }))
      await noteScreenshot(call({ path: 'Reading.pages', theme }))
      expect(seen.looks).toEqual([theme, { text: theme }, { palette: { text: theme }, scheme: theme }])
    }
  })
  test('refuses a theme it does not know', async () => {
    await expect(noteScreenshot(call({ path: 'Board.canvas', theme: 'sepia' }))).rejects.toMatchObject({
      code: 'bad_arguments',
    })
  })
})
