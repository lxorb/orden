import { describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ light: null as string | null, dark: null as string | null, chose: [] as string[] }))
vi.mock('../../theme-looks/src/api', async (real) => ({
  ...(await real<object>()),
  wallpaper: {
    of: (scheme: 'light' | 'dark') => {
      const picture = (scheme === 'dark' ? held.dark : null) ?? held.light
      return picture ? { picture, focus: [0.5, 0.5] } : null
    },
    owns: (scheme: 'light' | 'dark') => (scheme === 'dark' ? held.dark : held.light) !== null,
    choose: (scheme: string) => void held.chose.push(scheme),
    clear: () => undefined,
    place: () => undefined,
  },
}))
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { pictureField } = await import('./appearance-pane')
function shown() {
  const field = pictureField()
  if (field.kind !== 'picture') throw new Error('not the picture row')
  return field
}
describe('the Picture row of the Wallpaper theme', () => {
  test('shows one thumbnail for one picture, worn in light and dark, with a way to give dark its own', () => {
    held.light = 'data:image/png;base64,ONE'
    held.dark = null
    const field = shown()
    expect(field.sides.map((one) => one.picture())).toEqual(['data:image/png;base64,ONE'])
    expect(field.sides[0]?.label).toBe('Light and dark')
    expect(field.sides[0]?.current).toBe(true)
    field.more?.choose()
    expect(held.chose).toEqual(['dark'])
  })
  test('shows two thumbnails only when dark has a picture of its own', () => {
    held.light = 'data:image/png;base64,ONE'
    held.dark = 'data:image/png;base64,TWO'
    const field = shown()
    expect(field.sides.map((one) => one.picture())).toEqual(['data:image/png;base64,ONE', 'data:image/png;base64,TWO'])
    expect(field.sides.map((one) => one.label)).toEqual(['Light', 'Dark'])
    expect(field.more).toBeUndefined()
  })
  test('shows one empty place to choose from when there is no picture yet', () => {
    held.light = null
    held.dark = null
    const field = shown()
    expect(field.sides).toHaveLength(1)
    expect(field.more).toBeUndefined()
  })
})
