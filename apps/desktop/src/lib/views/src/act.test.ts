import { expect, test, vi } from 'vitest'

vi.mock('../../workspace/src/api', async () => {
  const { FileActions } = await import('../../file-undo/src/api')
  return { workspace: { undone: new FileActions() } }
})
vi.mock('../../rows/src/api', () => ({ changed: () => null }))
const { workspace } = await import('../../workspace/src/api')
const { asOneUndo } = await import('./act')

test('steps of which the last could not all be written are one undo', async () => {
  const wrote = (path: string) =>
    workspace.undone.record({ kind: 'replace', notes: [{ path, content: 'x', after: 'y', edits: [] }] })
  const steps = asOneUndo([
    async () => wrote('/s/Board.base'),
    async () => {
      wrote('/s/a.md')
      throw new Error('b could not be written.')
    },
  ])
  await expect(steps).rejects.toThrow('b could not be written.')
  expect(workspace.undone.stack).toMatchObject([{ notes: [{ path: '/s/Board.base' }, { path: '/s/a.md' }] }])
})
