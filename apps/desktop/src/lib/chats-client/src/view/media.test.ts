import type { FileRef } from '@orden/chats'
import { describe, expect, test } from 'vitest'
import { barsIn, barsOf, coarse, fitted, gallery, galleryWidth, seekAt, VOICE_BARS } from './media'
import { fileNameOf } from '@orden/chats/file-name'

const file = (type: string, more: Partial<FileRef> = {}): FileRef => ({
  hash: 'a'.repeat(64),
  name: fileNameOf('x'),
  size: 1,
  type,
  ...more,
})
describe('pictures', () => {
  test('one is never wider than 480 or taller than 400 in any chat, so the chat around it stays in view (#2448, lxorb/orden-issues#1906)', () => {
    for (const [width, height] of [
      [4000, 3000],
      [3000, 4000],
      [1920, 1080],
      [800, 600],
      [320, 2400],
    ] as const) {
      const shown = fitted(file('image/png', { width, height }), 1400)
      expect(shown.width).toBeLessThanOrEqual(480)
      expect(shown.height).toBeLessThanOrEqual(400)
      expect(Math.abs(shown.width / shown.height - width / height)).toBeLessThan(0.05)
    }
    expect(fitted(file('image/png', { width: 200, height: 100 }), 1400)).toEqual({ width: 200, height: 100 })
    expect(fitted(file('image/png', { width: 1600, height: 1200 }), 300)).toEqual({ width: 300, height: 225 })
    expect(galleryWidth(1400)).toBe(480)
    expect(galleryWidth(200)).toBe(200)
  })
  test('one whose size nobody stated is a square', () => {
    expect(fitted(file('image/webp'), 800)).toEqual({ width: 320, height: 320 })
  })
  test('a gallery is two across for two and four, three otherwise, six at most', () => {
    const many = (count: number) => Array.from({ length: count }, () => file('image/webp'))
    expect(gallery(many(2)).across).toBe(2)
    expect(gallery(many(3)).across).toBe(3)
    expect(gallery(many(4)).across).toBe(2)
    expect(gallery(many(5)).across).toBe(3)
    const nine = gallery(many(9))
    expect([nine.shown.length, nine.more]).toEqual([6, 3])
  })
})
describe('sound', () => {
  test('bars for more stretches than a call takes arguments come out whole', () => {
    const samples = new Float32Array(200_000).map((_, at) => (at % 7) / 7)
    const bars = barsOf(samples, 100_000)
    expect(bars).toHaveLength(100_000)
    expect(Math.max(bars[0] ?? 0, bars[1] ?? 0, bars[2] ?? 0)).toBeLessThanOrEqual(255)
    expect(bars.some((one) => one === 255)).toBe(true)
  })
  test('bars are each stretch’s loudness, the loudest 255', () => {
    const samples = new Float32Array(64 * 10)
    for (let i = 0; i < samples.length; i++) samples[i] = i < 320 ? 0.1 : 0.4
    const bars = barsOf(samples)
    expect(bars).toHaveLength(64)
    expect(bars[0]).toBe(64)
    expect(bars[63]).toBe(255)
  })
  test('silence is flat, and nothing is no bars of nothing', () => {
    expect(barsOf(new Float32Array(100))).toEqual(Array.from({ length: 64 }, () => 0))
    expect(barsOf(new Float32Array(0), 4)).toEqual([0, 0, 0, 0])
  })
  test('a press seeks to where it fell, within the bars', () => {
    expect(seekAt(150, 100, 200)).toBe(0.25)
    expect(seekAt(50, 100, 200)).toBe(0)
    expect(seekAt(500, 100, 200)).toBe(1)
  })
  test('a voice wave is drawn coarser, each bar the loudest of the samples under it (lxorb/orden-issues#1920)', () => {
    const wave = Array.from({ length: 64 }, (_, at) => (at * 37) % 256)
    const drawn = coarse(wave)
    expect(drawn).toHaveLength(VOICE_BARS)
    expect(VOICE_BARS).toBeLessThan(64)
    expect(Math.max(...drawn)).toBe(Math.max(...wave))
    expect(coarse([1, 9, 3, 4], 2)).toEqual([9, 4])
    expect(coarse([5, 6], 40)).toEqual([5, 6])
  })
  test('a wave draws only the bars its width holds, 2px each and 2px apart (lxorb/orden-issues#1967)', () => {
    for (const wide of [40, 100, 118, 157]) expect(barsIn(wide) * 4 - 2).toBeLessThanOrEqual(wide)
    expect([barsIn(0), barsIn(158), barsIn(400)]).toEqual([VOICE_BARS, VOICE_BARS, VOICE_BARS])
  })
})
