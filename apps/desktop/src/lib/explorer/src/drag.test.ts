import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { describe, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()
theirs.add('/home/me/Orden/Shared')

const carried: { sources: string[]; folder: string; how: string }[] = []
vi.mock('./changes', async (original) => ({
  ...(await original<object>()),
  carry: (_view: unknown, sources: string[], folder: string, how: string) => {
    carried.push({ sources, folder, how })
    return Promise.resolve()
  },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: { spaces: [{ root: '/home/me/Orden/Work' }], undone: { record: vi.fn() } },
  SHARED_TO_READ: 'This folder is shared with you to read',
}))
const { dragged, explorerDragged, isExplorerDrag, isTreeDrag, landing } = await import('../../ui-kit/src/api')
const { dropHow, dropInto, over, startDrag } = await import('./drag')
function transfer() {
  const data = new Map<string, string>()
  return {
    data,
    get types() {
      return [...data.keys()]
    },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'none',
    dropEffect: 'none',
    items: [],
    files: [],
  } as unknown as DataTransfer
}
const dragEvent = (dataTransfer: DataTransfer, keys: Partial<DragEvent> = {}) =>
  ({
    dataTransfer,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    ...keys,
  }) as unknown as DragEvent
describe("a file explorer's drag", () => {
  test('carries its paths, and a file list drag too where all of them are in a space', () => {
    const outside = transfer()
    startDrag(dragEvent(outside), ['/home/me/Downloads/a.zip'])
    expect(isExplorerDrag(outside)).toBe(true)
    expect(isTreeDrag(outside)).toBe(false)
    expect(explorerDragged(outside)).toEqual(['/home/me/Downloads/a.zip'])
    expect(outside.getData('text/plain')).toBe('/home/me/Downloads/a.zip')
    const inside = transfer()
    startDrag(dragEvent(inside), ['/home/me/Orden/Work/plan.md'])
    expect(isTreeDrag(inside)).toBe(true)
    expect(dragged(inside)).toEqual(['/home/me/Orden/Work/plan.md'])
  })
  test('is copied into a space by the file list, as files from another app are', () => {
    const outside = transfer()
    startDrag(dragEvent(outside), ['/home/me/Downloads/a.zip'])
    expect(landing(dragEvent(outside), 'linux')).toBe('copy')
  })
  test('moves what it carries, a note of a space too, and copies only with Ctrl', () => {
    const outside = transfer()
    startDrag(dragEvent(outside), ['/home/me/Downloads/a.zip'])
    expect(dropHow(dragEvent(outside))).toBe('move')
    expect(dropHow(dragEvent(outside, { ctrlKey: true }))).toBe('copy')
    const inside = transfer()
    startDrag(dragEvent(inside), ['/home/me/Orden/Work/plan.md'])
    expect(dropHow(dragEvent(inside))).toBe('move')
    expect(dropHow(dragEvent(inside, { ctrlKey: true }))).toBe('copy')
  })
  test('lands in the folder it was let go over', () => {
    const outside = transfer()
    startDrag(dragEvent(outside), ['/home/me/Downloads/a.zip'])
    const prevent = vi.fn()
    dropInto({} as never, dragEvent(outside, { preventDefault: prevent }), '/home/me/Music')
    expect(prevent).toHaveBeenCalled()
    expect(carried).toEqual([{ sources: ['/home/me/Downloads/a.zip'], folder: '/home/me/Music', how: 'move' }])
  })
  test('is offered only a folder that takes changes to land in', () => {
    const outside = transfer()
    startDrag(dragEvent(outside), ['/home/me/Downloads/a.zip'])
    const fenced = (...paths: string[]) => paths.map((path) => ({ path, said: `${path} is fenced` }))
    const roots = fenced('/home/me/Orden/.orden', '/home/me/.config/orden', '/home/me/Orden')
    const showing = (path: string, more: { own?: boolean } = {}, refused = roots) => ({
      listing: { path, own: false, ...more, refused },
    })
    const downloads = showing('/home/me/Downloads')
    const agents = showing('/home/me/.config/orden/agents', { own: true })
    const landings = [
      [downloads, '/home/me/Music'],
      [downloads, '/home/me/Orden/Shared/Plans'],
      [showing('/home/me/.config/orden', { own: true }), '/home/me/.config/orden'],
      [showing('/home/me/Orden'), '/home/me/Orden'],
      [downloads, '/home/me/Orden'],
      [downloads, '/home/me/Orden/Work'],
      [agents, '/home/me/.config/orden'],
      [agents, '/home/me/.config/orden/agents/Claude'],
      [agents, '/home/me/.config'],
      [downloads, '/home/me/.config/orden/sites/cookies'],
      [downloads, '/home/me/Orden/.orden/Notes'],
    ].map(([view, folder]) => {
      const prevent = vi.fn()
      return [
        over(dragEvent(outside, { preventDefault: prevent }), view as never, folder as string),
        prevent.mock.calls.length > 0,
      ]
    })
    expect(landings).toEqual([
      [true, true],
      [false, false],
      [false, false],
      [false, false],
      [false, false],
      [true, true],
      [false, false],
      [false, false],
      [true, true],
      [false, false],
      [false, false],
    ])
  })
})
