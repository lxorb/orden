import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import {
  DEEPEST,
  DEFAULT_GRAPH,
  graphSettingsOf,
  LEAST_DISTANCE,
  LEAST_PUSH,
  MOST_DISTANCE,
  MOST_GROUPS,
  MOST_PUSH,
  SpaceGraphSettings,
} from './graph.svelte'
import { settleUp } from '../../parting/src/api'

const store = memoryStorage()
const set = vi.spyOn(store, 'setItem')
vi.stubGlobal('localStorage', store)
const ROOT = '/space'
let graph: SpaceGraphSettings
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  graph = new SpaceGraphSettings(() => ROOT)
})
afterEach(() => {
  settleUp()
  if (vi.isFakeTimers()) vi.clearAllTimers()
  vi.useRealTimers()
})
describe('what a space says about its graph', () => {
  test('starts as the defaults, which is a picture of everything', () => {
    expect(graph.here).toEqual(DEFAULT_GRAPH)
    expect(graph.here.filter).toBe('')
    expect(graph.here.orphans).toBe(true)
    expect(graph.here.depth).toBe(1)
  })
  test('changes what is named and leaves the rest', () => {
    graph.set({ filter: 'tag:work' })
    graph.set({ arrows: true })
    expect(graph.here.filter).toBe('tag:work')
    expect(graph.here.arrows).toBe(true)
    expect(graph.here.orphans).toBe(true)
  })
  test('holds a spread and a depth to what the card offers', () => {
    graph.set({ spread: 99, depth: 9 })
    expect(graph.here.spread).toBe(4)
    expect(graph.here.depth).toBe(DEEPEST)
  })
  test('holds the two remaining forces to their dials, at their old values', () => {
    expect(graph.here.distance).toBe(36)
    expect(graph.here.push).toBe(150)
    graph.set({ distance: 900, push: 9000 })
    expect(graph.here.distance).toBe(MOST_DISTANCE)
    expect(graph.here.push).toBe(MOST_PUSH)
    graph.set({ distance: 0, push: 0 })
    expect(graph.here.distance).toBe(LEAST_DISTANCE)
    expect(graph.here.push).toBe(LEAST_PUSH)
  })
  test('takes at most one colour group per colour the theme names', () => {
    const many = Array.from({ length: MOST_GROUPS + 3 }, (_one, index) => ({
      query: `tag:t${index}`,
      colour: 1,
    }))
    graph.set({ groups: many })
    expect(graph.here.groups).toHaveLength(MOST_GROUPS)
  })
  test('and keeps a group with nothing typed in it yet', () => {
    graph.set({ groups: [{ query: '', colour: 3 }] })
    expect(graph.here.groups).toEqual([{ query: '', colour: 3 }])
  })
  test('goes back to the defaults when reset', () => {
    graph.set({ filter: 'plan', orphans: false, arrows: true, spread: 2 })
    graph.reset()
    expect(graph.here).toEqual(DEFAULT_GRAPH)
  })
})
describe('reading what storage answers with', () => {
  test('leaves whatever does not read as a setting at its default', () => {
    expect(graphSettingsOf({ filter: 7, orphans: 'yes', depth: null })).toEqual(DEFAULT_GRAPH)
    expect(graphSettingsOf(null)).toEqual(DEFAULT_GRAPH)
    expect(graphSettingsOf('all of it')).toEqual(DEFAULT_GRAPH)
  })
})
describe('a whole view, taken at once', () => {
  test('is the picture that bookmark was kept from', () => {
    graph.take('{"filter":"tag:work","arrows":true,"depth":2}')
    expect(graph.here.filter).toBe('tag:work')
    expect(graph.here.arrows).toBe(true)
    expect(graph.here.depth).toBe(2)
    expect(graph.here.orphans).toBe(DEFAULT_GRAPH.orphans)
  })
  test('and a row with nothing in it leaves the picture alone', () => {
    graph.set({ filter: 'tag:now' })
    graph.take(undefined)
    graph.take('not json')
    graph.take('')
    expect(graph.here.filter).toBe('tag:now')
  })
  test('and carries every setting the card can change, not a chosen few', () => {
    const kept = {
      filter: 'tag:work',
      orphans: false,
      attachments: true,
      groups: [{ query: 'tag:later', colour: 4 }],
      spread: 2,
      gather: false,
      distance: 60,
      push: 220,
      arrows: true,
      sized: false,
      lines: 3,
      fade: 2,
      depth: 4,
    }
    graph.take(JSON.stringify(kept))
    expect(graph.here).toEqual(kept)
    expect(Object.keys(graph.here).sort()).toEqual(Object.keys(DEFAULT_GRAPH).sort())
  })
})
describe('what the account holds', () => {
  test('and this machine keeps its own where the account has said nothing yet', () => {
    graph.set({ filter: 'plan' })
    graph.adopt(ROOT, {}, 'u1')
    expect(graph.here.filter).toBe('plan')
  })
  test('and a service too old to know about the picture takes nothing away', () => {
    graph.set({ filter: 'plan' })
    graph.adopt(ROOT, undefined, 'u1')
    expect(graph.here.filter).toBe('plan')
  })
  test('and a picture changed while the account could not hear it stays changed', () => {
    graph.adopt(ROOT, { filter: 'tag:work' }, 'u1')
    graph.set({ filter: 'plan' })
    settleUp()
    graph.adopt(ROOT, { filter: 'tag:work' }, 'u1')
    expect(graph.here.filter).toBe('plan')
    expect(new SpaceGraphSettings(() => ROOT).here.filter).toBe('plan')
  })
})
describe('typing a filter', () => {
  test('writes storage once when the typing stops, not once a letter, in one space and then another', () => {
    vi.useFakeTimers()
    try {
      let root = ROOT
      graph = new SpaceGraphSettings(() => root)
      set.mockClear()
      for (const filter of ['t', 'ta', 'tag', 'tag:', 'tag:w', 'tag:wo', 'tag:work']) {
        graph.set({ filter })
      }
      expect(set).toHaveBeenCalledTimes(0)
      expect(graph.here.filter).toBe('tag:work')
      root = '/other'
      for (const filter of ['o', 'on', 'one', 'one ', 'one m', 'one mo', 'one mor', 'one more']) {
        vi.advanceTimersByTime(200)
        graph.set({ filter })
      }
      expect(set).toHaveBeenCalledTimes(0)
      settleUp()
      expect(set).toHaveBeenCalledTimes(1)
      expect(new SpaceGraphSettings(() => ROOT).here.filter).toBe('tag:work')
      expect(new SpaceGraphSettings(() => root).here.filter).toBe('one more')
    } finally {
      vi.useRealTimers()
    }
  })
})
