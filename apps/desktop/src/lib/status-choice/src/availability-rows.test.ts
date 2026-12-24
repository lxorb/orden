import { describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ user: { id: 'a', availability: 'away' }, chosen: [] as string[] }))
vi.mock('../../accounts/src/api', async (actual) => ({
  ...(await actual<typeof import('../../accounts/src/api')>()),
  account: {
    get user() {
      return held.user
    },
  },
}))
vi.mock('../../profiles/src/api', () => ({
  chooseAvailability: (one: string) => {
    held.chosen.push(one)
    return Promise.resolve()
  },
}))
const { availabilityRows } = await import('./availability-rows')

const shown = () => availabilityRows().map((one) => (one ? [one.label, one.detail ?? ''] : '---'))
describe('the status rows of the profile menu', () => {
  test('put the current status first, apart from the other three', () => {
    expect(shown()).toEqual([
      ['Away', ''],
      '---',
      ['Online', ''],
      ['Do not disturb', 'You won’t get notifications'],
      ['Offline', 'You’ll appear offline'],
    ])
    held.user = { id: 'a', availability: 'offline' }
    expect(shown()[0]).toEqual(['Offline', 'You’ll appear offline'])
  })
  test('draw one coloured status mark each and no other icon', () => {
    for (const one of availabilityRows()) {
      if (!one) continue
      expect(one.icon).toHaveLength(1)
      expect(one.icon?.[0]?.[1]).toMatchObject({ fill: 'currentColor', stroke: 'none' })
      expect(one.tint).toMatch(/^var\(--/)
    }
  })
  test('choose the availability of the account', () => {
    held.user = { id: 'a', availability: 'away' }
    availabilityRows()[3]?.run()
    expect(held.chosen).toEqual(['dnd'])
  })
})
