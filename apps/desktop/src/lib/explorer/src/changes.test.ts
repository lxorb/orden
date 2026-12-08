import { beforeEach, describe, expect, test, vi } from 'vitest'

const crate = {
  trashPaths: vi.fn((paths: string[]) => Promise.resolve(paths.map((path) => ({ path, back: path, at: 1 })))),
  renameTo: vi.fn((path: string, name: string) => Promise.resolve(`${path.slice(0, path.lastIndexOf('/'))}/${name}`)),
  makeIn: vi.fn((folder: string, name: string) => Promise.resolve(`${folder}/${name}`)),
  clashesIn: vi.fn((): Promise<string[]> => Promise.resolve([])),
  transfer: vi.fn(
    (_job: string, sources: string[], folder: string, _how?: string, _clash?: string, staying: string[] = []) =>
      Promise.resolve({
        done: sources.map((from) => ({
          from,
          to: `${folder}/${from.slice(from.lastIndexOf('/') + 1)}`,
          ...(staying.includes(from) ? { stayed: true } : {}),
        })),
        replaced: [],
        skipped: [],
        failed: [],
        cancelled: false,
      }),
  ),
  deleteForGood: vi.fn(() => Promise.resolve()),
  listFolder: vi.fn(() => Promise.reject(new Error('not a folder'))),
}
vi.mock('./commands', () => crate)
const recorded: unknown[] = []
const workspace = {
  spaces: [{ root: '/home/me/Orden/Work' }],
  undone: {
    record: (action: unknown) => recorded.push(action),
    batch: async (work: () => Promise<unknown>) => work(),
  },
  removeMany: vi.fn(() => Promise.resolve()),
  rename: vi.fn(() => Promise.resolve()),
  moveMany: vi.fn(() => Promise.resolve(true)),
  copyMany: vi.fn(() => Promise.resolve()),
  bringIn: vi.fn(() => Promise.resolve()),
  loadTree: vi.fn(() => Promise.resolve()),
}
const fileClipboard = { paths: [] as string[], cut: false, hold: vi.fn() }
const many: string[] = []
let sure = true
const fileAsking = () =>
  Promise.resolve({
    rowOf: (path: string, folder: boolean) => ({ name: path, folder, files: 1 }),
    mayChange: (verb: string, rows: unknown[], places: { from?: string | null; to?: string }) => {
      if (rows.length < 2) return Promise.resolve(true)
      many.push(`${verb} ${rows.length} ${places.from ?? ''} ${places.to ?? ''}`.trim())
      return Promise.resolve(sure)
    },
  })
vi.mock('../../workspace/src/api', () => ({ workspace, fileClipboard, fileAsking }))
const asked: string[] = []
let answer: string | null = 'keep'
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    choose: (question: { title: string }) => {
      asked.push(question.title)
      return Promise.resolve(answer)
    },
    confirm: () => Promise.resolve(true),
  },
}))
const { carry, duplicate, freeName, paste, renameMany, renamePath, removeForGood, takenNames, trash } =
  await import('./changes')
