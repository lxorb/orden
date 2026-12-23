import { expect, test } from 'vitest'
import { mono, pieces, RATE, resampled, wavOf } from './wav'

test('a WAV is 16 bit mono at 16 kHz, field by field, and clips rather than wraps', () => {
  const file = wavOf(new Float32Array([0, 1, -1, 4, -4]))
  const view = new DataView(file.buffer)
  const text = (at: number) => String.fromCharCode(...file.subarray(at, at + 4))
  expect([0, 8, 12, 36].map(text)).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
  expect([4, 16, 24, 28, 40].map((at) => view.getUint32(at, true))).toEqual([46, 16, RATE, 2 * RATE, 10])
  expect([20, 22, 32, 34].map((at) => view.getUint16(at, true))).toEqual([1, 1, 2, 16])
  expect(file.length).toBe(44 + 10)
  expect([...new Int16Array(file.buffer, 44)]).toEqual([0, 32_767, -32_768, 32_767, -32_768])
})
test('channels are averaged into one', () => {
  expect([...mono([new Float32Array([1, 0]), new Float32Array([0, 1])])]).toEqual([0.5, 0.5])
  expect([...mono([new Float32Array([0.5])])]).toEqual([0.5])
  expect(mono([]).length).toBe(0)
})
test('resampling reads between the samples and leaves sound at the rate alone', () => {
  const same = new Float32Array([1, 2, 3])
  expect(resampled(same, RATE, RATE)).toBe(same)
  expect(resampled(new Float32Array(48_000), 48_000, RATE).length).toBe(RATE)
  expect([...resampled(new Float32Array([0, 1, 2, 3]), 4, 2)]).toEqual([0, 3])
  expect([...resampled(new Float32Array([0, 1]), 2, 3)]).toEqual([0, 0.5, 1])
})
test('a recording is cut at the length asked for and keeps its tail', () => {
  expect(pieces(new Float32Array(50), 20).map((one) => one.length)).toEqual([20, 20, 10])
  expect(pieces(new Float32Array(0), 20)).toEqual([])
})
