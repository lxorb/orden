import { describe, expect, test } from 'vitest'
import {
  stands,
  AVAILABILITIES,
  AVAILABILITY_LOOKS,
  availabilityOf,
  presenceOfMine,
  readAvailability,
  shownAvailability,
  wornAvailability,
} from './availability'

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
  test('worn by my own avatar follows the connection and the keyboard, but never turns into Do not disturb', () => {
    const worn = (['online', 'away', 'dnd', 'offline'] as const).map((availability) =>
      (['active', 'away', 'offline'] as const).map((here) => wornAvailability({ availability }, here)),
    )
    expect(worn).toEqual([
      ['online', 'away', 'offline'],
      ['away', 'away', 'offline'],
      ['dnd', 'dnd', 'offline'],
      ['offline', 'offline', 'offline'],
    ])
  })
  test('of somebody else is shown only while they are here, and Do not disturb before Away', () => {
    expect(shownAvailability('offline', quiet)).toBeNull()
    expect(shownAvailability(null, null)).toBeNull()
    expect(shownAvailability('away', quiet)).toBe('dnd')
    expect(shownAvailability('away', null)).toBe('away')
    expect(shownAvailability('active', null)).toBe('online')
  })
  test('has one filled shape each, Away a moon, Do not disturb a bar and Offline a ring cut out of it', () => {
    for (const one of AVAILABILITIES) {
      const [[tag, attrs]] = AVAILABILITY_LOOKS[one].icon as [[string, Record<string, string>]]
      expect([tag, attrs.fill, attrs.stroke]).toEqual(['path', 'currentColor', 'none'])
    }
    const holes = (one: (typeof AVAILABILITIES)[number]) =>
      String(AVAILABILITY_LOOKS[one].icon[0]?.[1].d ?? '').split('M').length - 1
    expect(AVAILABILITIES.map(holes)).toEqual([1, 1, 2, 2])
  })
})
describe('a status', () => {
  test('stands until its moment and not at it', () => {
    expect(stands({ until: 1000 }, 999)).toBe(true)
    expect(stands({ until: 1000 }, 1000)).toBe(false)
    expect(stands({ until: null }, Number.MAX_SAFE_INTEGER)).toBe(true)
    expect(stands(null, 0)).toBe(false)
  })
})
