import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { render } from 'svelte/server'
import { chatsUnreadBesides, chatsUnreadIn, SpaceBadge } from '../src/api'

const SPACE = { id: 's', name: 'Notes', root: '/s' }
describe('the unread chats of a space', () => {
  const badge = (unread: number) =>
    /class="count[^"]*">([^<]*)</.exec(render(SpaceBadge, { props: { space: SPACE, unread } }).body)?.[1] ?? null
  test('sit at the corner of its icon, 9+ past 9 on a desktop and nothing at 0', () => {
    expect(badge(5)).toBe('5')
    expect(badge(9)).toBe('9')
    expect(badge(120)).toBe('9+')
    expect(badge(0)).toBeNull()
  })
  test('are none while no chats are there to say any', () => {
    expect(chatsUnreadIn('/s')).toBe(0)
    expect(chatsUnreadBesides([SPACE, { id: 't', name: 'Team', root: '/t' }], '/s')).toBe(0)
  })
})
describe('the space menu', () => {
  test('catches a press outside it with a clear scrim, which covers nothing of a page under it (#2484)', () => {
    const source = readFileSync(join(import.meta.dirname, '..', 'src', 'SpaceMenu.svelte'), 'utf8')
    const [tag = '', classes = ''] = /<div class="([^"]*\bcatch\b[^"]*)"[^>]*>/.exec(source) ?? []
    expect(classes.split(' ')).toEqual(expect.arrayContaining(['catch', 'orden-scrim', 'is-clear']))
    expect(tag).not.toContain('data-covers')
  })
})