function view(path = '/home/me/Downloads') {
  return {
    listing: { path, own: false, spaces: false, entries: [], parent: null, cut: false },
    names: [] as string[],
    renaming: null as string | null,
    reload: vi.fn(() => Promise.resolve()),
    pick: vi.fn(),
    tell: vi.fn(),
  }
}
beforeEach(() => {
  recorded.length = 0
  asked.length = 0
  answer = 'keep'
  many.length = 0
  sure = true
  vi.resetAllMocks()
})
describe("a file explorer's changes", () => {
  test('name a new thing after the first free number', () => {
    expect(freeName(takenNames(['a', 'New folder']), 'New folder')).toBe('New folder 2')
    expect(freeName(takenNames(['new folder', 'New folder 2']), 'New folder')).toBe('New folder 3')
    expect(freeName(takenNames([]), 'New folder')).toBe('New folder')
  })
  test('number a name taken before its extension, so the file still opens as what it is', () => {
    expect(freeName(takenNames(['photo.jpg']), 'photo.jpg')).toBe('photo 2.jpg')
    expect(freeName(takenNames(['Photo.JPG', 'photo 2.jpg']), 'photo.JPG')).toBe('photo 3.JPG')
    expect(freeName(takenNames(['.env']), '.env')).toBe('.env 2')
  })
  test('put what is outside the spaces in the system trash, one undo for it', async () => {
    await trash(view() as never, ['/home/me/Downloads/a.zip', '/home/me/Downloads/b.zip'])
    expect(crate.trashPaths).toHaveBeenCalledWith(['/home/me/Downloads/a.zip', '/home/me/Downloads/b.zip'])
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'trashed',
            tickets: [
              { path: '/home/me/Downloads/a.zip', back: '/home/me/Downloads/a.zip', at: 1 },
              { path: '/home/me/Downloads/b.zip', back: '/home/me/Downloads/b.zip', at: 1 },
            ],
          },
        ],
      },
    ])
  })
  test('trash every picked file past ones that will not go, one undo for those that went, naming each that stayed', async () => {
    crate.trashPaths.mockRejectedValueOnce({
      went: [{ path: '/home/me/Downloads/b.zip', back: '/home/me/Downloads/b.zip', at: 1 }],
      failed: [
        { path: '/home/me/Downloads/a.zip', why: '/home/me/Downloads/a.zip: in use' },
        { path: '/home/me/Downloads/c.zip', why: '/home/me/Downloads/c.zip: denied' },
      ],
    })
    const here = view()
    await trash(here as never, ['/home/me/Downloads/a.zip', '/home/me/Downloads/b.zip', '/home/me/Downloads/c.zip'])
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'trashed',
            tickets: [{ path: '/home/me/Downloads/b.zip', back: '/home/me/Downloads/b.zip', at: 1 }],
          },
        ],
      },
    ])
    expect(here.tell).toHaveBeenCalledWith('/home/me/Downloads/a.zip: in use; /home/me/Downloads/c.zip: denied')
  })
  test('delete for good every picked file past ones that will not go, naming each that stayed', async () => {
    crate.deleteForGood.mockRejectedValueOnce([
      { path: '/home/me/Downloads/a.zip', why: '/home/me/Downloads/a.zip: in use' },
      { path: '/home/me/Downloads/c.zip', why: '/home/me/Downloads/c.zip: denied' },
    ])
    const here = view()
    await removeForGood(here as never, [
      '/home/me/Downloads/a.zip',
      '/home/me/Downloads/b.zip',
      '/home/me/Downloads/c.zip',
    ])
    expect(crate.deleteForGood).toHaveBeenCalledWith([
      '/home/me/Downloads/a.zip',
      '/home/me/Downloads/b.zip',
      '/home/me/Downloads/c.zip',
    ])
    expect(here.tell).toHaveBeenCalledWith('/home/me/Downloads/a.zip: in use; /home/me/Downloads/c.zip: denied')
    expect(here.reload).toHaveBeenCalled()
  })
  test("hand what is in a space to the file list's own delete", async () => {
    const inside = view('/home/me/Orden/Work')
    inside.listing.spaces = true
    await trash(inside as never, ['/home/me/Orden/Work/plan.md'])
    expect(workspace.removeMany).toHaveBeenCalledWith(['/home/me/Orden/Work/plan.md'], false)
    expect(crate.trashPaths).not.toHaveBeenCalled()
  })
  test('change nothing in a folder of Orden’s own', async () => {
    const own = view('/home/me/.config/orden')
    own.listing.own = true
    await trash(own as never, ['/home/me/.config/orden/agents.json'])
    await removeForGood(own as never, ['/home/me/.config/orden/agents.json'])
    expect(crate.trashPaths).not.toHaveBeenCalled()
    expect(crate.deleteForGood).not.toHaveBeenCalled()
  })
  test('record a rename as where it went', async () => {
    await renamePath(view() as never, '/home/me/Downloads/a.txt', 'b.txt')
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'moved',
            pairs: [{ from: '/home/me/Downloads/a.txt', to: '/home/me/Downloads/b.txt' }],
          },
        ],
      },
    ])
  })
  test('a cut pasted into a folder below lands there and is not held to paste again', async () => {
    fileClipboard.paths = ['/home/me/Music/a.txt']
    fileClipboard.cut = true
    await paste(view() as never, '/home/me/Downloads/Old')
    fileClipboard.paths = []
    fileClipboard.cut = false
    expect(fileClipboard.hold).toHaveBeenCalledWith([], false)
    expect(crate.transfer.mock.calls[0]?.slice(1, 4)).toEqual([
      ['/home/me/Music/a.txt'],
      '/home/me/Downloads/Old',
      'move',
    ])
  })
  test('ask once about names already there, and do nothing when not answered', async () => {
    crate.clashesIn.mockResolvedValueOnce(['a.txt', 'b.txt'])
    answer = null
    await carry(view() as never, ['/home/me/Music/a.txt', '/home/me/Music/b.txt'], '/home/me/Downloads', 'copy')
    expect(asked).toEqual(['2 names are already here'])
    expect(many).toEqual([])
    expect(crate.transfer).not.toHaveBeenCalled()
  })
  test('copy out of a space, and move out of one as that copy and the file list’s delete', async () => {
    await carry(view() as never, ['/home/me/Orden/Work/plan.md'], '/home/me/Downloads', 'move')
    expect(crate.transfer).toHaveBeenCalledWith(
      expect.any(String),
      ['/home/me/Orden/Work/plan.md'],
      '/home/me/Downloads',
      'move',
      'keep',
      ['/home/me/Orden/Work/plan.md'],
      false,
    )
    expect(workspace.removeMany).toHaveBeenCalledWith(['/home/me/Orden/Work/plan.md'], true)
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'copied',
            pairs: [{ from: '/home/me/Orden/Work/plan.md', to: '/home/me/Downloads/plan.md' }],
          },
        ],
      },
    ])
  })
  test('carry what is in a space and what is not in one go, so neither replaces the other', async () => {
    answer = 'replace'
    crate.clashesIn.mockResolvedValueOnce(['plan.md'])
    await carry(
      view() as never,
      ['/home/me/Orden/Work/plan.md', '/home/me/Music/plan.md'],
      '/home/me/Downloads',
      'move',
    )
    expect(crate.transfer).toHaveBeenCalledTimes(1)
    expect(crate.transfer).toHaveBeenCalledWith(
      expect.any(String),
      ['/home/me/Music/plan.md', '/home/me/Orden/Work/plan.md'],
      '/home/me/Downloads',
      'move',
      'replace',
      ['/home/me/Orden/Work/plan.md'],
      false,
    )
    expect(workspace.removeMany).toHaveBeenCalledWith(['/home/me/Orden/Work/plan.md'], true)
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'moved',
            pairs: [{ from: '/home/me/Music/plan.md', to: '/home/me/Downloads/plan.md' }],
          },
          {
            op: 'copied',
            pairs: [{ from: '/home/me/Orden/Work/plan.md', to: '/home/me/Downloads/plan.md' }],
          },
        ],
      },
    ])
  })
  test('bring a file from outside into a space as an import, and a move trashes the original', async () => {
    await carry(null, ['/home/me/Downloads/a.txt'], '/home/me/Orden/Work', 'move')
    expect(workspace.bringIn).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'a.txt' })],
      '/home/me/Orden/Work',
      true,
      true,
    )
    expect(crate.trashPaths).toHaveBeenCalledWith(['/home/me/Downloads/a.txt'])
    expect(crate.transfer).not.toHaveBeenCalled()
  })
  test('rename names that swap places through names of their own first, as one undo', async () => {
    await renameMany(view() as never, [
      { from: '/home/me/Downloads/a.txt', name: 'b.txt' },
      { from: '/home/me/Downloads/b.txt', name: 'a.txt' },
    ])
    expect(crate.renameTo.mock.calls.map(([path, name]) => `${path} ${name}`)).toEqual([
      '/home/me/Downloads/a.txt .orden-renaming-0',
      '/home/me/Downloads/b.txt .orden-renaming-1',
      '/home/me/Downloads/.orden-renaming-0 b.txt',
      '/home/me/Downloads/.orden-renaming-1 a.txt',
    ])
    expect(recorded).toEqual([
      {
        kind: 'outside',
        steps: [
          {
            op: 'moved',
            pairs: [
              { from: '/home/me/Downloads/a.txt', to: '/home/me/Downloads/b.txt' },
              { from: '/home/me/Downloads/b.txt', to: '/home/me/Downloads/a.txt' },
            ],
          },
        ],
      },
    ])
  })
  test('a swap of names that fails half way puts every name back as it was', async () => {
    const view_ = view()
    crate.renameTo.mockImplementation((path: string, name: string) =>
      name === 'a.txt'
        ? Promise.reject(new Error('a.txt is there already'))
        : Promise.resolve(`${path.slice(0, path.lastIndexOf('/'))}/${name}`),
    )
    await renameMany(view_ as never, [
      { from: '/home/me/Downloads/a.txt', name: 'b.txt' },
      { from: '/home/me/Downloads/b.txt', name: 'a.txt' },
    ])
    expect(crate.renameTo.mock.calls.slice(4).map(([path, name]) => `${path} ${name}`)).toEqual([
      '/home/me/Downloads/b.txt .orden-renaming-0',
      '/home/me/Downloads/.orden-renaming-0 a.txt',
      '/home/me/Downloads/.orden-renaming-1 b.txt',
    ])
    expect(view_.tell).toHaveBeenCalledWith('a.txt is there already')
    expect(recorded).toEqual([])
  })
  test('a rename of many in a space that fails says why rather than throwing', async () => {
    const view_ = view('/home/me/Orden/Work')
    workspace.rename.mockImplementationOnce(() => Promise.reject(new Error('b.md is already there')))
    await renameMany(view_ as never, [{ from: '/home/me/Orden/Work/a.md', name: 'b.md' }])
    expect(view_.tell).toHaveBeenCalledWith('b.md is already there')
    expect(view_.reload).toHaveBeenCalled()
  })
  test('a rename of many in a space renames every other one past one that fails', async () => {
    const view_ = view('/home/me/Orden/Work')
    workspace.rename.mockImplementationOnce(() => Promise.reject(new Error('locked')))
    await renameMany(view_ as never, [
      { from: '/home/me/Orden/Work/a.md', name: 'x.md' },
      { from: '/home/me/Orden/Work/b.md', name: 'y.md' },
      { from: '/home/me/Orden/Work/c.md', name: 'z.md' },
    ])
    expect(workspace.rename).toHaveBeenCalledTimes(3)
    expect(workspace.rename).toHaveBeenLastCalledWith('/home/me/Orden/Work/c.md', 'z.md')
    expect(view_.tell).toHaveBeenCalledWith('locked')
  })
  describe('asked about more than one file', () => {
    const two = ['/home/me/Downloads/a.zip', '/home/me/Downloads/b.zip']
    beforeEach(() => {
      sure = false
    })
    test('trash nothing until it is confirmed', async () => {
      await trash(view() as never, two)
      expect(many).toEqual(['Delete 2'])
      expect(crate.trashPaths).not.toHaveBeenCalled()
      sure = true
      await trash(view() as never, two)
      expect(crate.trashPaths).toHaveBeenCalledWith(two)
    })
    test('carry nothing until it is confirmed, and a paste that was not keeps what was cut', async () => {
      await carry(view() as never, two, '/home/me/Music', 'move')
      expect(many).toEqual(['Move 2 /home/me/Downloads /home/me/Music'])
      fileClipboard.paths = [...two]
      fileClipboard.cut = true
      fileClipboard.hold.mockImplementationOnce(() => {
        fileClipboard.paths = []
      })
      await paste(view() as never, '/home/me/Music')
      fileClipboard.paths = []
      fileClipboard.cut = false
      expect(fileClipboard.hold).toHaveBeenLastCalledWith(two, true)
      expect(crate.transfer).not.toHaveBeenCalled()
    })
    test('duplicate across folders with one question', async () => {
      sure = true
      await duplicate(view() as never, two)
      expect(many).toEqual(['Duplicate 2'])
      expect(crate.transfer).toHaveBeenCalledTimes(1)
    })
    test('leave a move of only what is in a space to the file list, which asks itself', async () => {
      const inside = ['/home/me/Orden/Work/a.md', '/home/me/Orden/Work/b.md']
      await carry(null, inside, '/home/me/Orden/Work/Done', 'move')
      expect(many).toEqual([])
      expect(workspace.moveMany).toHaveBeenCalledWith(inside, '/home/me/Orden/Work/Done', false, false)
    })
    test('and an agent, which has its own question, is not asked twice', async () => {
      await carry(view() as never, two, '/home/me/Music', 'copy', { fenced: true })
      await trash(view() as never, two, true)
      expect(many).toEqual([])
      expect(crate.transfer).toHaveBeenCalledTimes(1)
      expect(crate.trashPaths).toHaveBeenCalledTimes(1)
    })
  })
})
