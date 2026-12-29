import { beforeEach, expect, test, vi } from 'vitest'
import { SpaceRoles } from '../../../../../test/roles'
import type { Thread } from '../../../ai-providers/src/api'

const WORK = '/spaces/.orden/.work'
const rootOf = (name: string) => `/spaces/.orden/${name}/${name}`
const shut = new Set<string>()
vi.mock('../../../workspace/src/api', () => ({
  workspace: { spaces: ['Work', 'Team', 'Diary'].map((name) => ({ id: name, name, root: rootOf(name) })) },
}))
vi.mock('../../../protect/src/api', () => ({
  protection: {
    protectedIn: (root: string) => (shut.has(root) ? [`${root}/Dear.md`] : []),
    get protectedRoots() {
      return [...shut]
    },
  },
}))
vi.mock('../../../web-backend/src/api', () => ({
  workFolders: (root: string) => {
    const name = root.split('/').at(-1) ?? ''
    if (name === 'Lost') return Promise.reject(new Error('no identity'))
    return Promise.resolve([`${WORK}/${name}-1`, `${WORK}/${name}`])
  },
}))
vi.mock('../../../platform/src/api', () => ({ invoke: () => Promise.resolve(false) }))
const roles = new SpaceRoles()
const { wholeOf } = await import('./whole.svelte')
const wholeIn = (space: string) => wholeOf({ space } as Thread)
beforeEach(() => {
  shut.clear()
  roles.clear()
})
test('a chat with its own setup works in the working folder of its space, and every folder of a space with something protected is shut (lxorb/orden-issues#3366)', async () => {
  shut.add(rootOf('Diary'))
  expect(await wholeIn('Work')).toEqual({
    root: rootOf('Work'),
    folder: `${WORK}/Work-1`,
    named: false,
    shared: false,
    open: [`${WORK}/Work-1`, `${WORK}/Team-1`],
    kept: [`${WORK}/Diary-1`, `${WORK}/Diary`],
  })
  expect(await wholeIn('Diary')).toBeNull()
  shut.add(rootOf('Lost'))
  expect(await wholeIn('Work')).toBeNull()
})
