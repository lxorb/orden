import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original, { isDesktop: false }))
const ending = vi.hoisted(() => ({ answer: true, asked: [] as string[][], left: [] as number[] }))
vi.stubGlobal('localStorage', memoryStorage())
const WORK = { id: 'work', name: 'Work', root: '/spaces/Work' }
const FOOD = { id: 'food', name: 'Food', root: '/spaces/Food' }
async function window(spaces: (typeof WORK)[], active: string | null, setsRead?: unknown) {
  await vi.dynamicImportSettled()
  vi.resetModules()
  const { workspace } = await import('./workspace.svelte')
  const { serveWorkspace } = await import('./services')
  serveWorkspace({
    mayEnd: (tabs) => {
      ending.asked.push(tabs.map((one) => one.kind))
      return Promise.resolve(ending.answer ? () => void ending.left.push(workspace.tabs.length) : null)
    },
  })
  workspace.changeSpaces(() => spaces.map((one) => ({ ...one })))
  workspace.activeSpaceId = active
  workspace.setsRead = setsRead
  return workspace
}
const fetched = async () => (await import('./sets.svelte')).sets
const names = (tabs: readonly { kind: string; path: string | null }[]) => tabs.map((one) => one.path ?? one.kind).sort()
beforeEach(() => {
  disk.reset()
  disk.folders.add(WORK.root).add(FOOD.root)
  disk.files.set(`${WORK.root}/Plan.md`, '# Plan\n')
  disk.files.set(`${FOOD.root}/Food.md`, '# Food\n')
})
afterEach(() => vi.dynamicImportSettled())
describe('the space on screen deleted', () => {
  test('closes its tabs that are no file, and the next space’s stay', async () => {
    const workspace = await window([WORK, FOOD], 'work')
    await fetched()
    await workspace.showSpace('food')
    await workspace.open(`${FOOD.root}/Food.md`)
    await workspace.showSpace('work')
    await workspace.open(`${WORK.root}/Plan.md`)
    workspace.openWebsite()
    expect(names(workspace.tabs)).toEqual([`${FOOD.root}/Food.md`, `${WORK.root}/Plan.md`, 'web'])
    await workspace.deleteSpace('work')
    expect(workspace.activeSpaceId).toBe('food')
    expect(names(workspace.tabs)).toEqual([`${FOOD.root}/Food.md`])
  })
  test('closes them too where it is the first thing to fetch the sets', async () => {
    const workspace = await window([WORK, FOOD], 'work')
    workspace.openWebsite()
    expect(names(workspace.tabs)).toEqual(['web'])
    await workspace.deleteSpace('work')
    expect(workspace.activeSpaceId).toBe('food')
    expect(names(workspace.tabs)).toEqual([])
  })
  test.each([true, false])(
    'leaves a note nobody saved yet open, its set built (%s) or not, as it is in no space',
    async (built) => {
      const first = await window([WORK, FOOD], 'work')
      await fetched()
      first.openUnsaved('note', 'words of a new note')
      await first.showSpace('food')
      const workspace = built ? first : await window([WORK, FOOD], 'food', first.setsWritten())
      await workspace.deleteSpace('work')
      expect(workspace.tabs.map((one) => one.doc)).toEqual(['words of a new note'])
      expect(workspace.panes.at(workspace.tabs[0]?.paneId ?? '')).not.toBeNull()
    },
  )
  test('leaves nothing for the next launch', async () => {
    const workspace = await window([WORK, FOOD], 'work')
    await fetched()
    workspace.openWebsite()
    await workspace.deleteSpace('work')
    expect(Object.keys((workspace.setsWritten() as { aside: object }).aside)).toEqual([])
  })
})
describe('a space missing from the listing, which may be a drive not mounted', () => {
  test('keeps what was on screen at the switch away from it', async () => {
    const workspace = await window([WORK, FOOD], 'work')
    await fetched()
    workspace.openWebsite()
    workspace.changeSpaces(() => workspace.spaces.filter((one) => one.id !== 'work'))
    await workspace.showSpace('food')
    expect(names(workspace.tabs)).toEqual(['web'])
    expect(Object.keys((workspace.setsWritten() as { aside: object }).aside)).toEqual(['work'])
  })
  test('keeps its set through a launch, words and running shells with it', async () => {
    const before = await window([WORK, FOOD], 'work')
    await fetched()
    before.openWebsite()
    await before.showSpace('food')
    const written: unknown = JSON.parse(JSON.stringify(before.setsWritten()))
    const after = await window([FOOD], 'food', written)
    await (await fetched()).wake()
    expect(names(after.tabs)).toEqual(['web'])
    expect(Object.keys((after.setsWritten() as { aside: object }).aside)).toEqual(['work'])
  })
})
test('a space out of sight deleted closes its set, built or not', async () => {
  const before = await window([WORK, FOOD], 'work')
  await fetched()
  before.openWebsite()
  await before.showSpace('food')
  const written: unknown = JSON.parse(JSON.stringify(before.setsWritten()))
  await before.deleteSpace('work')
  expect(before.tabs).toEqual([])
  const after = await window([WORK, FOOD], 'food', written)
  await after.deleteSpace('work')
  await (await fetched()).wake()
  expect(after.tabs).toEqual([])
  expect(Object.keys((after.setsWritten() as { aside: object } | undefined)?.aside ?? {})).toEqual([])
})
test('the last space deleted leaves its tabs the window’s, for the next space made', async () => {
  const workspace = await window([WORK], 'work')
  await fetched()
  workspace.openWebsite()
  await workspace.deleteSpace('work')
  expect(workspace.activeSpaceId).toBeNull()
  expect(workspace.tabs.every((tab) => workspace.panes.at(tab.paneId))).toBe(true)
  expect(names(workspace.tabs)).toEqual(['web'])
  disk.folders.add(FOOD.root)
  workspace.changeSpaces(() => [{ ...FOOD }])
  await workspace.showSpace('food')
  expect(workspace.tabs.every((tab) => workspace.panes.at(tab.paneId))).toBe(true)
  expect(names(workspace.tabs)).toEqual(['web'])
})
test('the shared set of older builds is not given to the space being deleted', async () => {
  const before = await window([WORK], 'work')
  const sets = await fetched()
  before.openWebsite()
  await sets.toSpace('food')
  const { aside } = JSON.parse(JSON.stringify(before.setsWritten())) as {
    aside: Record<string, unknown>
  }
  const after = await window([WORK, FOOD], 'food', { on: 'food', aside: { global: aside.work } })
  await after.deleteSpace('work')
  await (await fetched()).wake()
  expect(names(after.tabs)).toEqual(['web'])
  expect(after.tabs.every((tab) => after.panes.at(tab.paneId))).toBe(true)
})
describe('a running shell in the space being deleted, which the sheet says nothing about', () => {
  async function asked(answer: boolean, refused = false) {
    const workspace = await window([WORK, FOOD], 'work')
    await fetched()
    workspace.openWebsite()
    const tab = workspace.tabs[0]
    if (tab) Object.defineProperty(tab, 'kind', { value: 'terminal' })
    ending.answer = answer
    ending.asked = []
    ending.left = []
    const { prompt } = await import('../../ui-kit/src/prompt.svelte')
    vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    const { deleteSpace } = await import('../../spaces/src/api')
    const refusing = refused && vi.spyOn(disk, 'invoke').mockRejectedValue(new Error('in use'))
    await deleteSpace(workspace.spaces[0] ?? WORK)
    if (refusing) refusing.mockRestore()
    return workspace
  }
  test('asks as closing its tab does, and no leaves the space and the shell', async () => {
    const workspace = await asked(false)
    expect(ending.asked).toEqual([['terminal']])
    expect(workspace.spaces.map((one) => one.id)).toEqual(['work', 'food'])
    expect(names(workspace.tabs)).toEqual(['terminal'])
  })
  test('and yes goes on with the delete, and ends the shell only once its tab is gone', async () => {
    const kept = await asked(true, true)
    expect(names(kept.tabs)).toEqual(['terminal'])
    expect(ending.left).toEqual([])
    const workspace = await asked(true)
    expect(ending.asked).toEqual([['terminal']])
    expect(ending.left).toEqual([0])
    expect(workspace.spaces.map((one) => one.id)).toEqual(['food'])
    expect(workspace.tabs).toEqual([])
  })
})
test('a space the disk would not delete is not ended on the account (lxorb/orden-issues#2528)', async () => {
  const workspace = await window([WORK, FOOD], 'work')
  const { prompt } = await import('../../ui-kit/src/prompt.svelte')
  vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
  const { sync } = await import('../../sync-store/src/api')
  const told = vi.fn(() => Promise.resolve())
  const ending = vi.spyOn(sync, 'ending').mockResolvedValue({ owe: () => undefined, tell: told })
  const { deleteSpace } = await import('../../spaces/src/api')
  const refusing = vi.spyOn(disk, 'invoke').mockRejectedValue(new Error('in use'))
  await deleteSpace(WORK)
  refusing.mockRestore()
  expect(told).not.toHaveBeenCalled()
  await deleteSpace(WORK)
  expect(told).toHaveBeenCalledOnce()
  expect(ending.mock.lastCall?.[0]).toBe(WORK.root)
  expect(workspace.spaces.map((one) => one.id)).toEqual(['food'])
})
test('a running shell tucked behind a tab of the space being deleted is asked about, and no keeps both', async () => {
  const workspace = await window([WORK, FOOD], 'work')
  await fetched()
  const page = workspace.openUnsaved('explorer', '{}', 'Files')
  const shell = workspace.turn(page.id, { words: '', title: 'Shell' })
  if (!shell) throw new Error('no twin')
  workspace.turn(shell.id)
  ending.answer = false
  ending.asked = []
  const { prompt } = await import('../../ui-kit/src/prompt.svelte')
  vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
  const { deleteSpace } = await import('../../spaces/src/api')
  await deleteSpace(workspace.spaces[0] ?? WORK)
  expect(ending.asked).toEqual([['explorer', 'terminal']])
  expect(workspace.spaces.map((one) => one.id)).toEqual(['work', 'food'])
  expect(workspace.tucked).toContain(shell)
})
test('a space that is still there keeps its set through a launch', async () => {
  const before = await window([WORK, FOOD], 'work')
  await fetched()
  before.openWebsite()
  await before.showSpace('food')
  const written: unknown = JSON.parse(JSON.stringify(before.setsWritten()))
  const after = await window([WORK, FOOD], 'food', written)
  await (await fetched()).wake()
  expect(names(after.tabs)).toEqual(['web'])
})
describe('the set older builds shared, in a window with no space to give it to', () => {
  async function sharedSet(on: string) {
    const before = await window([WORK], 'work')
    const sets = await fetched()
    before.openWebsite()
    await sets.toSpace('food')
    const { aside } = JSON.parse(JSON.stringify(before.setsWritten())) as {
      aside: Record<string, unknown>
    }
    return { on, aside: { global: aside.work } }
  }
  test('comes on screen at that launch, none of it lost', async () => {
    const written = await sharedSet('work')
    const after = await window([], null, written)
    await (await fetched()).wake()
    expect(names(after.tabs)).toEqual(['web'])
    expect(after.tabs.every((tab) => after.panes.at(tab.paneId))).toBe(true)
  })
  test('kept for the next launch, where the window itself shows the shared set', async () => {
    const written = await sharedSet('global')
    const after = await window([], null, written)
    await (await fetched()).wake()
    expect(Object.keys((after.setsWritten() as { aside: object }).aside)).toEqual(['global'])
  })
})
