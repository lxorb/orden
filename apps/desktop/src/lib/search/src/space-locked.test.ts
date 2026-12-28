import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Hit } from '@orden/scan/search/match'
import type { Ended, Query } from '@orden/scan/search/query'
import type { Found } from '@orden/scan/search/walk'

const asked = vi.hoisted(() => ({ excluded: null as readonly string[] | null, goesOn: [] as (() => boolean)[] }))
vi.mock('../../platform/src/api', () => ({ isNative: true, invoke: () => Promise.resolve(null) }))
vi.mock('../../web-backend/src/api', () => ({
  searchHere: (
    root: string,
    _query: Query,
    _terms: readonly string[],
    _limit: number,
    onFound: (found: Found) => void,
    excluded: readonly string[],
    goesOn: () => boolean,
  ): Promise<Ended> => {
    asked.excluded = excluded
    asked.goesOn.push(goesOn)
    onFound({ hits: [hit(`${root}/Diary/a.md`), hit(`${root}/Plans.md`)], loose: [] })
    return Promise.resolve('whole')
  },
}))
const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/api')
const { searchSpace } = await import('./space')
const ROOT = '/space'
const hit = (path: string): Hit => ({ path, name: path, line: 1, text: 'tulip', ranges: [] })
async function found(endsEarlier = false): Promise<string[]> {
  const out: string[] = []
  const query = { kind: 'text', text: 'tulip', fold: true } as const
  const all = { root: ROOT, query, terms: [], limit: 50, excluded: [], endsEarlier }
  await searchSpace(all, (batch) => out.push(...batch.hits.map((one) => one.path)))
  return out
}
beforeEach(() => {
  asked.excluded = null
  asked.goesOn = []
  workspace.protection.set(ROOT, `${ROOT}/Diary`, null)
  workspace.protection.set(ROOT, ROOT, null)
  unlocks.lockAll()
})
describe('a search', () => {
  test('neither reads nor shows what is protected and shut', async () => {
    workspace.protection.set(ROOT, `${ROOT}/Diary`, 'password')
    expect(await found()).toEqual([`${ROOT}/Plans.md`])
    expect(asked.excluded).toContain('Diary')
  })
  test('finds it again once it is open', async () => {
    workspace.protection.set(ROOT, `${ROOT}/Diary`, 'password')
    unlocks.unlock(workspace.protection.covering(`${ROOT}/Diary/a.md`))
    expect(await found()).toEqual([`${ROOT}/Diary/a.md`, `${ROOT}/Plans.md`])
  })
  test('of a space that is protected and shut answers nothing', async () => {
    workspace.protection.set(ROOT, ROOT, 'password')
    expect(await found()).toEqual([])
    expect(asked.excluded).toBeNull()
  })
  test('of the panel ends the one it asked before, and no other', async () => {
    for (const panel of [true, false, true]) await found(panel)
    expect(asked.goesOn.map((goes) => goes())).toEqual([false, true, true])
  })
})
