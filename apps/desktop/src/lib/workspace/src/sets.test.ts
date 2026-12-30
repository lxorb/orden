import { describe, expect, test } from 'vitest'
import { isHiddenTabs, onLeaving } from './sets'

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
