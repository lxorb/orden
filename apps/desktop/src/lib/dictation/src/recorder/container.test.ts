import { expect, test, vi } from 'vitest'
import { bestContainer, extensionOf } from './container'

test.each([
  [['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'], 'audio/webm;codecs=opus'],
  [['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'], 'audio/mp4;codecs=mp4a.40.2'],
  [[], ''],
  [null, null],
])('where %j can be recorded, it is recorded as %j', (types, best) => {
  if (types) vi.stubGlobal('MediaRecorder', { isTypeSupported: (type: string) => types.some((one) => one === type) })
  expect(bestContainer()).toBe(best)
  vi.unstubAllGlobals()
})
test.each([
  ['audio/webm;codecs=opus', 'weba'],
  ['audio/mp4;codecs=mp4a.40.2', 'm4a'],
  ['audio/ogg;codecs=opus', 'oga'],
  ['audio/flurble', 'weba'],
])('a recording of %j says sound rather than film: %s', (type, extension) => {
  expect(extensionOf(type)).toBe(extension)
})
