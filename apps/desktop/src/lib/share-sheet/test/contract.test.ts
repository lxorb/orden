import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import * as api from '../src/api'

describe('the share sheet', () => {
  test('gives its sheet and its toast only through doors, so nothing draws until a share arrives', () => {
    expect(Object.keys(api).sort()).toEqual([
      'arrivedFrom',
      'countOf',
      'eachShared',
      'isNote',
      'isPicture',
      'keepShared',
      'lastShared',
      'pictureUrl',
      'placeFor',
      'placeRows',
      'previewOf',
      'shareSheet',
      'shareShown',
      'sharedBytes',
      'spaceFor',
    ])
  })
  test('reaches no workspace, spaces, chats or todos, so every phone app can carry it', () => {
    const src = join(import.meta.dirname, '..', 'src')
    const reached = readdirSync(src).flatMap((name) =>
      [...readFileSync(join(src, name), 'utf8').matchAll(/from '\.\.\/\.\.\/([a-z-]+)\/src\/api'/g)].map(
        (found) => found[1],
      ),
    )
    expect([...new Set(reached)].sort()).toEqual(['platform', 'ui-controls', 'ui-kit'])
  })
})
