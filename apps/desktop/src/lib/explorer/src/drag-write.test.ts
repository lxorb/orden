import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { describe, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()
theirs.add('/home/me/Orden/Shared')

const written: { under: string; size: number; more: boolean; fresh?: boolean }[] = []
let refused = ''
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: { under: string; bytes: Uint8Array; more?: boolean; fresh?: boolean }) => {
    if (command === 'explorer_write') {
      if (args.under.startsWith(refused) && refused) return Promise.reject(new Error('it is there'))
      written.push({
        under: args.under,
        size: args.bytes.length,
        more: args.more === true,
        ...(args.fresh ? { fresh: true } : {}),
      })
    }
    return Promise.resolve('')
  },
  isDesktop: false,
  joinPath: (...parts: string[]) => parts.join('/'),
  platform: () => 'linux',
}))
vi.mock('./commands', () => ({
  hearing: () => () => Promise.resolve(),
  listFolder: (path: string) =>
    path === '/gone'
      ? Promise.reject(new Error('this folder is gone'))
      : Promise.resolve({ path, own: false, cut: false, entries: [] }),
}))
vi.mock('./open', () => ({ inASpace: (path: string) => path.startsWith('/home/me/Orden/') }))
vi.mock('./changes', async (original) => ({
  ...(await original<object>()),
  carry: () => Promise.resolve(),
}))
const record = vi.fn()
const asking = { sure: true, asked: [] as string[] }
const fileAsking = () =>
  Promise.resolve({
    mayChange: (verb: string, rows: unknown[]) => {
      asking.asked.push(`${verb} ${rows.length}`)
      return Promise.resolve(asking.sure)
    },
  })
const bringIn = vi.fn(() => Promise.resolve([]))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    undone: { record },
    bringIn,
    spaces: [{ root: '/home/me/Orden/Shared' }, { root: '/home/me/Orden/Work' }],
  },
  fileAsking,
}))
const { WRITTEN_AT_ONCE, writeInto } = await import('./drag')
const view = { reload: () => Promise.resolve(), tell: vi.fn() }
describe('a file from another app dropped on a file explorer', () => {
  test('is let in or not by the folder it is dropped on, not the folder the explorer shows', async () => {
    const showing = (path: string) => ({ ...view, listing: { path, own: false, entries: [] } })
    written.length = 0
    await writeInto(showing('/home/me/Orden/Shared/Plans') as never, [new File(['a'], 'a.txt')], '/home/me/Desktop')
    expect(written.map((one) => one.under)).toEqual(['a.txt'])
    written.length = 0
    const file = new File(['b'], 'b.txt')
    await writeInto(showing('/home/me/Orden/Work') as never, [file], '/home/me/Orden/Shared/Plans')
    expect(written).toEqual([])
    expect(bringIn).toHaveBeenCalledWith([file], '/home/me/Orden/Shared/Plans')
  })
  test('is written a piece at a time, never read whole', async () => {
    written.length = 0
    const size = WRITTEN_AT_ONCE * 2 + 5
    const file = new File([new Uint8Array(size)], 'film.mp4')
    const whole = vi.spyOn(file, 'arrayBuffer')
    await writeInto(view as never, [file], '/home/me/Videos')
    expect(whole).not.toHaveBeenCalled()
    expect(written).toEqual([
      { under: 'film.mp4', size: WRITTEN_AT_ONCE, more: false, fresh: true },
      { under: 'film.mp4', size: WRITTEN_AT_ONCE, more: true },
      { under: 'film.mp4', size: 5, more: true },
    ])
  })
  test('that is empty is still made, and one with no pieces is read whole', async () => {
    written.length = 0
    const bare = { name: 'note.txt', arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)) }
    await writeInto(view as never, [new File([], 'empty.txt'), bare], '/home/me')
    expect(written).toEqual([
      { under: 'empty.txt', size: 0, more: false, fresh: true },
      { under: 'note.txt', size: 3, more: false, fresh: true },
    ])
  })
  test('takes back with an undo only what it made, never a folder that was already there', async () => {
    written.length = 0
    record.mockClear()
    refused = 'Photos/'
    const picture = {
      name: 'a.png',
      webkitRelativePath: 'Photos/a.png',
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(2)),
    }
    await writeInto(view as never, [picture, new File([], 'b.txt')], '/home/me')
    refused = ''
    expect(written).toEqual([])
    expect(record.mock.calls.flat()).toEqual([])
    expect(view.tell).toHaveBeenCalled()
  })
  test('that could not be written, because the folder cannot be read, is said', async () => {
    written.length = 0
    view.tell.mockClear()
    await writeInto(view as never, [new File([], 'a.txt')], '/gone')
    expect(written).toEqual([])
    expect(view.tell).toHaveBeenCalledWith('this folder is gone')
  })
  test('several wait for the question, and none is written when it is not confirmed', async () => {
    written.length = 0
    asking.asked = []
    asking.sure = false
    await writeInto(view as never, [new File([], 'a.txt'), new File([], 'b.txt')], '/home/me')
    asking.sure = true
    expect(asking.asked).toEqual(['Copy 2'])
    expect(written).toEqual([])
  })
})
