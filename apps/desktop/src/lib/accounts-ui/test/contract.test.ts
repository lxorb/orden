import { describe, expect, test } from 'vitest'
import { settingsPartsIn } from '@orden/contracts'
import '../src/api'

describe('the members of a space', () => {
  test('are the Members page of Settings, in a card, hidden while signed out (#2617)', () => {
    const [part, ...more] = settingsPartsIn('members')
    expect(more).toEqual([])
    expect(part?.card).toBe(true)
    expect(part?.shown()).toBe(false)
    expect(part?.places?.()[0]?.text).toContain('Admin')
  })
})
