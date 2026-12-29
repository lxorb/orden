import { expect, test } from 'vitest'
import { INK_TOOLS } from '@orden/markdown/canvas'
import { outlineOf } from '../../plane/src/api'
import { sampleStroke } from './nibs'
import { LEAST_WIDTH, MOST_WIDTH, nibFor } from './pens.svelte'

test('the line a pen would write stays inside the box it is drawn in, at any width the dial allows', () => {
  for (const size of [LEAST_WIDTH, 1, 3, 8, 18, MOST_WIDTH]) {
    for (const tool of INK_TOOLS) {
      const ring = outlineOf(sampleStroke({ ...nibFor(tool), size }, 240, 64)).flat()
      const across = ring.map((one) => one.x)
      const down = ring.map((one) => one.y)
      expect(Math.min(...across, ...down), `${tool} at ${size}`).toBeGreaterThanOrEqual(0)
      expect(Math.max(...across), `${tool} at ${size}`).toBeLessThanOrEqual(240)
      expect(Math.max(...down), `${tool} at ${size}`).toBeLessThanOrEqual(64)
    }
  }
})
