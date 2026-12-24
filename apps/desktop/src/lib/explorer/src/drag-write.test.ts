import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { describe, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()
theirs.add('/home/me/Orden/Shared')

const written: { under: string; size: number; more: boolean }[] = []
const there = new Set<string>()
let refused = ''
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: { path: string; name: string; under: string; bytes: Uint8Array; more?: boolean }) => {
    if (command === 'explorer_list')
      return args.path === '/gone'
        ? Promise.reject(new Error('this folder is gone'))
        : Promise.resolve({ path: args.path, own: false, cut: false, entries: [] })
    if (command === 'explorer_write') {
      const [top = ''] = args.under.split('/')
      there.add(top)
      if (args.under.endsWith(refused) && refused) return Promise.reject(new Error('the disk is full'))
      written.push({ under: args.under.replace(top, ''), size: args.bytes.length, more: args.more === true })
    }
    if (command === 'explorer_rename') {
      there.delete(args.path.slice(args.path.lastIndexOf('/') + 1))
      there.add(args.name)
      return Promise.resolve(args.path.slice(0, args.path.lastIndexOf('/') + 1) + args.name)
    }
    if (command === 'explorer_delete') there.clear()
    return Promise.resolve('')
  },
  isDesktop: false,
  joinPath: (...parts: string[]) => parts.join('/'),
  platform: () => 'linux',
}))
vi.mock('./follow', async (original) => ({ ...(await original<object>()), went: () => undefined }))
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
    there.clear()
    await writeInto(showing('/home/me/Orden/Shared/Plans') as never, [new File(['a'], 'a.txt')], '/home/me/Desktop')
    expect([...there]).toEqual(['a.txt'])
    written.length = 0
    there.clear()
    const file = new File(['b'], 'b.txt')
    await writeInto(showing('/home/me/Orden/Work') as never, [file], '/home/me/Orden/Shared/Plans')
    expect(written).toEqual([])
    expect(bringIn).toHaveBeenCalledWith([file], '/home/me/Orden/Shared/Plans')
  })
  test('is written a piece at a time, never read whole', async () => {
    written.length = 0
    there.clear()
    const size = WRITTEN_AT_ONCE * 2 + 5
    const file = new File([new Uint8Array(size)], 'film.mp4')
    const whole = vi.spyOn(file, 'arrayBuffer')
    await writeInto(view as never, [file], '/home/me/Videos')
    expect(whole).not.toHaveBeenCalled()
    expect(written).toEqual([
      { under: '', size: WRITTEN_AT_ONCE, more: false },
      { under: '', size: WRITTEN_AT_ONCE, more: true },
      { under: '', size: 5, more: true },
    ])
  })
  test('that is empty is still made, and one with no pieces is read whole', async () => {
    written.length = 0
    there.clear()
    const bare = { name: 'note.txt', arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)) }
    await writeInto(view as never, [new File([], 'empty.txt'), bare], '/home/me')
    expect(written).toEqual([
      { under: '', size: 0, more: false },
      { under: '', size: 3, more: false },
    ])
    expect([...there]).toEqual(['empty.txt', 'note.txt'])
  })
  test('has its name only once all of it is there, and nothing of it stays when a part cannot be written', async () => {
    record.mockClear()
    refused = 'b.png'
    const picture = (name: string) => ({
      name,
      webkitRelativePath: `Photos/${name}`,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(2)),
    })
    await writeInto(view as never, [picture('a.png'), picture('b.png')], '/home/me')
    refused = ''
    expect([...there]).toEqual([])
    expect(record.mock.calls.flat(2)).toEqual([])
    expect(view.tell).toHaveBeenCalledWith('the disk is full')
    await writeInto(view as never, [picture('a.png'), picture('b.png')], '/home/me')
    expect([...there]).toEqual(['Photos'])
    expect(record.mock.calls.flat(2)).toEqual([{ kind: 'outside', op: 'made', path: '/home/me/Photos' }])
  })
  test('that could not be written, because the folder cannot be read, is said', async () => {
    written.length = 0
    there.clear()
    view.tell.mockClear()
    await writeInto(view as never, [new File([], 'a.txt')], '/gone')
    expect(written).toEqual([])
    expect(view.tell).toHaveBeenCalledWith('this folder is gone')
  })
  test('several wait for the question, and none is written when it is not confirmed', async () => {
    written.length = 0
    there.clear()
    asking.asked = []
    asking.sure = false
    await writeInto(view as never, [new File([], 'a.txt'), new File([], 'b.txt')], '/home/me')
    asking.sure = true
    expect(asking.asked).toEqual(['Copy 2'])
    expect(written).toEqual([])
  })
})
