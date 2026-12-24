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
  const both = asOneUndo([
    async () => wrote('/s/Board.base'),
    async () => {
      wrote('/s/a.md')
      throw new Error('b could not be written.')
    },
  ])
  await expect(both).rejects.toThrow('b could not be written.')
  const steps = [{ notes: [{ path: '/s/Board.base' }] }, { notes: [{ path: '/s/a.md' }] }]
  expect(workspace.undone.stack).toMatchObject([{ kind: 'many', steps }])
})
