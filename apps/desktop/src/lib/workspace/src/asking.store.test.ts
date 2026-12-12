import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const hard = new Disk()
disk.current = hard
vi.stubGlobal('localStorage', memoryStorage())
const shared = vi.hoisted(() => ({ answer: null as boolean | null, asked: 0, readOnly: [] as string[] }))
vi.mock('../../sharing/src/sharing.svelte', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../sharing/src/sharing.svelte')>()
  return {
    ...real,
    canWriteAt: (path: string) =>
      !shared.readOnly.some((root) => path === root || path.startsWith(`${root}/`)) && real.canWriteAt(path),
    mayLeaveShared: () => {
      shared.asked++
      return Promise.resolve(shared.answer)
    },
  }
})
const { workspace, fileClipboard, fileAsking } = await import('./api')
const { modes } = await import('../../modes/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const ROOT = '/space'
const A = `${ROOT}/a.md`
const B = `${ROOT}/b.md`
const BOX = `${ROOT}/Box`
const KINDS = ['confirmMove', 'confirmCopy', 'confirmDelete', 'confirmArchive', 'confirmRestore'] as const
let asked: string[] = []
const spied = vi.spyOn(prompt, 'confirmTicking')
type Answer = { ticked: boolean } | null
function answers(answer: Answer) {
  spied.mockImplementation((question) => {
    asked.push(question.title)
    return Promise.resolve(answer)
  })
}
const held = () => [...hard.files.keys()].sort()
const START = ['/space/Box/in.md', '/space/Full/one.md', '/space/Full/two.md', A, B]
beforeEach(async () => {
  hard.reset()
  hard.folders.add(BOX)
  hard.folders.add(`${ROOT}/Full`)
  for (const path of START) hard.files.set(path, `the words of ${path}`)
  workspace.spaces = [{ id: 's', name: 'Notes', root: ROOT }]
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  workspace.clearSelection()
  await workspace.loadTree()
  shared.answer = null
  shared.asked = 0
  asked = []
  answers({ ticked: false })
})
afterEach(() => {
  for (const kind of KINDS) modes.setConfirm(kind, true)
})
describe('changing several files at once', () => {
  test('is asked once, from where to where, and done when it is confirmed', async () => {
    expect(await workspace.moveMany([A, B], BOX)).toBe(true)
    expect(asked).toEqual(['Move 2 files from Notes to Box?'])
    expect(held()).toContain('/space/Box/a.md')
    await workspace.undoFileAction()
    expect(held()).toEqual([...START].sort())
  })
  test('a move from a space not in front answers that all of it stayed whenever it does not go, and nothing when it does', async () => {
    const elsewhere = ['/away/x.md', '/away/y.md']
    const ownCopy = vi.spyOn(prompt, 'confirm')
    const refusals: Record<string, () => void> = {
      'the question is cancelled': () => answers(null),
      'its folder may only be read and no own copy is wanted': () => {
        shared.readOnly = ['/away']
        ownCopy.mockResolvedValueOnce(false)
      },
      'leaving the shared space is refused': () => {
        shared.answer = false
      },
      'leaving the shared space is refused, with no question about moving': () => {
        modes.setConfirm('confirmMove', false)
        shared.answer = false
      },
    }
    const answered: Record<string, unknown> = {}
    for (const [name, refuse] of Object.entries({ ...refusals, 'it goes': () => undefined })) {
      hard.folders.add('/away')
      for (const path of elsewhere) hard.files.set(path, 'words')
      workspace.spaces = [
        { id: 's', name: 'Notes', root: ROOT },
        { id: 'away', name: 'Away', root: '/away' },
      ]
      answers({ ticked: false })
      modes.setConfirm('confirmMove', true)
      shared.answer = null
      shared.readOnly = []
      refuse()
      answered[name] = await workspace.moveLeaving(elsewhere, BOX)
    }
    shared.readOnly = []
    ownCopy.mockRestore()
    expect(answered).toEqual({
      ...Object.fromEntries(Object.keys(refusals).map((name) => [name, { left: elsewhere, copied: false }])),
      'it goes': { left: [], copied: false },
    })
  })
  test('changes nothing and keeps what was picked when it is cancelled', async () => {
    answers(null)
    workspace.select(A)
    workspace.toggleSelect(B)
    expect(await workspace.moveMany([A, B], BOX)).toBe(false)
    await workspace.removeMany([A, B])
    await workspace.copyMany([A, B], BOX)
    await workspace.duplicateMany([A, B])
    await workspace.bringIn([new File([], 'x.txt'), new File([], 'y.txt')], BOX)
    expect(asked).toEqual([
      'Move 2 files from Notes to Box?',
      'Delete 2 files?',
      'Copy 2 files to Box?',
      'Duplicate 2 files?',
      'Copy 2 files to Box?',
    ])
    expect(held()).toEqual([...START].sort())
    expect(workspace.selection).toEqual([A, B])
    expect(workspace.undone.last).toBeUndefined()
  })
  test('deletes with a red button the keyboard starts on', async () => {
    await workspace.removeMany([A, B])
    expect(spied).toHaveBeenLastCalledWith(
      expect.objectContaining({ confirmLabel: 'Delete', danger: true, lands: true }),
    )
    expect(held()).not.toContain(A)
    await workspace.undoFileAction()
    expect(held()).toEqual([...START].sort())
  })
  test('leaves one file alone, and a move that moves one', async () => {
    await workspace.moveMany([A, `${BOX}/in.md`], BOX)
    await workspace.removeMany([B])
    await workspace.removeMany([BOX])
    expect(asked).toEqual(['Delete Box with 2 files?'])
  })
  test('counts a folder as the files in it', async () => {
    await workspace.moveMany([`${ROOT}/Full`], BOX)
    await workspace.duplicate(`${BOX}/Full`)
    await workspace.removeMany([`${BOX}/Full`, B])
    expect(asked).toEqual([
      'Move Full with 2 files from Notes to Box?',
      'Duplicate Full with 2 files?',
      'Delete 2 items with 3 files?',
    ])
  })
  test('holds nothing up while the question is open: an undo of the step before still runs', async () => {
    await workspace.rename(B, 'c.md')
    let answer: (one: Answer) => void = () => undefined
    spied.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const moving = workspace.moveMany([A, `${ROOT}/c.md`], BOX)
    await vi.waitFor(() => expect(spied).toHaveBeenCalled())
    expect(workspace.undone.idle).toBe(true)
    answer(null)
    expect(await moving).toBe(false)
    await workspace.undoFileAction()
    expect(held()).toContain(B)
  })
  test("is not asked again for a kind whose Don't ask again was ticked, until it is turned back on", async () => {
    answers({ ticked: true })
    await workspace.moveMany([A, B], BOX)
    expect(modes.confirmMove).toBe(false)
    await workspace.moveMany([`${BOX}/a.md`, `${BOX}/b.md`], ROOT)
    expect(asked).toEqual(['Move 2 files from Notes to Box?'])
    await workspace.removeMany([A, B])
    expect(asked).toHaveLength(2)
    modes.setConfirm('confirmMove', true)
    await workspace.undoFileAction()
    await workspace.moveMany([A, B], BOX)
    expect(asked).toHaveLength(3)
  })
  test('a tick that is then cancelled changes nothing', async () => {
    answers(null)
    await workspace.removeMany([A, B])
    expect(modes.confirmDelete).toBe(true)
  })
  test('is one question where the move leaves a shared folder: that one, and once', async () => {
    shared.answer = true
    expect(await workspace.moveMany([A, B], BOX)).toBe(true)
    expect(asked).toEqual([])
    expect(shared.asked).toBe(1)
    shared.answer = false
    expect(await workspace.moveMany([`${BOX}/a.md`, `${BOX}/b.md`], ROOT)).toBe(false)
    expect(held()).toContain('/space/Box/a.md')
  })
  test('a cut that is not confirmed can be pasted again', async () => {
    answers(null)
    fileClipboard.hold([A, B], true)
    await fileClipboard.paste(BOX)
    expect(fileClipboard.paths).toEqual([A, B])
    expect(fileClipboard.cut).toBe(true)
    answers({ ticked: false })
    await fileClipboard.paste(BOX)
    expect(fileClipboard.paths).toEqual([])
    expect(held()).toContain('/space/Box/b.md')
  })
  test('restores through it too, and folders whose files are not known are items', async () => {
    const { mayChange } = await fileAsking()
    const note = { name: 'a.md', folder: false, files: 1 }
    const folder = { name: 'Box', folder: true, files: 0 }
    await mayChange('Restore', [note])
    await mayChange('Restore', [folder])
    await mayChange('Restore', [note, note])
    await mayChange('Restore', [note, folder])
    expect(asked).toEqual(['Restore 2 files?', 'Restore 2 items?'])
  })
})
