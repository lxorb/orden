import { describe, expect, test } from 'vitest'
import { GLOBAL, isHiddenTabs, onLeaving, readSets, setKey, sharedGoesTo } from './sets'

describe('which set a space shows', () => {
  test('its own, every space', () => {
    expect(setKey('work')).toBe('work')
    expect(setKey('home')).toBe('home')
  })
  test("the window's own where there is no space at all", () => {
    expect(setKey(null)).toBe(GLOBAL)
  })
})
describe('where the set every Global space shared goes', () => {
  const spaces = ['work', 'home', 'uni']
  test('to the first space that shared it and has no set of its own yet', () => {
    expect(sharedGoesTo(spaces, new Set(['work']), () => false)).toBe('home')
    expect(sharedGoesTo(spaces, new Set(), (one) => one === 'work')).toBe('home')
  })
  test('nowhere where every space has a set of its own', () => {
    expect(sharedGoesTo(spaces, new Set(['work', 'home']), (one) => one === 'uni')).toBeNull()
  })
})
describe('what leaving a set does with its pages', () => {
  test('nothing at all where nothing is running, whatever was chosen', () => {
    expect(onLeaving('ask', 0)).toBe('run')
    expect(onLeaving('pause', 0)).toBe('run')
  })
  test('what was chosen where something runs, the question until somebody answers', () => {
    expect(onLeaving('ask', 2)).toBe('ask')
    expect(onLeaving('pause', 1)).toBe('pause')
    expect(onLeaving('run', 1)).toBe('run')
  })
  test('only the three answers are answers', () => {
    expect(['run', 'pause', 'ask'].every(isHiddenTabs)).toBe(true)
    expect(isHiddenTabs('keep')).toBe(false)
    expect(isHiddenTabs(null)).toBe(false)
  })
})
describe('the sets as the session writes them', () => {
  const layout = {
    frame: { kind: 'pane', pane: { id: 'p', tabs: [], active: 0, linked: false } },
    focused: 'p',
    panel: 'outline',
  }
  test('the set on screen and each set put aside, with its right side', () => {
    const read = readSets({ on: 'work', aside: { global: { layout, right: 'links' } } })
    expect(read?.on).toBe('work')
    expect(read?.aside.global?.right).toBe('links')
    expect(read?.aside.global?.layout.panel).toBe('outline')
  })
  test('a set that does not read as one costs that set and nothing else', () => {
    const read = readSets({
      on: 'global',
      aside: { work: { layout: 'nonsense' }, home: { layout, right: 'nothing' } },
    })
    expect(Object.keys(read?.aside ?? {})).toEqual(['home'])
    expect(read?.aside.home?.right).toBeNull()
  })
  test('nothing at all for what is not the shape', () => {
    expect(readSets(undefined)).toBeNull()
    expect(readSets({ aside: {} })).toBeNull()
    expect(readSets({ on: 'global', aside: [] })).toBeNull()
  })
})
