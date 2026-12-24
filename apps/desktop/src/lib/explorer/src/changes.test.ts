import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PickedFile } from '@orden/contracts'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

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
        failed: [] as { path: string; why: string }[],
        cancelled: false,
      }),
  ),
  put: vi.fn((_job: string, pairs: { from: string; to: string }[]) => Promise.resolve({ done: pairs, failed: [] })),
  deleteForGood: vi.fn((): Promise<{ path: string; why: string }[]> => Promise.resolve([])),
  listFolder: vi.fn((path: string): Promise<unknown> =>
    path.includes('.') ? Promise.reject(new Error('not a folder')) : Promise.resolve({ path, cut: false, entries: [] }),
  ),
}
vi.mock('./commands', async (original) => ({ ...(await original<object>()), ...crate }))
const recorded: unknown[] = []
const workspace = {
  tabs: [],
  spaces: [{ root: '/home/me/Orden/Work' }, { root: '/home/me/Orden/Shared' }],
  undone: {
    record: (...steps: unknown[]) => recorded.push(...steps),
    batch: async (work: () => Promise<unknown>) => work(),
  },
  removeMany: vi.fn((_paths: string[], _asked?: boolean) => Promise.resolve([] as string[])),
  rename: vi.fn(() => Promise.resolve()),
  moveMany: vi.fn(() => Promise.resolve(true)),
  moveLeaving: vi.fn((_paths: string[], _into: string, _undoing?: boolean, _asked?: boolean) =>
    Promise.resolve({ left: [] as string[], copied: false }),
  ),
  copyMany: vi.fn(() => Promise.resolve([] as string[])),
  bringIn: vi.fn((files: PickedFile[]) => Promise.resolve(files)),
  asksOwnCopy: vi.fn(() => Promise.resolve(true)),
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
const gateNote = { show: vi.fn() }
vi.mock('../../workspace/src/api', () => ({
  workspace,
  fileClipboard,
  fileAsking,
  notices: () => Promise.resolve({ gateNote }),
  SHARED_TO_READ: 'This folder is shared with you to read',
}))
const asked: string[] = []
let answer: string | null = 'keep'
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    choose: (question: { title: string }) => {
      asked.push(question.title)
      return Promise.resolve(answer)
    },
    confirm: (question: { title: string }) => {
      asked.push(question.title)
      return Promise.resolve(forGood)
    },
  },
}))
let forGood = true
const {
  carry,
  changeable,
  otherFolder,
  takesChanges,
  duplicate,
  freeName,
  newFolder,
  paste,
  renameMany,
  renamePath,
  removeForGood,
  takenNames,
  trash,
} = await import('./changes')
function view(path = '/home/me/Downloads') {
  return {
    listing: {
      path,
      own: false,
      entries: [],
      parent: null,
      cut: false,
      refused: [] as { path: string; said: string }[],
    },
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
  forGood = true
  readOnly.clear()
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
    const binned = (path: string) => ({ kind: 'outside', op: 'trashed', ticket: { path, back: path, at: 1 } })
    expect(recorded).toEqual([binned('/home/me/Downloads/a.zip'), binned('/home/me/Downloads/b.zip')])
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
        op: 'trashed',
        ticket: { path: '/home/me/Downloads/b.zip', back: '/home/me/Downloads/b.zip', at: 1 },
      },
    ])
    expect(here.tell).toHaveBeenCalledWith('/home/me/Downloads/a.zip: in use; /home/me/Downloads/c.zip: denied')
  })
  describe('what no bin would keep', () => {
    const [near, locked, far] = ['/home/me/Downloads/a.zip', '/home/me/Downloads/b.zip', '/mnt/nas/c.zip']
    const ticket = { path: near, back: near, at: 1 }
    beforeEach(() => {
      crate.trashPaths.mockRejectedValueOnce({
        went: [ticket],
        failed: [
          { path: locked, why: 'b.zip: in use' },
          { path: far, why: 'c.zip: no bin' },
        ],
        binless: [far],
      })
    })
    test('is deleted only after the person says so for good, and has no undo', async () => {
      const here = view()
      await trash(here as never, [near, locked, far])
      expect(asked).toEqual(['Delete 1 item for good?'])
      expect(crate.deleteForGood.mock.calls).toEqual([[[far]]])
      expect(recorded).toEqual([{ kind: 'outside', op: 'trashed', ticket }])
      expect(here.tell.mock.calls).toEqual([['b.zip: in use']])
    })
    test('stays when the person says no', async () => {
      forGood = false
      await trash(view() as never, [near, locked, far])
      expect(crate.deleteForGood).not.toHaveBeenCalled()
    })
    test('stays when an agent trashes it, which is told why', async () => {
      const here = view()
      await trash(here as never, [near, locked, far], true)
      expect([asked, crate.deleteForGood.mock.calls]).toEqual([[], []])
      expect(here.tell.mock.calls).toEqual([['b.zip: in use; c.zip: no bin']])
    })
    test('is left where it was by a move into a space unless the person deletes it for good', async () => {
      forGood = false
      const left = await carry(view() as never, [near, locked, far], '/home/me/Orden/Work', 'move')
      expect(left).toEqual([locked, far])
      expect(asked).toEqual(['Delete 1 item for good?'])
    })
  })
  test('delete for good every picked file past ones that will not go, naming each that stayed', async () => {
    crate.deleteForGood.mockResolvedValueOnce([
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
    await trash(inside as never, ['/home/me/Orden/Work/plan.md'])
    expect(workspace.removeMany).toHaveBeenCalledWith(['/home/me/Orden/Work/plan.md'], false)
    expect(crate.trashPaths).not.toHaveBeenCalled()
  })
  test('change nothing in a folder of Orden’s own or in the folder that holds the spaces, and say why in the engine’s words', async () => {
    const ownSaid = '/home/me/.config/orden is fenced, as the engine says'
    const spacesSaid = '/home/me/Orden holds the spaces, as the engine says'
    const own = view('/home/me/.config/orden')
    own.listing.own = true
    own.listing.refused = [{ path: '/home/me/.config/orden', said: ownSaid }]
    await trash(own as never, ['/home/me/.config/orden/agents.json'])
    await removeForGood(own as never, ['/home/me/.config/orden/agents.json'])
    const spaces = view('/home/me/Orden')
    spaces.listing.refused = [{ path: '/home/me/Orden', said: spacesSaid }]
    await trash(spaces as never, ['/home/me/Orden/Work'])
    await newFolder(spaces as never)
    expect(crate.trashPaths).not.toHaveBeenCalled()
    expect(crate.deleteForGood).not.toHaveBeenCalled()
    expect(workspace.removeMany).not.toHaveBeenCalled()
    expect(crate.makeIn).not.toHaveBeenCalled()
    expect([own.tell.mock.calls, spaces.tell.mock.calls]).toEqual([
      [[ownSaid], [ownSaid]],
      [[spacesSaid], [spacesSaid]],
    ])
  })
  test('a folder shared to read offers no change, and every change asked of it there says it did not happen', async () => {
    readOnly.add('/home/me/Orden/Shared')
    const shared = view('/home/me/Orden/Shared/Plans')
    const own = view('/home/me/Orden/Work/Plans')
    expect([changeable(shared as never), changeable(own as never)]).toEqual([false, true])
    const plan = '/home/me/Orden/Shared/Plans/plan.md'
    fileClipboard.paths = ['/home/me/Downloads/a.txt']
    await newFolder(shared as never)
    await paste(shared as never)
    await duplicate(shared as never, [plan])
    await trash(shared as never, [plan])
    await removeForGood(shared as never, ['/home/me/Downloads/a.txt'])
    await renamePath(shared as never, plan, 'idea.md')
    await renameMany(shared as never, [{ from: plan, name: 'idea.md' }])
    fileClipboard.paths = []
    for (const one of [
      workspace.rename,
      workspace.removeMany,
      workspace.copyMany,
      workspace.bringIn,
      workspace.loadTree,
    ])
      expect(one).not.toHaveBeenCalled()
    expect(shared.tell.mock.calls).toEqual(Array.from({ length: 7 }, () => ['This folder is shared with you to read']))
  })
  test('offers the other pane to copy or move to only where that pane may be changed', () => {
    readOnly.add('/home/me/Orden/Shared')
    const roots = ['/home/me/Orden', '/home/me/.config/orden'].map((path) => ({ path, said: `${path} is fenced` }))
    const shown = (path: string, more: { own?: boolean } = {}) => {
      const one = view(path)
      Object.assign(one.listing, more, { refused: roots })
      return one as never
    }
    const music = shown('/home/me/Music')
    const work = shown('/home/me/Orden/Work')
    const shared = shown('/home/me/Orden/Shared/Plans')
    const spaces = shown('/home/me/Orden')
    const own = shown('/home/me/.config/orden', { own: true })
    expect([
      otherFolder([shared, spaces, own, music]),
      otherFolder([shared, work]),
      otherFolder([shared, spaces, own]),
    ]).toEqual(['/home/me/Music', '/home/me/Orden/Work', null])
  })
  test('a change is let in or not by the folder it lands in, not the folder the explorer shows', () => {
    readOnly.add('/home/me/Orden/Shared')
    const shared = view('/home/me/Orden/Shared/Plans')
    const mine = view('/home/me/Orden/Work/Plans')
    expect([
      takesChanges(shared as never, '/home/me/Desktop'),
      takesChanges(shared as never, '/home/me/Orden/Work'),
      takesChanges(mine as never, '/home/me/Orden/Shared/Plans/Old'),
      takesChanges(mine as never),
    ]).toEqual([true, true, false, true])
    expect(shared.tell).not.toHaveBeenCalled()
    expect(mine.tell.mock.calls).toEqual([['This folder is shared with you to read']])
  })
  test('a move out of a folder shared to read is a copy only when the person asks for their own, and never says it went', async () => {
    readOnly.add('/home/me/Orden/Shared')
    const sources = ['/home/me/Orden/Shared/plan.md', '/home/me/Orden/Work/mine.md']
    const seen: Record<string, { left: string[]; how: unknown[]; removed: unknown[] }> = {}
    for (const agrees of [true, false]) {
      vi.clearAllMocks()
      workspace.asksOwnCopy.mockResolvedValueOnce(agrees)
      const left = await carry(null, sources, '/home/me/Music', 'move')
      seen[String(agrees)] = {
        left,
        how: crate.transfer.mock.calls.map((call) => call.slice(1, 6)),
        removed: workspace.removeMany.mock.calls.map(([paths]) => paths),
      }
    }
    expect(seen).toEqual({
      true: { left: [], how: [[sources, '/home/me/Music', 'move', 'keep', sources]], removed: [[sources[1]]] },
      false: { left: sources, how: [], removed: [] },
    })
    expect(many).toEqual([])
  })
  test('a cut that did not all go stays cut for what did not go, and only that', async () => {
    readOnly.add('/home/me/Orden/Shared')
    const pastes = [
      {
        cut: ['/home/me/Downloads/a.txt', '/home/me/Downloads/b.txt'],
        goes: (sources: string[], folder: string) => ({
          done: [{ from: sources[0] ?? '', to: `${folder}/a.txt` }],
          replaced: [],
          skipped: [],
          failed: [{ path: sources[1] ?? '', why: 'in use' }],
          cancelled: false,
        }),
      },
      {
        cut: ['/home/me/Orden/Shared/plan.md', '/home/me/Orden/Work/mine.md'],
        goes: (sources: string[], folder: string) => ({
          done: sources.map((from) => ({
            from,
            to: `${folder}/${from.slice(from.lastIndexOf('/') + 1)}`,
            stayed: true,
          })),
          replaced: [],
          skipped: [],
          failed: [],
          cancelled: false,
        }),
      },
    ]
    const held: unknown[] = []
    for (const { cut, goes } of pastes) {
      vi.clearAllMocks()
      crate.transfer.mockImplementationOnce((_job, sources, folder) => Promise.resolve(goes(sources, folder)))
      fileClipboard.paths = [...cut]
      fileClipboard.cut = true
      fileClipboard.hold.mockImplementationOnce(() => {
        fileClipboard.paths = []
      })
      await paste(view('/home/me/Music') as never)
      fileClipboard.paths = []
      fileClipboard.cut = false
      held.push(fileClipboard.hold.mock.calls.slice(1))
    }
    expect(held).toEqual([[[['/home/me/Downloads/b.txt'], true]], []])
  })
  test('record a rename as where it went', async () => {
    await renamePath(view() as never, '/home/me/Downloads/a.txt', 'b.txt')
    expect(recorded).toEqual([
      { kind: 'outside', op: 'moved', from: '/home/me/Downloads/a.txt', to: '/home/me/Downloads/b.txt' },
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
      { kind: 'outside', op: 'copied', from: '/home/me/Orden/Work/plan.md', to: '/home/me/Downloads/plan.md' },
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
      { kind: 'outside', op: 'moved', from: '/home/me/Music/plan.md', to: '/home/me/Downloads/plan.md' },
      { kind: 'outside', op: 'copied', from: '/home/me/Orden/Work/plan.md', to: '/home/me/Downloads/plan.md' },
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
  test('a move into a space bins only the originals brought in whole, and says it went only when all did', async () => {
    const sources = ['/home/me/Downloads/a.txt', '/home/me/Music/a.txt', '/home/me/Music/b.txt']
    const landing: Record<string, (files: PickedFile[]) => Promise<PickedFile[]>> = {
      all: (files) => Promise.resolve(files),
      none: () => Promise.resolve([]),
      some: (files) => Promise.resolve(files.filter((one) => one.name !== 'b.txt')),
      broke: () => Promise.reject(new Error('disk full')),
    }
    const seen: Record<string, { left: string[]; binned: string[]; names: string[] }> = {}
    for (const [how, lands] of Object.entries(landing)) {
      vi.clearAllMocks()
      workspace.bringIn.mockImplementationOnce(lands)
      const left = await carry(null, sources, '/home/me/Orden/Work', 'move')
      seen[how] = {
        left,
        binned: crate.trashPaths.mock.calls.flatMap(([paths]) => paths),
        names: (workspace.bringIn.mock.calls[0]?.[0] ?? []).map((one) => one.name),
      }
    }
    const names = ['a.txt', 'a 2.txt', 'b.txt']
    expect(seen).toEqual({
      all: { left: [], binned: sources, names },
      none: { left: sources, binned: [], names },
      some: { left: sources.slice(2), binned: sources.slice(0, 2), names },
      broke: { left: sources, binned: [], names },
    })
  })
  test('a carry started from the file list, with no explorer to say it in, tells the person what did not happen', async () => {
    crate.transfer.mockRejectedValueOnce(new Error('the disk is full'))
    await expect(carry(null, ['/home/me/Downloads/a.txt'], '/home/me/Music', 'copy')).resolves.toEqual([
      '/home/me/Downloads/a.txt',
    ])
    crate.transfer.mockResolvedValueOnce({
      done: [],
      replaced: [],
      skipped: [],
      failed: [{ path: '/home/me/Downloads/b.txt', why: 'in use' }],
      cancelled: false,
    })
    await expect(carry(null, ['/home/me/Downloads/b.txt'], '/home/me/Music', 'copy')).resolves.toEqual([
      '/home/me/Downloads/b.txt',
    ])
    crate.listFolder.mockResolvedValueOnce({ path: '/home/me/Downloads/Empty', cut: false, entries: [] })
    await expect(carry(null, ['/home/me/Downloads/Empty'], '/home/me/Orden/Work', 'move')).resolves.toEqual([
      '/home/me/Downloads/Empty',
    ])
    await vi.waitFor(() =>
      expect(gateNote.show.mock.calls).toEqual([
        ['the disk is full'],
        ['b.txt: in use'],
        ['Not all of Empty could be brought in, so it stays'],
      ]),
    )
  })
  test('what is dropped on a folder no explorer has opened goes there: it is listed first, and one that cannot be read takes nothing', async () => {
    const [one, folder] = ['/home/me/Downloads/a.txt', '/home/me/Downloads/Never opened']
    await carry(view() as never, [one], folder, 'move')
    expect(crate.listFolder).toHaveBeenCalledWith(folder)
    expect(crate.listFolder.mock.invocationCallOrder[0]).toBeLessThan(crate.clashesIn.mock.invocationCallOrder[0] ?? 0)
    crate.transfer.mockClear()
    crate.listFolder.mockRejectedValueOnce(new Error('this folder is gone'))
    const here = view()
    await expect(carry(here as never, [one], folder, 'move')).resolves.toEqual([one])
    expect(here.tell).toHaveBeenCalledWith('this folder is gone')
    expect(crate.transfer).not.toHaveBeenCalled()
  })
  test('a cut that went nowhere stays cut, into a space or out of one', async () => {
    const cut = ['/home/me/Downloads/a.txt']
    const pastes = [
      { into: '/home/me/Orden/Work', fails: () => workspace.bringIn.mockResolvedValueOnce([]) },
      { into: '/home/me/Music', fails: () => crate.transfer.mockRejectedValueOnce(new Error('denied')) },
      {
        into: '/home/me/Music',
        fails: () =>
          crate.transfer.mockResolvedValueOnce({
            done: [],
            replaced: [],
            skipped: [],
            failed: [{ path: cut[0] ?? '', why: 'in use' }],
            cancelled: false,
          }),
      },
      {
        into: '/home/me/Music',
        fails: () =>
          crate.transfer.mockResolvedValueOnce({ done: [], replaced: [], skipped: [], failed: [], cancelled: true }),
      },
    ]
    for (const { into, fails } of pastes) {
      vi.clearAllMocks()
      fails()
      fileClipboard.paths = [...cut]
      fileClipboard.cut = true
      fileClipboard.hold.mockImplementationOnce(() => {
        fileClipboard.paths = []
      })
      await paste(view(into) as never)
      fileClipboard.paths = []
      fileClipboard.cut = false
      expect(fileClipboard.hold).toHaveBeenLastCalledWith(cut, true)
      expect(crate.trashPaths).not.toHaveBeenCalled()
    }
  })
  test('a folder moved into a space is binned only when all of it was found: an empty folder in it, one that would not list, a cut listing or a link keeps it', async () => {
    const entry = (name: string, folder = false) => ({ name, folder, kind: folder ? 'folder' : 'file' })
    const listings: Record<string, { entries: ReturnType<typeof entry>[]; cut?: boolean }> = {
      '/home/me/Downloads/Full': { entries: [entry('a.txt'), entry('In', true)] },
      '/home/me/Downloads/Full/In': { entries: [entry('b.txt')] },
      '/home/me/Downloads/Hollow': { entries: [entry('a.txt'), entry('Empty', true)] },
      '/home/me/Downloads/Hollow/Empty': { entries: [] },
      '/home/me/Downloads/Long': { entries: [entry('a.txt')], cut: true },
      '/home/me/Downloads/Linked': { entries: [entry('a.txt'), { ...entry('Up', true), kind: 'link' }] },
    }
    crate.listFolder.mockImplementation((path: string) => {
      const one = listings[path]
      return one ? Promise.resolve({ path, cut: false, ...one }) : Promise.reject(new Error('not a folder'))
    })
    const here = view()
    const left = await carry(
      here as never,
      Object.keys(listings).filter((one) => one.split('/').length === 5),
      '/home/me/Orden/Work',
      'move',
    )
    expect(left).toEqual(['/home/me/Downloads/Hollow', '/home/me/Downloads/Long', '/home/me/Downloads/Linked'])
    expect(crate.trashPaths.mock.calls).toEqual([[['/home/me/Downloads/Full']]])
    expect(here.tell.mock.calls).toEqual([
      ['Not all of Hollow could be brought in, so it stays'],
      ['Not all of Long could be brought in, so it stays'],
      ['Not all of Linked could be brought in, so it stays'],
    ])
  })
  test('a move into a space whose originals will not all go to the bin keeps those that went for undo, names the rest, and leaves only the rest', async () => {
    const sources = ['/home/me/Downloads/a.txt', '/home/me/Downloads/b.txt']
    const ticket = { path: sources[0] ?? '', back: 'x', at: 1 }
    crate.trashPaths.mockRejectedValueOnce({ went: [ticket], failed: [{ path: sources[1], why: 'b.txt: in use' }] })
    const here = view()
    await expect(carry(here as never, sources, '/home/me/Orden/Work', 'move')).resolves.toEqual([sources[1]])
    expect(recorded).toEqual([{ kind: 'outside', op: 'trashed', ticket }])
    expect(here.tell).toHaveBeenCalledWith('b.txt: in use')
  })
  test('a move within the spaces that did not all go leaves what the workspace says it did not move, from any space', async () => {
    const sources = ['/home/me/Orden/Shared/a.md', '/home/me/Orden/Shared/b.md']
    workspace.moveLeaving.mockResolvedValueOnce({ left: [sources[1] ?? ''], copied: false })
    await expect(carry(null, sources, '/home/me/Orden/Work/In', 'move')).resolves.toEqual([sources[1]])
  })
  test('a transfer that carried some and failed the rest leaves only the rest, however the engine spells what it carried', async () => {
    const sources = ['/home/me/Downloads/Caf\u00e9.txt', '/home/me/Downloads/b.txt']
    crate.transfer.mockResolvedValueOnce({
      done: [{ from: sources[0]?.normalize('NFD') ?? '', to: '/home/me/Music/Caf\u00e9.txt' }],
      replaced: [],
      skipped: [],
      failed: [{ path: sources[1] ?? '', why: 'in use' }],
      cancelled: false,
    })
    await expect(carry(null, sources, '/home/me/Music', 'move')).resolves.toEqual([sources[1]])
  })
  test('rename names that swap places through names of their own first, as one undo', async () => {
    await renameMany(view() as never, [
      { from: '/home/me/Downloads/a.txt', name: 'b.txt' },
      { from: '/home/me/Downloads/b.txt', name: 'a.txt' },
    ])
    const went = [
      ['a.txt', 'a 2.txt'],
      ['b.txt', 'b 2.txt'],
      ['a 2.txt', 'b.txt'],
      ['b 2.txt', 'a.txt'],
    ].map((names) => names.map((name) => `/home/me/Downloads/${name}`))
    expect(recorded).toEqual(went.map(([from, to]) => ({ kind: 'outside', op: 'moved', from, to })))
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
    expect(crate.put.mock.calls.map(([, pairs]) => pairs)).toEqual([
      [
        { from: '/home/me/Downloads/b.txt', to: '/home/me/Downloads/a 2.txt' },
        { from: '/home/me/Downloads/b 2.txt', to: '/home/me/Downloads/b.txt' },
        { from: '/home/me/Downloads/a 2.txt', to: '/home/me/Downloads/a.txt' },
      ],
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
  test('a rename of many found below renames each where it lies: in a space as the file list does, outside on disk', async () => {
    await renameMany(view('/home/me') as never, [
      { from: '/home/me/Orden/Work/a.md', name: 'x.md' },
      { from: '/home/me/Downloads/a.md', name: 'x.md' },
    ])
    expect(workspace.rename.mock.calls).toEqual([['/home/me/Orden/Work/a.md', 'x.md']])
    expect(crate.renameTo.mock.calls).toEqual([['/home/me/Downloads/a.md', 'x.md']])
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
      expect(workspace.moveLeaving).toHaveBeenCalledWith(inside, '/home/me/Orden/Work/Done', false, false)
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
