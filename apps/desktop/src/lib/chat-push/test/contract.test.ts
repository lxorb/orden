import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { watchPush } from '../src/api'

const SRC = join(import.meta.dirname, '..', 'src')
describe('the module stands on its own', () => {
  test('reaches no app module but accounts, the hub and the platform', () => {
    const reached = readdirSync(SRC)
      .filter((name) => !name.includes('.test.'))
      .flatMap((name) =>
        [...readFileSync(join(SRC, name), 'utf8').matchAll(/from '\.\.\/\.\.\/([a-z-]+)\/src\/api'/g)].map(
          (found) => found[1],
        ),
      )
    expect([...new Set(reached)].sort()).toEqual(['accounts', 'hub', 'platform'])
  })
})
describe('where there is no phone to ask for a token', () => {
  test('nothing is watched and nothing is asked of the server', () => {
    watchPush('chat')
    expect((globalThis as { __ordenPushToken?: unknown }).__ordenPushToken).toBeUndefined()
  })
})
