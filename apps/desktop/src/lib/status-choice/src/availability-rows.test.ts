import { describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ user: { id: 'a', availability: 'away' }, chosen: [] as string[] }))
vi.mock('../../accounts/src/api', async (actual) => ({
  ...(await actual<typeof import('../../accounts/src/api')>()),
  account: {
    get user() {
      return held.user
    },
  },
  chooseAvailability: (one: string) => {
    held.chosen.push(one)
    return Promise.resolve()
  },
}))
const { availabilityRows } = await import('./availability-rows')

describe('the status rows of the profile menu', () => {
  test('are the four choices, each with its dot and icon, the current one ticked', () => {
    const rows = availabilityRows()
    expect(rows.map((one) => [one.label, one.checked])).toEqual([
      ['Online', false],
      ['Away', true],
      ['Do not disturb', false],
      ['Offline', false],
    ])
    expect(rows.every((one) => one.icon && one.dot)).toBe(true)
  })
  test('choose the availability of the account', () => {
    availabilityRows()[2]?.run()
    expect(held.chosen).toEqual(['dnd'])
  })
})
