import { expect, test, vi } from 'vitest'

const WORK = { id: 'work', name: 'Work', root: '/notes/Work' }
const DIARY = '/notes/Work/Private/Diary.md'
vi.mock('../../../protect/src/api', () => ({
  protection: {
    agentsMay: (path: string) => !path.startsWith('/notes/Work/Private'),
  },
}))
vi.mock('@orden/contracts', () => ({
  webPages: () => ({
    clip: (tab: string) =>
      Promise.resolve({ url: 'https://x.example/', title: `page of ${tab}`, html: '<p>words</p>' }),
  }),
}))
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [WORK],
    activeSpace: WORK,
    activeSpaceId: WORK.id,
    active: { kind: 'note', path: DIARY, note: { shared: null } },
    tabs: [{ id: 'tab-bank', kind: 'web', path: '/notes/Work/Private/Bank.url' }],
  },
}))
const { draftOf } = await import('./gather')
test('a quote or a web tab from a note shut to agents is not sent, as the note itself is not', async () => {
  const draft = await draftOf(
    'what is this',
    [
      { kind: 'note', id: DIARY, label: 'Diary' },
      { kind: 'selection', id: 'selection', label: 'Selection' },
      { kind: 'words', id: 'Diary:1', label: 'Diary:1', text: 'secret words', from: DIARY },
      { kind: 'tab', id: 'tab-bank', label: 'Bank' },
      { kind: 'tab', id: 'tab-open', label: 'Open' },
    ],
    'auto',
    { path: 'Private/Diary.md', name: 'Diary.md', text: 'secret words' },
    'secret words',
    WORK,
  )
  expect(draft.attachments.map((one) => one.label)).toEqual(['page of tab-open'])
})
