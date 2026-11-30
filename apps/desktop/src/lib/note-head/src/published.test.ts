import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ asked: [] as string[], refuse: false }))
vi.mock('../../accounts/src/api', () => ({
  account: {
    accountToken: 'session',
    loadSpaces: () => {
      world.asked.push('spaces')
      return Promise.resolve()
    },
  },
  api: {
    publishNote: (_token: string, _space: string, note: string) => {
      world.asked.push(`publish ${note}`)
      return world.refuse
        ? Promise.reject(new Error('no'))
        : Promise.resolve({ published: { slug: 'page', url: 'https://orden.so/p/page' } })
    },
    unpublishNote: (_token: string, _space: string, note: string) => {
      world.asked.push(`unpublish ${note}`)
      return Promise.resolve({ ok: true })
    },
  },
}))
vi.mock('../../ui-kit/src/api', () => ({
  message: (_error: unknown, fallback: string) => fallback,
}))
import { publishing } from './published.svelte'

beforeEach(() => {
  world.asked = []
  world.refuse = false
  publishing.held = {}
})
describe('the sidebar learns of a publish at once (lxorb/orden-issues#1924)', () => {
  test('publishing reads the spaces again, which carry the published note', async () => {
    await publishing.publish('space-1', 'note-1')
    expect(world.asked).toEqual(['publish note-1', 'spaces'])
  })
  test('and so does unpublishing', async () => {
    await publishing.unpublish('space-1', 'note-1')
    expect(world.asked).toEqual(['unpublish note-1', 'spaces'])
  })
  test('a refused publish changes nothing and reads nothing again', async () => {
    world.refuse = true
    await publishing.publish('space-1', 'note-1')
    expect(world.asked).toEqual(['publish note-1'])
    expect(publishing.error).toBe('could not reach the server')
  })
})
