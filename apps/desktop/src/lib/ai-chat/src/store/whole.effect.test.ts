import { flushSync } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Thread } from '../../../ai-providers/src/api'
import { protection } from '../../../protect/src/api'
import { prompt } from '../../../ui-kit/src/api'

const WORK = '/spaces/.orden/.work'
const rootOf = (name: string) => `/spaces/.orden/${name}/${name}`
const [Work, Team, Diary, Lost] = ['Work', 'Team', 'Diary', 'Lost'].map(rootOf) as [string, string, string, string]
const theirs = new SvelteSet<string>()
vi.mock('../../../workspace/src/api', () => ({
  workspace: { spaces: ['Work', 'Team', 'Diary'].map((name) => ({ id: name, name, root: rootOf(name) })) },
}))
vi.mock('../../../sharing/src/api', () => ({ reachedByOthersIn: (root: string) => theirs.has(root) }))
vi.mock('../../../web-backend/src/api', () => ({
  workFolders: (root: string) => {
    if (root === Lost) return Promise.reject(new Error('no identity'))
    const name = root.split('/').at(-1) ?? ''
    return Promise.resolve([`${WORK}/${name}-1`, `${WORK}/${name}`])
  },
}))
vi.mock('../../../platform/src/api', () => ({ invoke: () => Promise.resolve(false) }))
const { onWhole, setupStanding, trusts, wholeOf } = await import('./whole.svelte')
const whole = (space: string, more: Partial<Thread> = {}) => wholeOf({ space, ...more } as Thread)
beforeEach(() => {
  theirs.clear()
  for (const root of protection.protectedRoots)
    for (const path of protection.protectedIn(root)) protection.set(root, path, null)
})
test('a chat with its own setup works in the working folder of its space, and every folder of a space with something protected is shut (lxorb/orden-issues#3366)', async () => {
  protection.set(Diary, `${Diary}/Dear.md`, 'password')
  const mine = {
    root: Work,
    folder: `${WORK}/Work-1`,
    named: false,
    shared: false,
    open: [`${WORK}/Work-1`, `${WORK}/Team-1`],
    kept: [`${WORK}/Diary-1`, `${WORK}/Diary`],
  }
  expect(await whole('Work')).toEqual(mine)
  theirs.add(Work)
  expect(await whole('Work')).toEqual({ ...mine, shared: true })
  expect(await setupStanding('Work')).toMatch(/^Yours only/)
  expect(await whole('Diary')).toBeNull()
  expect(await setupStanding('Diary')).toMatch(/^Off/)
  expect(await whole('Work', { without: ['edit_note'] })).toBeNull()
  expect(await whole('Work', { only: ['read_note'] })).toBeNull()
  protection.set(Work, Work, 'password')
  expect(await whole('Work')).toBeNull()
  protection.set(Work, Work, null)
  protection.set(Lost, `${Lost}/Dear.md`, 'password')
  expect(await whole('Work')).toBeNull()
})
test('an engine hears at once that others can write in a space, or that something in one is protected', async () => {
  const told = vi.fn()
  onWhole(told)
  await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1))
  theirs.add(Team)
  flushSync()
  expect(told).toHaveBeenCalledTimes(2)
  protection.set(Diary, `${Diary}/Dear.md`, 'password')
  flushSync()
  expect(told).toHaveBeenCalledTimes(3)
})
test('a folder is asked about by the name of its space, and once', async () => {
  const work = { root: Work, folder: `${WORK}/Work-1`, named: true, shared: false, open: [], kept: [] }
  const asked = trusts(work)
  expect([prompt.title, prompt.tip]).toEqual(['Trust “Work”?', `${WORK}/Work-1`])
  prompt.dismiss()
  expect(await asked).toBe(false)
  expect(await trusts(work)).toBe(false)
  expect(prompt.open).toBe(false)
})
