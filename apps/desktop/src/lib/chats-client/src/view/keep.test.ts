import { SpaceRoles } from '../../../../../test/roles'
import { memoryStorage } from '../../../../../test/disk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import './host-here'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const wrote = vi.hoisted(() => [] as string[])
const checked = vi.hoisted(() => [] as string[])
const blob = vi.hoisted(() => vi.fn<() => Promise<Blob | null>>(() => Promise.resolve(new Blob(['picture']))))
vi.mock('../../../file-writes/src/api', async (original) => ({
  ...(await original<typeof import('../../../file-writes/src/api')>()),
  writeNewNote: (path: string) => {
    wrote.push(path)
    return Promise.resolve(path)
  },
}))
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    freeName: (_folder: string, wanted: string) => wanted,
    freeNameOnDisk: (_folder: string, wanted: string) => Promise.resolve(wanted),
    fileCame: () => Promise.resolve(),
    open: () => Promise.resolve(),
    takesWritesAt: async (...paths: string[]) => {
      checked.push(...paths)
      return paths.every((await import('../../../sharing/src/api')).canWriteAt)
    },
  },
  storeBeside: (_bytes: ArrayBuffer, beside: string, name: string) => {
    wrote.push(`${beside} + ${name}`)
    return Promise.resolve(name)
  },
}))
vi.mock('./source.svelte', () => ({
  store: () => ({
    history: () => Promise.resolve([]),
    files: { blob },
  }),
}))
const { busy } = await import('../../../ui-kit/src/api')
const { saveAsNote } = await import('./keep')
const { messageMenu } = await import('./message-menu')
const page = {
  id: 'c1',
  me: 'me',
  members: [],
  entry: { path: '/theirs/Team.chat', name: 'Team' },
  view: { meta: { posting: 'everyone' } },
  isSaved: () => false,
}
const message = {
  id: 'm1',
  author: 'someone',
  at: 0,
  body: 'hello',
  files: [{ name: 'photo.png', hash: 'h1' }],
  replies: 0,
  mentions: [],
  deleted: false,
}
const gestures = { reply: () => undefined, quote: () => undefined, edit: () => undefined, forward: () => undefined }
const labels = () =>
  messageMenu(page as never, message as never, 'write', gestures).flatMap((row) =>
    row && 'label' in row ? [row.label] : [],
  )
beforeEach(() => {
  wrote.length = 0
  readOnly.clear()
  checked.length = 0
})
describe('save as note', () => {
  test('writes the note and its files beside a chat in a space that may be written in', async () => {
    await saveAsNote(page as never, message as never, null)
    expect(wrote).toEqual(['/theirs/hello.md + photo.png', '/theirs/hello.md'])
    expect(labels()).toContain('Save as note')
  })
  test('makes no note without its attachments, and says so (lxorb/orden-issues#2606)', async () => {
    const failed = vi.spyOn(busy, 'failed')
    blob.mockResolvedValueOnce(new Blob(['picture'])).mockResolvedValueOnce(null)
    await saveAsNote(page as never, { ...message, files: [...message.files, { name: 'plan.pdf' }] } as never, null)
    expect(wrote).toEqual([])
    expect(failed).toHaveBeenCalledWith('hello could not be written.')
  })
  test('writes nothing in a space shared to be read, asks the workspace that tells so, and is not offered there', async () => {
    readOnly.add('/theirs')
    await saveAsNote(page as never, message as never, null)
    expect(checked).toEqual(['/theirs/Team.chat'])
    expect(wrote).toEqual([])
    expect(labels()).not.toContain('Save as note')
    expect(labels()).toContain('Add as task')
  })
})
