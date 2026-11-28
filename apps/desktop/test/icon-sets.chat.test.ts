import { describe, expect, test } from 'vitest'
import { iconSets } from '../app-build'
import { ICON_SETS, setNamed } from '../src/lib/icons/src/api'
import { BRANDS, EMOJI_SET } from '../src/lib/ui-kit/src/api'

describe('Orden Chat, which draws no chosen icon (#2286)', () => {
  test('is built with the emoji and no other icon set', () => {
    expect(__ORDEN_APP__).toBe('chat')
    expect(ICON_SETS.map((one) => one.id)).toEqual(iconSets('chat'))
    expect(ICON_SETS.map((one) => one.id)).toEqual([EMOJI_SET])
    expect(setNamed(BRANDS)).toBeNull()
  })
  test('still has every emoji for its picker', async () => {
    const held = await setNamed(EMOJI_SET)?.load()
    expect(held?.entries.length).toBeGreaterThan(1500)
    expect(held?.groups.length).toBe(9)
  })
})
