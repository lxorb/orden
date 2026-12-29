import { NEVER_OVER } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const notes: Record<string, string> = {}
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'path_exists') return Promise.resolve(path in notes)
    if (command !== 'read_note') return Promise.resolve(freshAnswer(args))
    const doc = notes[path]
    return doc === undefined ? Promise.reject(new Error(`no ${path}`)) : Promise.resolve(doc)
  }),
}))
vi.mock('./tree', () => ({
  entryIn: () => Promise.resolve({ path: '/space/Finance/Bank.url', is_dir: false }),
  moveFile: vi.fn(),
}))
const lent: unknown[] = []
const { workspace } = await import('../../workspace/src/workspace.svelte')
await import('../../workspace-ports')
const { providePort } = await import('@orden/contracts')
providePort('web.lending', {
  lend: (tab: string, as: unknown) => {
    lent.push({ tab, as })
    return Promise.resolve()
  },
  unlend: () => undefined,
  readerStore: () => Promise.resolve(null),
})
const { writeShortcut } = await import('@orden/scan/shortcut')
const { callerOf } = await import('../../automation/src/api')
const { noteBehind, protection } = await import('../../protect/src/api')
const LOCKED = '/space/Finance/Bank.url'
vi.spyOn(protection, 'agentsMay').mockImplementation((path) => !String(path).startsWith('/space/Finance'))
vi.spyOn(protection, 'locked').mockImplementation((path) => String(path).startsWith('/space/Finance'))
const { workspaceTabs } = await import('./tabs')
const { answerTheCrate } = await import('./crate')
const reader = () =>
  callerOf({
    id: 'x',
    name: 'X',
    scopes: ['workspace', 'workspace.focus', 'browser.reader'],
    spaces: ['One'],
    mode: 'unsupervised',
  })
async function splitCopy() {
  workspace.collapsePanes()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: '/space' }])
  workspace.activeSpaceId = 'one'
  lent.length = 0
  notes[LOCKED] = writeShortcut(
    'https://bank.example/account?session=s3cret',
    'Bank',
    new Date(),
    null,
    null,
    '3f9a0c17e2b4d685',
  )
  await workspaceTabs({
    verb: 'workspace_tabs',
    caller: reader(),
    args: { op: 'open', path: 'Finance/Bank.url' },
    over: NEVER_OVER,
  })
  const locked = workspace.tabs.find((one) => one.path === LOCKED)
  expect(locked).toBeDefined()
  const split = await workspaceTabs({
    verb: 'workspace_tabs',
    caller: { agent: null },
    args: { op: 'split', tab: locked?.id },
    over: NEVER_OVER,
  })
  const copy = workspace.tabs.find((one) => one.id !== locked?.id && one.kind === 'web')
  return { split, copy }
}
test('a copy of a locked web page made by a split stays behind its lock, for the reader and for agents', async () => {
  const { split, copy } = await splitCopy()
  expect(copy?.path).toBeNull()
  expect(protection.locked(noteBehind(copy ?? { kind: 'web', path: null }))).toBe(true)
  expect(JSON.stringify(split)).not.toContain('s3cret')
  expect(await answerTheCrate('agent.reader_tabs', {})).toEqual([])
  await answerTheCrate('agent.lend', { tab: copy?.id })
  expect(lent).toEqual([])
})
test('the copy is not saved by an agent, and saved by the reader it is as locked as its note', async () => {
  const { copy } = await splitCopy()
  expect(copy?.behind).toBe(LOCKED)
  await expect(
    workspaceTabs({
      verb: 'workspace_tabs',
      caller: reader(),
      args: { op: 'save', tab: copy?.id, path: 'Open/Bank copy.url' },
      over: NEVER_OVER,
    }),
  ).rejects.toMatchObject({ code: 'protected' })
  protection.set('/space', '/space/Finance', 'password')
  const saved = copy ? await workspace.save(copy, '/space/Open', 'Bank copy.url') : null
  expect(saved).toBe('/space/Open/Bank copy.url')
  expect(protection.covering('/space/Open/Bank copy.url')).toEqual([
    { root: '/space', key: 'Open/Bank copy.url', way: 'password' },
  ])
})
test('a tab that was just being saved elsewhere is not said to be saved where an agent asked (lxorb/orden-issues#2499)', async () => {
  await splitCopy()
  const tab = workspace.openUnsaved('note', 'Egrets', 'Egrets')
  const save = vi.spyOn(workspace, 'save')
  const asked = () =>
    workspaceTabs({
      verb: 'workspace_tabs',
      caller: reader(),
      args: { op: 'save', tab: tab.id, path: 'Open/Egrets.md' },
      over: NEVER_OVER,
    })
  save.mockResolvedValueOnce('/other/Egrets.md')
  await expect(asked()).rejects.toMatchObject({ code: 'exists', message: expect.stringContaining('in another folder') })
  save.mockResolvedValueOnce('/space/Open/Egrets 2.md')
  expect(JSON.stringify(await asked())).toContain('Open/Egrets 2.md')
  save.mockRestore()
})
