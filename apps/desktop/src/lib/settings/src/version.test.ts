import { beforeEach, describe, expect, test, vi } from 'vitest'

type Channel = 'stable' | 'unstable'
const world = vi.hoisted(() => {
  const state: { desktop: boolean; web: Channel | null; channel: Channel } = {
    desktop: false,
    web: null,
    channel: 'stable',
  }
  return state
})
vi.mock('../../platform/src/tauri', () => ({
  get isDesktop() {
    return world.desktop
  },
}))
vi.mock('../../updates/src/api', () => ({
  get webChannel() {
    return world.web
  },
  updates: {
    get channel() {
      return world.channel
    },
  },
}))
const { versionField, versionSaid } = await import('./version')
beforeEach(() => {
  world.desktop = false
  world.web = null
  world.channel = 'stable'
})
describe('the version', () => {
  test('says the channel a desktop follows beside it, and copies the version alone', () => {
    world.desktop = true
    world.channel = 'unstable'
    expect(versionSaid()).toBe('under test, Unstable')
    expect(versionField()).toMatchObject({ copies: 'under test' })
  })
  test('says the build the web app was served beside it, and the commit it was built from', () => {
    world.web = 'stable'
    expect(versionSaid()).toBe('under test (c0ffee1), Stable')
  })
  test("says the edge's commit, which its number does not, and copies both", () => {
    world.web = 'unstable'
    expect(versionSaid()).toBe('under test (c0ffee1), Unstable')
    expect(versionField()).toMatchObject({ copies: 'under test (c0ffee1)' })
  })
  test('is alone on a phone, whose updates are the store’s', () => {
    expect(versionSaid()).toBe('under test')
  })
})
