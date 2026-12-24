import { expect, test, vi } from 'vitest'

const WORK = { id: 'work', name: 'Work', root: '/notes/Work' }
const DIARY = '/notes/Work/Private/Diary.md'
vi.mock('../../../protect/src/api', () => ({
  protection: {
    agentsMay: (path: string) => !path.startsWith('/notes/Work/Private'),
  },
}))
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [WORK],
    activeSpace: WORK,
    activeSpaceId: WORK.id,
  },
}))
const { draftOf } = await import('./gather')
test('a selection in a note shut to agents is not sent while the chat beside it has focus', async () => {
  const draft = await draftOf(
    'what is this',
    [{ kind: 'selection', id: 'selection', label: 'Selection' }],
    'auto',
    null,
    'secret words',
    WORK,
    { path: DIARY, shared: null },
  )
  expect(draft.attachments).toEqual([])
})
