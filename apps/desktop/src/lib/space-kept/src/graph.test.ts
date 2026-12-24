import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { type Dial, DEFAULT_GRAPH, DIALS, graphSettingsOf, MOST_GROUPS, SpaceGraphSettings } from './graph.svelte'

vi.stubGlobal('localStorage', memoryStorage())
const ROOT = '/space'
let graph: SpaceGraphSettings
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  graph = new SpaceGraphSettings(() => ROOT)
})
afterEach(() => {
  if (vi.isFakeTimers()) vi.clearAllTimers()
  vi.useRealTimers()
})
describe('what a space says about its graph', () => {
  test.each(Object.entries(DIALS))('holds its %s to what the card offers', (name, { least, most }) => {
    const turned = (to: number) => {
      graph.set({ [name]: to })
      return graph.here[name as Dial]
    }
    expect([turned(-1e4), turned(1e4)]).toEqual([least, most])
  })
  test('takes at most one colour group per colour the theme names', () => {
    const many = Array.from({ length: MOST_GROUPS + 3 }, (_one, index) => ({
      query: `tag:t${index}`,
      colour: 1,
    }))
    graph.set({ groups: many })
    expect(graph.here.groups).toHaveLength(MOST_GROUPS)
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
