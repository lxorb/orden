import { expect, test } from 'vitest'
import { ABOUT, PEN_ICONS, PLACING, RUBBING, toolKey } from './glyphs'
import { BY_ID } from '../../shortcuts/src/registry'

const TOOLS = [...ABOUT, ...RUBBING, ...PLACING]
test('the key the bar teaches for a tool is the one the registry holds, under the same words', () => {
  for (const mark of TOOLS) {
    const entry = BY_ID.get(toolKey(mark.id))
    expect(entry, mark.id).toMatchObject({ category: 'canvas', contextual: true })
    expect(entry?.label(), mark.id).toBe(mark.title)
  }
})
test('no two buttons look alike', () => {
  const seen = [...TOOLS.map((one) => one.icon), ...Object.values(PEN_ICONS)]
  expect(new Set(seen).size).toBe(seen.length)
})
