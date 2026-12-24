export const RATE = 16_000
const HEADER = 44
export function mono(channels: readonly Float32Array[]): Float32Array {
  const [first = new Float32Array(), ...rest] = channels
  if (!rest.length) return first
  return first.map((one, at) => rest.reduce((sum, channel) => sum + (channel[at] ?? 0), one) / channels.length)
}
export function resampled(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || from <= 0 || samples.length === 0) return samples
  const count = Math.max(1, Math.round((samples.length * to) / from))
  const out = new Float32Array(count)
  const step = (samples.length - 1) / Math.max(1, count - 1)
  for (let at = 0; at < count; at++) {
    const where = at * step
    const below = Math.floor(where)
    const above = Math.min(below + 1, samples.length - 1)
    const part = where - below
    out[at] = (samples[below] ?? 0) * (1 - part) + (samples[above] ?? 0) * part
  }
  return out
}
export const wavOf = (samples: Float32Array): Uint8Array<ArrayBuffer> => wavWith(pcmOf(samples))
export function pcmOf(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (const [at, one] of samples.entries()) {
    const held = Math.max(-1, Math.min(1, one))
    view.setInt16(at * 2, Math.round(held * (held < 0 ? 0x8000 : 0x7fff)), true)
  }
  return bytes
}
export function wavWith(pcm: Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER + pcm.length)
  const view = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('RIFF----WAVEfmt '))
  view.setUint32(4, 36 + pcm.length, true)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  bytes.set(new TextEncoder().encode('data'), 36)
  view.setUint32(40, pcm.length, true)
  bytes.set(pcm, HEADER)
  return bytes
}
export function pieces(samples: Float32Array, most: number): Float32Array[] {
  const count = Math.ceil(samples.length / most)
  return Array.from({ length: count }, (_, at) => samples.subarray(at * most, (at + 1) * most))
}
