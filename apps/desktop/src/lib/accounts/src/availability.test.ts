import { describe, expect, test } from 'vitest'
import { availabilityOf, presenceOfMine, readAvailability } from './availability'

const quiet = { emoji: '', text: '', until: null, quiet: true }
describe('an availability', () => {
  test('reads one of the four and anything else as online', () => {
    expect(readAvailability('dnd')).toBe('dnd')
    expect(readAvailability('busy')).toBe('online')
    expect(readAvailability(undefined)).toBe('online')
  })
  test('of an account comes from its choice, or from an older server’s switches', () => {
    expect(availabilityOf({ availability: 'away', hidden: true })).toBe('away')
    expect(availabilityOf({ hidden: true, status: quiet })).toBe('offline')
    expect(availabilityOf({ status: quiet })).toBe('dnd')
    expect(availabilityOf({})).toBe('online')
  })
  test('of my own is the presence my avatar shows', () => {
    expect(presenceOfMine('online')).toBe('active')
    expect(presenceOfMine('dnd')).toBe('active')
    expect(presenceOfMine('away')).toBe('away')
    expect(presenceOfMine('offline')).toBe('offline')
  })
})
