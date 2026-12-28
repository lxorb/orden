import { providePort } from '@orden/contracts'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { reactive } from '../../../../test/effects/runes.svelte'
import { settle } from '../../../../test/effects/settle'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
const disk = vi.hoisted(() => ({ store: (_name: string): Promise<string | null> => Promise.resolve(null) }))
vi.mock('../../workspace/src/api', () => ({
  storeBeside: (_bytes: ArrayBuffer, _note: string, name: string) => disk.store(name),
}))
const { cropPicture } = await import('../src/api')
const lock = reactive<{ note: 'open' | 'shut' }>({ note: 'open' })
providePort('lock.note', () => lock.note)
const place = vi.fn((_stored: string, _size: { width: number; height: number }) => true)
const drawImage = vi.fn((_image: unknown, ..._where: number[]) => undefined)
const toBlob = vi.fn((done: BlobCallback, type = '') => {
  done(new Blob([JPEG], { type }))
})
const cuts = () => drawImage.mock.calls.map(([, ...where]) => where)
const sheet = () => document.querySelector<HTMLElement>('[role=dialog][aria-label=Crop]')
const button = (label: string) =>
  [...(sheet()?.querySelectorAll('button') ?? [])].find((one) => one.textContent.trim() === label)
const press = (target: Element | null | undefined, key: string, shiftKey = false) => {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }))
  flushSync()
}
async function opened(naturalWidth = 400, naturalHeight = 200) {
  const drawn = { src: 'blob:cat', naturalWidth, naturalHeight } as HTMLImageElement
  await cropPicture(drawn, '/space/Plan.md', place)
  await settle()
  sheet()?.querySelector('img')?.dispatchEvent(new Event('load'))
  flushSync()
}
beforeEach(() => {
  disk.store = (name) => Promise.resolve(`assets/${name}`)
  place.mockClear()
  drawImage.mockClear()
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JPEG)))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 200))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob)
  URL.createObjectURL = () => 'blob:own'
  URL.revokeObjectURL = () => undefined
})
afterEach(async () => {
  sheet()?.querySelector<HTMLElement>('[aria-label=Close]')?.click()
  await settle()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
test('the chosen shape is cut out of the whole picture, stored as a new file and put in place', async () => {
  await opened()
  expect(button('Crop')?.disabled).toBe(true)
  button('1:1')?.click()
  flushSync()
  button('Crop')?.click()
  await settle()
  expect(cuts()).toEqual([[100, 0, 200, 200, 0, 0, 200, 200]])
  expect(place).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^assets\/[\da-f]{16}\.jpg$/), {
    left: 100,
    top: 0,
    width: 200,
    height: 200,
  })
  await vi.waitFor(() => expect(sheet()).toBeNull())
})
test('the arrows move the frame, with Shift they size it, and Enter crops', async () => {
  await opened()
  const frame = sheet()?.querySelector('[role=group][aria-label=Crop]')
  for (let at = 0; at < 10; at++) press(frame, 'ArrowLeft', true)
  press(frame, 'ArrowRight')
  press(frame, 'Enter')
  await settle()
  expect(cuts()).toEqual([[4, 0, 360, 200, 0, 0, 360, 200]])
})
test('Enter on a shape crops too, and on Close it does not', async () => {
  await opened()
  button('1:1')?.click()
  flushSync()
  press(sheet()?.querySelector('[aria-label=Close]'), 'Enter')
  await settle()
  expect(cuts()).toEqual([])
  press(button('1:1'), 'Enter')
  await settle()
  expect(cuts()).toHaveLength(1)
})
test('a frame between pixels is cut on whole ones, up to the edge and not past it', async () => {
  await opened(333, 201)
  const frame = sheet()?.querySelector('[role=group][aria-label=Crop]')
  press(frame, 'ArrowLeft', true)
  press(frame, 'ArrowRight')
  press(frame, 'Enter')
  await settle()
  expect(cuts()).toEqual([[3, 0, 330, 201, 0, 0, 330, 201]])
})
test('a cut larger than this device can draw is drawn smaller rather than failing', async () => {
  toBlob.mockImplementationOnce((done) => {
    done(null)
  })
  await opened(16384, 8192)
  button('1:1')?.click()
  flushSync()
  button('Crop')?.click()
  await settle()
  expect(cuts()).toEqual([
    [4096, 0, 8192, 8192, 0, 0, 8192, 8192],
    [4096, 0, 8192, 8192, 0, 0, 4096, 4096],
  ])
  expect(place).toHaveBeenCalledOnce()
})
test.each([
  ['nothing could be stored', () => Promise.resolve(null)],
  ['storing failed', () => Promise.reject(new Error('the disk is full'))],
])('when %s the picture is not touched, and the sheet says so and stays', async (_what, store) => {
  disk.store = store
  await opened()
  button('16:9')?.click()
  flushSync()
  button('Crop')?.click()
  await settle()
  expect(place).not.toHaveBeenCalled()
  expect(sheet()?.querySelector('.wrong')?.textContent).toMatch(/did not work|disk is full/)
  expect(button('Crop')?.disabled).toBe(false)
})
test('a lock that falls while it stores hides the sheet and changes nothing, and unlocking brings it back', async () => {
  let done: (stored: string) => void = () => undefined
  disk.store = () => new Promise((resolve) => (done = resolve))
  await opened()
  button('1:1')?.click()
  flushSync()
  button('Crop')?.click()
  await settle()
  lock.note = 'shut'
  await vi.waitFor(() => expect(sheet()?.closest('[inert]')).toBeTruthy())
  done('assets/late.jpg')
  await settle()
  expect(place).not.toHaveBeenCalled()
  lock.note = 'open'
  await vi.waitFor(() => expect(sheet()?.closest('[inert]')).toBeNull())
  button('Crop')?.click()
  await settle()
  done('assets/late.jpg')
  await vi.waitFor(() => expect(place).toHaveBeenCalledOnce())
})
