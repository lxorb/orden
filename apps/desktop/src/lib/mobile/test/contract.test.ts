import { describe, expect, test } from 'vitest'
import { startHanded } from '../src/api'
describe('the module stands on its own', () => {
  test('off the phone, listens for nothing', () => {
    startHanded()()
    expect((globalThis as { __ordenHanded?: unknown }).__ordenHanded).toBeUndefined()
  })
})
