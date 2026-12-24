import { describe, expect, test, vi } from 'vitest'

const kept = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../../theme/src/api', async (real) => ({
  ...(await real<object>()),
  theme: { keptFor: (owner: string, id: string) => (owner === 'wallpaper' ? kept.get(id) : undefined) },
}))
const { TINT_INITIAL } = await import('./look')
const { tintCarried, wallpaperDials, wallpaperSettings } = await import('./settings')
const tintOf = () => wallpaperSettings().find((one) => one.id === 'ground')

describe('the Wallpaper theme’s settings', () => {
  test('start the Tint in the middle, and read an older Content choice onto it', () => {
    expect(tintCarried(undefined)).toBe(TINT_INITIAL)
    expect(tintCarried('opaque')).toBe(100)
    expect(tintCarried('tinted')).toBe(TINT_INITIAL)
    expect(tintCarried('clear')).toBe(0)
    expect(tintCarried('something else')).toBe(TINT_INITIAL)
    kept.set('content', 'opaque')
    expect(tintOf()).toMatchObject({ initial: 100 })
    kept.set('content', 'clear')
    expect(tintOf()).toMatchObject({ initial: 0 })
    kept.clear()
    expect(tintOf()).toMatchObject({ initial: TINT_INITIAL })
  })
  test('are worn as kept, inside their range, and as first given where nothing is', () => {
    expect(wallpaperDials()).toEqual({ blur: 28, dim: 10, grain: 0, empty: true, tint: TINT_INITIAL, saturation: 1 })
    for (const [id, value] of Object.entries({ ground: 140, saturation: 150, empty: false, dim: 'dark' }))
      kept.set(id, value)
    expect(wallpaperDials()).toMatchObject({ tint: 100, saturation: 1.5, empty: false, dim: 10 })
    kept.clear()
  })
})
