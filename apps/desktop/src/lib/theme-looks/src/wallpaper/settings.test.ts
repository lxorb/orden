import { describe, expect, test, vi } from 'vitest'

const kept = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../../../theme/src/api', async (real) => ({
  ...(await real<object>()),
  theme: { keptFor: (owner: string, id: string) => (owner === 'wallpaper' ? kept.get(id) : undefined) },
}))
const { TINT_INITIAL } = await import('./look')
const { dialsOf, tintCarried, toneOf, wallpaperSettings } = await import('./settings')
const tintOf = () => wallpaperSettings().find((one) => one.id === 'ground')

describe('the Wallpaper theme’s settings', () => {
  test('have no Content, Fit or tint colour, and one Tint for the ground over the picture', () => {
    const ids = wallpaperSettings().map((one) => one.id)
    expect(ids).toEqual(['blur', 'dim', 'saturation', 'ground', 'grain', 'empty'])
    expect(tintOf()).toMatchObject({ label: 'Tint', kind: 'range', min: 0, max: 100, initial: TINT_INITIAL, unit: '%' })
  })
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
  test('lay the Tint as asked, and bake no colour into the picture', () => {
    expect(dialsOf({}).tint).toBe(TINT_INITIAL)
    expect(dialsOf({ ground: 0 }).tint).toBe(0)
    expect(dialsOf({ ground: 100, tint: 30, content: 'clear', fit: 'tile' }).tint).toBe(100)
    expect(dialsOf({}).empty).toBe(true)
    expect(toneOf({ saturation: 150, tint: 80 })).toEqual({ saturation: 1.5 })
  })
})
