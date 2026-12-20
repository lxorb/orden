import { expect, test } from 'vitest'
import { drawnAs } from '../src/api'

test('a chat is drawn as nothing where the app has no ai', () => {
  expect(drawnAs({ kind: 'chat', path: null, reading: false })).toBeNull()
})
