import type { InkPoint } from '@orden/markdown/canvas'

function random(seed: number) {
  let state = seed
  return (from: number, to: number) => {
    state = (state * 48271) % 2147483647
    return from + ((to - from) * state) / 2147483647
  }
}
const bell = (value: number) => 1 / (1 + Math.exp(-1.7 * value))
export function written(seed: number, every = 8, moves = 8): InkPoint[] {
  const pick = random(seed)
  let way = pick(0, 2 * Math.PI)
  const parts = Array.from({ length: moves }, (_one, index) => {
    way += pick(1.2, 2.8)
    return { begins: index * 90, long: pick(12, 40), from: way, turn: pick(-1.5, 1.5), wide: pick(0.25, 0.4) }
  })
  return Array.from({ length: Math.ceil((moves * 90 + 200) / every) }, (_one, index) => {
    const t = index * every
    const spot = { x: 200, y: 200 }
    for (const { begins, long, from, turn, wide } of parts) {
      const share = t > begins ? bell((Math.log((t - begins) / 1000) + 2.2) / wide) : 0
      const bent = turn * share
      spot.x += (long * (Math.sin(from + bent) - Math.sin(from))) / turn
      spot.y -= (long * (Math.cos(from + bent) - Math.cos(from))) / turn
    }
    const shaken = { x: spot.x + pick(-0.15, 0.15), y: spot.y + pick(-0.15, 0.15) }
    return { ...shaken, pressure: 0.45 + 0.25 * Math.sin(t / 130), tiltX: 0, tiltY: 0, t }
  })
}
