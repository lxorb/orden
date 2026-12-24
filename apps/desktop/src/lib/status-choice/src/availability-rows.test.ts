import { providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ user: { id: 'a', availability: 'away' }, chosen: [] as string[], refused: false }))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get user() {
      return held.user
    },
  },
}))
vi.mock('../../profiles/src/api', () => ({
  chooseAvailability: (one: string) => {
    held.chosen.push(one)
    return held.refused ? Promise.reject(new TypeError('offline')) : Promise.resolve()
  },
}))
const say = vi.fn()
providePort('shell.notice', { say })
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
  test('say so when the account did not take the choice', async () => {
    held.refused = true
    availabilityRows()[3]?.run()
    await vi.waitFor(() => expect(say).toHaveBeenCalledWith('That could not be saved.'))
  })
})
