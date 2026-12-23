import { beforeEach, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk }))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => held.disk.invoke(command, args),
}))
const { Disk, memoryStorage } = await import('./disk')
const { files } = (held.disk = new Disk(true))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../src/lib/workspace/src/api')
const { answeredCase } = await import('../src/lib/platform/src/space-paths')
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const [PLAN, plan] = ['/space/Plan.md', '/space/plan.md']
async function space(folds: boolean) {
  held.disk.reset()
  held.disk.folds = folds
  files.set(PLAN, '# Plan\n')
  answeredCase('/space', folds)
  holdSpaces({ id: 's', name: 'Notes', root: '/space' })
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.panel = 'tree'
  await workspace.loadTree()
}
const paths = () =>
  [workspace.documents, workspace.tabs, workspace.tree!.children].map((all) => all.map((one) => one.path))
beforeEach(() => space(true))
test('where the disk sets case aside, one note under two spellings is one document, one tab and one row', async () => {
  await workspace.open(PLAN)
  await workspace.open(plan)
  workspace.touched(plan)
  expect(paths()).toEqual([[PLAN], [PLAN], [PLAN]])
  workspace.tabs = []
  await Promise.all([workspace.open(plan), workspace.open('/space/PLAN.md')])
  expect(paths()).toEqual([[PLAN], [PLAN], [PLAN]])
  expect(workspace.documentAt('/space/pLaN.md')?.path).toBe(PLAN)
})
test('and no new note takes its name, while a change of case alone is still a rename', async () => {
  expect(workspace.freeName('/space', 'plan.md')).toBe('plan 2.md')
  await workspace.rename(PLAN, 'plan.md')
  expect([...files.keys()]).toEqual([plan])
})
test('where it tells case apart, they are two names', async () => {
  await space(false)
  await workspace.open(PLAN)
  await workspace.open(plan)
  expect([workspace.documents.map((one) => one.path), workspace.freeName('/space', 'plan.md')]).toEqual([
    [PLAN],
    'plan.md',
  ])
})
