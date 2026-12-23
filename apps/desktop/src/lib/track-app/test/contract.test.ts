import { describe, expect, test } from 'vitest'
import { screenOf, specOf, TrackNav, WIDE } from '../src/api'

const DAY = new Date(2026, 10, 19).getTime()
describe('the Orden Track shell', () => {
  test('is doors and its own navigation, so loading the api draws nothing', async () => {
    expect(Object.keys(await import('../src/api')).sort()).toEqual([
      'TrackNav',
      'WIDE',
      'loadTrackApp',
      'screenOf',
      'specOf',
    ])
    expect(WIDE).toBe(600)
  })
  test('goes back one page at a time: an activity, the activities, Settings, the time of one activity, where time went, the timeline, the screen, then out of the app', () => {
    const nav = new TrackNav()
    expect(nav.back()).toBe(false)
    nav.showDay(DAY + 3_600_000)
    nav.drill = { activity: 'uni', from: DAY, to: DAY + 86_400_000 }
    nav.settings = true
    nav.activities = true
    nav.activity = 'uni'
    nav.places = { from: DAY, to: DAY + 86_400_000 }
    nav.timeline = true
    const left = ['activity', 'activities', 'settings', 'drill', 'places', 'timeline', 'screen'] as const
    const rest = new TrackNav()
    for (const at of left.keys()) {
      expect(left.map((one) => nav[one] === rest[one]).indexOf(false)).toBe(at)
      expect(nav.back()).toBe(true)
    }
    expect(nav.day).toBe(DAY)
    expect(nav.back()).toBe(false)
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
    nav.back()
    expect([nav.screen, nav.deep]).toEqual(['now', false])
  })
  test('opens the tracker where a time spec points: a day, a range of the stats, else today', () => {
    expect(specOf({ range: 'day', from: null, to: null, day: DAY + 5 })).toEqual({
      screen: 'day',
      day: DAY,
      range: null,
    })
    expect(specOf({ range: 'week', from: null, to: null, day: null })).toEqual({
      screen: 'stats',
      day: null,
      range: { kind: 'week', at: null },
    })
    expect(specOf({ range: 'custom', from: DAY, to: DAY + 86_400_000 * 2, day: null }).range).toEqual({
      kind: 'custom',
      from: DAY,
      to: new Date(2026, 10, 21).getTime(),
    })
    expect(specOf({ range: 'year', from: null, to: null, day: DAY + 5 })).toEqual({
      screen: 'stats',
      day: null,
      range: { kind: 'year', at: DAY },
    })
    expect(specOf({ range: 'day', from: null, to: null, day: null })).toEqual({ screen: 'day', day: null, range: null })
    expect(specOf({ range: 'custom', from: null, to: null, day: null }).screen).toBe('day')
    const nav = new TrackNav()
    nav.open({ range: 'month', from: null, to: null, day: null })
    expect([nav.screen, nav.range]).toEqual(['stats', { kind: 'month', at: null }])
  })
})
