import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const asked = vi.hoisted(() => ({ answer: true, titles: [] as string[] }))
vi.mock('../../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    confirm: (options: { title: string }) => {
      asked.titles.push(options.title)
      return Promise.resolve(asked.answer)
    },
  },
}))
const { workspace } = await import('../../../workspace/src/api')
const { hiddenKinds } = await import('../../../gates/src/api')
const { unlocks } = await import('../../../protect/src/unlocked.svelte')
const { protectEntries } = await import('./entries')
const { protect, unprotect } = await import('./unlocking')
const ROOT = '/space'
const DIARY = `${ROOT}/Diary`
const MONDAY = `${DIARY}/monday.md`
const ids = (path: string) => protectEntries(path).map((one) => one.id)
const keys = () => Object.keys(workspace.protection.ways(ROOT)).sort()
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: ROOT }])
  hiddenKinds.change(() => [])
  asked.answer = true
  asked.titles = []
})
afterEach(() => {
  unlocks.lockAll()
  workspace.protection.unkeyed(ROOT, keys())
})
describe('protection is for single notes (#2625)', () => {
  test('folders and the space offer nothing, notes offer Protect', () => {
    workspace.protection.set(ROOT, `${ROOT}/Other.md`, 'password')
    expect(ids(ROOT)).toEqual([])
    expect(ids(DIARY)).toEqual([])
    expect(ids(MONDAY)).toEqual(['protect'])
  })
  test('Protect on a folder or the space changes nothing', async () => {
    await protect(ROOT, DIARY)
    await protect(ROOT, ROOT)
    expect(keys()).toEqual([])
  })
  test('a note under an old protected folder shows as protected and offers Remove protection', () => {
    workspace.protection.set(ROOT, DIARY, 'password')
    expect(workspace.protection.locked(MONDAY)).toBe(true)
    expect(ids(MONDAY)).toEqual(['unprotect'])
    unlocks.unlock(workspace.protection.covering(MONDAY))
    expect(ids(MONDAY)).toEqual(['lock', 'agents', 'unprotect'])
    expect(protectEntries(MONDAY)[0]?.label).toBe('Lock with password')
  })
  test('Remove protection under an old folder asks about the whole folder first', async () => {
    workspace.protection.set(ROOT, DIARY, 'password')
    unlocks.unlock(workspace.protection.covering(MONDAY))
    asked.answer = false
    await unprotect(ROOT, MONDAY)
    expect(asked.titles).toEqual(['Remove protection from “Diary”?'])
    expect(keys()).toEqual(['Diary'])
    asked.answer = true
    await unprotect(ROOT, MONDAY)
    expect(keys()).toEqual([])
  })
  test('Remove protection on a note of its own goes without asking', async () => {
    workspace.protection.set(ROOT, MONDAY, 'password')
    unlocks.unlock(workspace.protection.covering(MONDAY))
    await unprotect(ROOT, MONDAY)
    expect(asked.titles).toEqual([])
    expect(keys()).toEqual([])
  })
  test('under an old protected space, asks about the whole space', async () => {
    workspace.protection.set(ROOT, ROOT, 'device')
    unlocks.unlock(workspace.protection.covering(MONDAY))
    await unprotect(ROOT, MONDAY)
    expect(asked.titles).toEqual(['Remove protection from the whole space?'])
    expect(keys()).toEqual([])
  })
})
