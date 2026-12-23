import { describe, expect, test } from 'vitest'
import { dayOf } from '../../platform/src/api'
import { screenOf, TrackNav, WIDE } from '../src/api'

const DAY = new Date(2026, 10, 19).getTime()
describe('the Orden Track shell', () => {
  test('is doors and its own navigation, so loading the api draws nothing', async () => {
    expect(Object.keys(await import('../src/api')).sort()).toEqual(['TrackNav', 'WIDE', 'loadTrackApp', 'screenOf'])
    expect(WIDE).toBe(600)
  })
  test('follows its own links to a screen, and no other app’s', () => {
    expect(screenOf('orden-track://day')).toBe('day')
    expect(screenOf('orden-track://stats/')).toBe('stats')
    expect(screenOf('orden-track://settings')).toBe(null)
    expect(screenOf('orden://day')).toBe(null)
  })
  test('closes every page over the screens when a screen is asked for, by a tab or a link', () => {
    const nav = new TrackNav()
    nav.drill = { activity: 'uni', from: DAY, to: DAY + 86_400_000 }
    nav.settings = true
    nav.activity = 'uni'
    nav.places = { from: DAY, to: DAY + 86_400_000 }
    nav.timeline = true
    nav.show('stats')
    const rest = new TrackNav()
    const pages = ['activity', 'activities', 'settings', 'drill', 'places', 'timeline'] as const
    expect(pages.filter((one) => nav[one] !== rest[one])).toEqual([])
    expect(nav.screen).toBe('stats')
  })
  test.each([
    [{ range: 'day', from: null, to: null, day: '2026-11-19' }, 'day', '2026-11-19', { kind: 'day', at: null }],
    [{ range: 'day', from: null, to: null, day: null }, 'day', dayOf(), { kind: 'day', at: null }],
    [{ range: 'custom', from: null, to: null, day: null }, 'day', dayOf(), { kind: 'day', at: null }],
    [{ range: 'week', from: null, to: null, day: null }, 'stats', dayOf(), { kind: 'week', at: null }],
    [{ range: 'year', from: null, to: null, day: '2026-11-19' }, 'stats', dayOf(), { kind: 'year', at: '2026-11-19' }],
    [
      { range: 'custom', from: '2026-11-19', to: '2026-11-21', day: null },
      'stats',
      dayOf(),
      { kind: 'custom', from: '2026-11-19', to: '2026-11-21' },
    ],
  ] as const)('opens %j on %s', (spec, screen, day, range) => {
    const nav = new TrackNav()
    nav.open(spec)
    expect([nav.screen, nav.day, nav.range]).toEqual([screen, day, range])
  })
})
