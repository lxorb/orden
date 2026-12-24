import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  daysAgo,
  elapsed,
  englishFor,
  localDate,
  localNumber,
  midnightOf,
  nearestLanguage,
  region,
  systemLocale,
} from './region'

const AFTERNOON = Date.UTC(2026, 10, 12, 13, 5)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
describe('the region the app formats with', () => {
  test('is the one the desktop system tells, whatever language the engine runs in', () => {
    vi.stubGlobal('__ORDEN_REGION__', 'de-CH')
    expect(region()).toBe('en-CH-u-hc-h23')
    vi.stubGlobal('__ORDEN_REGION__', 'en-US')
    expect(region()).toBe('en-US-u-hc-h12')
  })
  test('is English, laid out the way the system’s region writes it', () => {
    expect(englishFor('de-CH')).toBe('en-CH-u-hc-h23')
    expect(englishFor('en-US')).toBe('en-US-u-hc-h12')
    expect(englishFor('ja')).toMatch(/^en-JP\b/)
  })
  test('so a clock keeps the system’s hours while the words stay English', () => {
    const swiss = new Intl.DateTimeFormat(englishFor('de-CH'), {
      month: 'long',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(AFTERNOON)
    expect(swiss).toContain('November')
    expect(swiss).toContain('13:05')
  })
  test('is what dates and numbers are written in', () => {
    expect(localDate(AFTERNOON, { dateStyle: 'medium', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat(region(), { dateStyle: 'medium', timeZone: 'UTC' }).format(AFTERNOON),
    )
    expect(localNumber(12345.5)).toBe(new Intl.NumberFormat(region()).format(12345.5))
    expect(region()).toMatch(/^en\b/)
  })
  test.each([
    ['Europe/Zurich', '14:05', 'Thursday'],
    ['Asia/Tokyo', '22:05', 'Thursday'],
    ['Asia/Kolkata', '18:35', 'Thursday'],
    ['Pacific/Auckland', '02:05', 'Friday'],
  ])('is said on the clock of the zone the device is in now, %s', (zone, clock, weekday) => {
    vi.stubGlobal('__ORDEN_REGION__', 'de-CH')
    vi.stubEnv('TZ', zone)
    expect(localDate(AFTERNOON, { hour: '2-digit', minute: '2-digit' })).toBe(clock)
    expect(localDate(new Date(AFTERNOON), { weekday: 'long' })).toBe(weekday)
    expect(localDate(AFTERNOON, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' })).toBe('22:05')
  })
})
test.each([
  ['the autumn day of 25 hours', '2026-10-25T23:30', '2026-10-24T23:30', 1],
  ['the morning after the spring day of 23 hours', '2026-03-30T00:15', '2026-03-28T23:30', 2],
  ['one minute over midnight', '2026-11-12T00:00', '2026-11-11T23:59', 1],
  ['the end of the same day', '2026-10-25T23:59', '2026-10-25T00:00', 0],
])('days ago are counted by the calendar on %s', (_, now, at, days) => {
  vi.stubEnv('TZ', 'Europe/Zurich')
  expect(daysAgo(new Date(at), new Date(now))).toBe(days)
})
describe('the language the system reads in', () => {
  const engine = new Intl.DateTimeFormat().resolvedOptions().locale
  test('is the one the desktop system tells, apart from its region', () => {
    vi.stubGlobal('__ORDEN_LANGUAGE__', 'gsw-CH')
    vi.stubGlobal('__ORDEN_REGION__', 'en-US')
    expect(systemLocale()).toBe('gsw-CH')
    expect(region()).toBe('en-US-u-hc-h12')
  })
  test('is the engine’s where nothing is told, as on the web and the phones', () => {
    expect(systemLocale()).toBe(engine)
    vi.stubGlobal('__ORDEN_LANGUAGE__', 'de-CH')
    expect(region()).toBe(englishFor(engine))
  })
  test('has a nearest kin for a language few things are made in', () => {
    expect(['gsw-CH', 'gsw', 'no-NO', 'de-CH', 'nb', 'en-US'].map(nearestLanguage)).toEqual([
      'de-CH',
      'de',
      'nb-NO',
      'de-CH',
      'nb',
      'en-US',
    ])
  })
})
describe('a length on a clock', () => {
  test('reads as minutes and seconds, with hours only past the hour', () => {
    expect([elapsed(0), elapsed(9), elapsed(70), elapsed(725.4)]).toEqual(['0:00', '0:09', '1:10', '12:05'])
    expect([elapsed(3609), elapsed(3600 * 2 + 61)]).toEqual(['1:00:09', '2:01:01'])
  })
  test('and never reads as a negative one', () => {
    expect(elapsed(-5)).toBe('0:00')
  })
})
describe('the midnight a moment falls after', () => {
  test('is the start of its day on this clock', () => {
    const at = new Date(2026, 8, 12, 23, 59).getTime()
    expect(midnightOf(at)).toBe(new Date(2026, 8, 12).getTime())
    expect(midnightOf(midnightOf(at))).toBe(midnightOf(at))
  })
})
