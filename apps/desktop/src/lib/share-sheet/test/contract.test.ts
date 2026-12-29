import { describe, expect, test } from 'vitest'
import * as api from '../src/api'

describe('the share sheet', () => {
  test('gives its sheet and its toast only through a door, so nothing draws until a share arrives', () => {
    expect(Object.keys(api).sort()).toEqual([
      'arrivedFrom',
      'eachShared',
      'isNote',
      'isPicture',
      'shareShown',
      'sharedBytes',
    ])
  })
})
