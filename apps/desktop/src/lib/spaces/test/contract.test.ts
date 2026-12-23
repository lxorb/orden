import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { render } from 'svelte/server'
import { settingsPartsIn } from '@orden/contracts'
import { chatsUnreadBesides, chatsUnreadIn, SpaceBadge, spaceMenu } from '../src/api'

const SPACE = { id: 's', name: 'Notes', root: '/s' }
describe('the spaces', () => {
  test('offer to delete a space of one’s own and leave its name and icon to its settings', () => {
    const labels = spaceMenu(SPACE, () => undefined).flatMap((one) => (one && 'label' in one ? [one.label] : []))
    expect(labels).toContain('Settings')
    expect(labels).not.toContain('Rename')
    expect(labels).not.toContain('Choose an icon')
    expect(labels).toContain('Delete space')
    expect(labels).not.toContain('Leave space')
  })
  test('share and publish no space from its menu: a space is shared from its settings, notes from their header', () => {
    const labels = spaceMenu(SPACE, () => undefined).flatMap((one) => (one && 'label' in one ? [one.label] : []))
    expect(labels).not.toContain('Share')
    expect(labels).not.toContain('Publish')
  })
  test('hold the archived spaces in a Settings section of their own', () => {
    const [part, ...more] = settingsPartsIn('archived')
    expect(more).toEqual([])
    expect(part?.shown()).toBe(true)
    expect(part?.places?.().map((one) => one.label)).toEqual(['Unarchive'])
  })
})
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
describe('the General part of a space in Settings', () => {
  test('comes first in the space section, in a card, and is found by its name and icon', () => {
    const general = settingsPartsIn('space').find((one) => one.order === 0)
    expect(general).toMatchObject({ section: 'space', card: true, order: 0 })
    const said = general?.places?.().flatMap((one) => [one.label, ...one.text]) ?? []
    expect(said).toEqual(expect.arrayContaining(['Name', 'Rename', 'Icon']))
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
