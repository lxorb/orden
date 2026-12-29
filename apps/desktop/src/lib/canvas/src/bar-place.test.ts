import { expect, test } from 'vitest'

const { barOver, UNDER_WORDS } = await import('./stage.svelte')
const BAR = 52
const PANEL = 200
test.each([458, 820])('the bar of a box and what opens from it stay in a view %s high', (height) => {
  const view = { width: 800, height }
  for (let top = -900; top < height - UNDER_WORDS; top += 20) {
    for (const tall of [24, 120, 700, 1500]) {
      if (top + tall < 40) continue
      const { at, below, up } = barOver({ x: 400, y: height / 2, scale: 1 }, view, {
        x: 300,
        y: top,
        width: 90,
        height: tall,
      })
      const bar = below ? at.y + 8 : at.y - 8 - BAR
      const panel = up ? bar - 4 - PANEL : bar + BAR + 4
      const said = `${tall} high at ${top}`
      expect(Math.min(bar, panel), said).toBeGreaterThanOrEqual(0)
      expect(Math.max(bar, panel - BAR + PANEL), said).toBeLessThanOrEqual(height - BAR)
    }
  }
})
