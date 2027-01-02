import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import AvatarSheet from './AvatarSheet.svelte'

const decoding = vi.hoisted(() => new Map<unknown, (picture: { close: () => void }) => void>())
vi.mock('../../accounts/src/api', () => ({
  faceMaking: () =>
    Promise.resolve({
      decode: (file: File) => new Promise((done) => decoding.set(file.name, done)),
      prepared: (of: { name: string }) => Object.assign(document.createElement('canvas'), { title: of.name }),
    }),
}))
afterEach(() => Reflect.deleteProperty(navigator, 'mediaDevices'))
function opened() {
  let allow: () => void = () => undefined
  const track = { stop: vi.fn() }
  const stream = Object.assign(new EventTarget(), { getTracks: () => [track] })
  const getUserMedia = () => new Promise((done) => (allow = () => done(stream)))
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
  const sheet = mount(AvatarSheet, { target: document.body, props: { source: { camera: true }, onclose: vi.fn() } })
  flushSync()
  return { track, sheet, allow: () => allow() }
}
test('a camera allowed only after the sheet was closed is turned off again', async () => {
  const { track, sheet, allow } = opened()
  await unmount(sheet)
  allow()
  await settle()
  expect(track.stop).toHaveBeenCalledOnce()
})
test('a camera that is on goes off with the sheet', async () => {
  const { track, sheet, allow } = opened()
  allow()
  await settle()
  expect(document.querySelector('video')).not.toBeNull()
  expect(track.stop).not.toHaveBeenCalled()
  await unmount(sheet)
  await settle()
  expect(track.stop).toHaveBeenCalledOnce()
})
test('a profile picture is drawn as large as the circle over it is measured', async () => {
  const file = new File([], 'wide', { type: 'image/png' })
  const sheet = mount(AvatarSheet, { target: document.body, props: { source: { file }, onclose: vi.fn() } })
  await settle()
  decoding.get('wide')?.({ name: 'wide', close: vi.fn() } as { close: () => void })
  await settle()
  const { width, height, left } = document.querySelector<HTMLElement>('.picture')?.style ?? {}
  expect({ width, height, left }).toEqual({ width: '200%', height: '100%', left: '-50%' })
  await unmount(sheet)
})
test('of two pictures given one after the other the last one stays, whichever is read first', async () => {
  const picture = (name: string) => new File([], name, { type: 'image/png' })
  const props = { source: { file: picture('first') }, onclose: vi.fn() }
  const sheet = mount(AvatarSheet, { target: document.body, props })
  await settle()
  const pasted = Object.assign(new Event('paste'), { clipboardData: { files: [picture('second')] } })
  window.dispatchEvent(pasted)
  await settle()
  const read = (name: string) => {
    const close = vi.fn()
    decoding.get(name)?.({ name, close } as { close: () => void })
    return close
  }
  read('second')
  await settle()
  const closed = read('first')
  await settle()
  expect(document.querySelector('canvas')?.title).toBe('second')
  expect(closed).toHaveBeenCalledOnce()
  await unmount(sheet)
})
