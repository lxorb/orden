import { describe, expect, test } from 'vitest'
import { isHiddenTabs, onLeaving, sharedGoesTo } from './sets'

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
