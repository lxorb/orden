import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import { listen, MOST_BYTES } from './microphone'

const QUARTER = MOST_BYTES / 4
class FakeRecorder {
  static isTypeSupported = () => true
  static last: FakeRecorder | null = null
  state = 'recording'
  mimeType = 'audio/webm'
  owes = 0
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor() {
    FakeRecorder.last = this
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    if (this.owes) this.hand(this.owes)
    this.onstop?.()
  }
  hand(size: number) {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(size)]) })
  }
}
const tracks = { stopped: 0 }
afterEach(() => {
  vi.unstubAllGlobals()
  tracks.stopped = 0
})
function stubbed() {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => (tracks.stopped += 1) }] }),
    },
  })
}
test('a microphone taken away ends the recording, and the last piece it still owes is waited for', async () => {
  stubbed()
  const over = vi.fn()
  let kept = 0
  const held = await listen((piece) => (kept += piece.size), over)
  const recorder = FakeRecorder.last
  if (!recorder) throw new Error('no recorder was made')
  recorder.state = 'inactive'
  const stopped = held.stop().then(() => kept)
  await settle()
  recorder.hand(3)
  recorder.stop()
  expect([await stopped, tracks.stopped]).toEqual([3, 1])
  expect(over).toHaveBeenCalledWith('')
})
test('a recording as large as one may be ends by itself, keeps every piece and lets go of the microphone', async () => {
  stubbed()
  const over = vi.fn()
  let kept = 0
  const held = await listen((piece) => (kept += piece.size), over)
  const recorder = FakeRecorder.last
  if (!recorder) throw new Error('no recorder was made')
  recorder.owes = 1
  for (let one = 0; one < 3; one++) recorder.hand(QUARTER)
  expect([recorder.state, over.mock.calls]).toEqual(['recording', []])
  recorder.hand(QUARTER)
  expect([kept, tracks.stopped]).toEqual([4 * QUARTER + 1, 1])
  await held.stop()
  expect(over.mock.calls).toEqual([['That is as much as one recording may hold.']])
})
test('a microphone whose recorder does not start is closed again', async () => {
  stubbed()
  const start = vi.spyOn(FakeRecorder.prototype, 'start').mockImplementation(() => {
    throw new Error('not supported')
  })
  await expect(listen(() => undefined)).rejects.toThrow('not supported')
  start.mockRestore()
  expect(tracks.stopped).toBe(1)
})
test('a microphone that opens after the wait for it was given up is closed again', async () => {
  vi.useFakeTimers()
  stubbed()
  let open: (stream: unknown) => void = () => undefined
  const opening = new Promise((done) => (open = done))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => opening } })
  const refused = expect(listen(() => undefined)).rejects.toThrow('That microphone could not be opened.')
  await vi.runAllTimersAsync()
  await refused
  open({ getTracks: () => [{ stop: () => (tracks.stopped += 1) }] })
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  expect(tracks.stopped).toBe(1)
})
