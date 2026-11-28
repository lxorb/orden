import { describe, expect, test, vi } from 'vitest'
import { openTodoNote } from '../src/lib/todo-notes'

const desk = vi.hoisted(() => ({
  notes: new Map<string, Record<string, string>>(),
  followed: [] as unknown[][],
}))
vi.mock('../src/lib/workspace/src/api', () => ({
  workspace: {
    spaces: [
      { id: 'home', root: '/s/home' },
      { id: 'work', root: '/s/work' },
    ],
    activeSpace: { id: 'work', root: '/s/work' },
  },
  followNote: (...said: unknown[]) => void desk.followed.push(said),
}))
vi.mock('../src/lib/link-index/src/api', () => ({
  links: {
    spaceRead: async () => undefined,
    reachedOf: (from: string, link: { target: string }) => desk.notes.get(from)?.[link.target] ?? null,
  },
}))

describe('the note a todo links to, in an app that has notes', () => {
  test('a note chip opens only a note that is there, first in the space in sight, then in the other spaces, and after a rename the renamed one', async () => {
    desk.notes.set('/s/home', { Plan: 'Work/Plan.md', Only: 'Only.md' })
    desk.notes.set('/s/work', { Plan: 'Plan.md' })
    desk.followed.length = 0
    await openTodoNote('Gone')
    expect(desk.followed).toEqual([])
    await openTodoNote('Plan')
    await openTodoNote('Only')
    expect(desk.followed).toEqual([
      [{ path: 'Plan.md', target: 'Plan', heading: null, block: null, page: null }, undefined, '/s/work'],
      [{ path: 'Only.md', target: 'Only', heading: null, block: null, page: null }, undefined, '/s/home'],
    ])
    desk.notes.set('/s/home', { Roadmap: 'Work/Roadmap.md' })
    desk.notes.set('/s/work', {})
    desk.followed.length = 0
    await openTodoNote('Plan')
    await openTodoNote('Roadmap')
    expect(desk.followed).toEqual([
      [{ path: 'Work/Roadmap.md', target: 'Roadmap', heading: null, block: null, page: null }, undefined, '/s/home'],
    ])
  })
})
