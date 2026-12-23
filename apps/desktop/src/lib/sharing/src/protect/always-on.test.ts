import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const { workspace } = await import('../../../workspace/src/api')
const { hiddenKinds } = await import('../../../gates/src/api')
const { unlocks } = await import('../../../protect/src/unlocked.svelte')
const { protectEntries } = await import('./entries')
const { generalPane } = await import('../../../settings/src/general-pane')
const ROOT = '/space'
const DIARY = `${ROOT}/Diary.md`
const PLANS = `${ROOT}/Plans.md`
const LOCK = { root: ROOT, key: 'Diary.md', way: 'password' as const }
const ids = (path: string) => protectEntries(path).map((one) => one.id)
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: ROOT }])
  hiddenKinds.change(() => [])
})
afterEach(() => {
  unlocks.lockAll()
  workspace.protection.set(ROOT, DIARY, null)
})
describe('protection is always on (#1855)', () => {
  test('offers Protect on notes and not on the space, with nothing protected yet', () => {
    expect(ids(PLANS)).toEqual(['protect'])
    expect(ids(ROOT)).toEqual([])
  })
  test('has no switch and no relock time in Settings', () => {
    const keys = generalPane().groups.flatMap((group) => group.fields.map((one) => one.key))
    expect(keys).not.toContain('general.protection')
    expect(keys).not.toContain('general.relockAfter')
  })
  test('for someone who had turned it off, keeps what was protected locked and lets it be removed', () => {
    hiddenKinds.change(() => ['hidden-protection'])
    workspace.protection.set(ROOT, DIARY, 'password')
    expect(workspace.protection.locked(DIARY)).toBe(true)
    expect(workspace.protection.covering(DIARY)).toEqual([LOCK])
    expect(ids(DIARY)).toEqual(['unprotect'])
    expect(ids(PLANS)).toEqual(['protect'])
    unlocks.unlock([LOCK])
    expect(workspace.protection.locked(DIARY)).toBe(false)
    expect(ids(DIARY)).toEqual(['lock', 'agents', 'unprotect'])
    unlocks.lockAll()
    expect(workspace.protection.locked(DIARY)).toBe(true)
  })
  test('ignores the word an older Orden stored to show it', () => {
    hiddenKinds.change(() => ['shown-protection'])
    expect(ids(PLANS)).toEqual(['protect'])
  })
})
