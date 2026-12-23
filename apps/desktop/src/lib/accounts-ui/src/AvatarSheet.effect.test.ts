import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import AvatarSheet from './AvatarSheet.svelte'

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
