import { describe, expect, test } from 'vitest'
import { watchPush } from '../src/api'
describe('where there is no phone to ask for a token', () => {
  test('nothing is watched and nothing is asked of the server', () => {
    watchPush('chat')
    expect((globalThis as { __ordenPushToken?: unknown }).__ordenPushToken).toBeUndefined()
  })
})
