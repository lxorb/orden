import { describe, expect, test } from 'vitest'
import { keptForGood } from '../src/api'
describe('asking the browser to keep what is here', () => {
  test('with no browser storage to ask, nothing is asked and nothing is held', async () => {
    expect(keptForGood.able).toBe(false)
    await keptForGood.ask()
    await keptForGood.again()
    expect(keptForGood.held).toBeNull()
  })
})
