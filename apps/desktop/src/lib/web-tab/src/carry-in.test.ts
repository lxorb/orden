import { beforeEach, describe, expect, test, vi } from 'vitest'

const calls: { command: string; args: Record<string, unknown> }[] = []
let engineTells = true
let given = 0
let answering: Promise<unknown> = Promise.resolve()
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} })
    if (command === 'page_carry') return engineTells ? ++given : null
    await answering
    return undefined
  },
}))
const { workspace } = await import('../../workspace/src/api')
await import('../../web-backend/src/internal/work')
const { systemDrag } = await import('../../ui-kit/src/api')
const { carriedToPages, carryToPages, carryingOf, droppedOnPage, leftPage, overPage } = await import('./carry-in')
const SHORTCUT = '[InternetShortcut]\nURL=https://example.com/a\n'
const look = {
  isFolder: (path: string) => path.endsWith('/Folder'),
  locked: (path: string) => path.includes('Locked'),
  read: (path: string) => Promise.resolve(path.endsWith('.url') ? SHORTCUT : null),
}
const BOX = { left: 100, top: 50, width: 800, height: 600, x: 100, y: 50, right: 900, bottom: 650 }
const pane = { dataset: { pane: 'p' }, getBoundingClientRect: () => BOX }
const hole = {
  closest: () => pane,
  getBoundingClientRect: () => BOX,
} as unknown as HTMLElement
const prevented = new WeakMap<DragEvent, ReturnType<typeof vi.fn>>()
function dragAt(x: number, y: number, types = ['text/orden-path', 'text/orden-paths']) {
  const prevent = vi.fn()
  const event = {
    clientX: x,
    clientY: y,
    dataTransfer: { types, dropEffect: 'none' },
    preventDefault: prevent,
  } as unknown as DragEvent
  prevented.set(event, prevent)
  return event
}
function filesAt(drag: number) {
  const types = ['text/orden-explorer', 'Files']
  const event = dragAt(300, 250, types)
  Object.assign(event.dataTransfer ?? {}, { setData: (type: string) => types.push(type) })
  systemDrag.carry(event.dataTransfer, drag)
  return event
}
const preventedOf = (event: DragEvent) => prevented.get(event)
const told = () => calls.filter((one) => one.command.startsWith('page_carry'))
const heard = (count: number) => vi.waitFor(() => expect(told()).toHaveLength(count), { interval: 1 })
async function carried(path: string) {
  carryToPages([path], look)
  await heard(1)
}
async function allTold() {
  await new Promise<void>((reached) => {
    const isFolder = () => {
      reached()
      return true
    }
    carryToPages(['/s/Last'], { ...look, isFolder })
  })
  return told()
}
beforeEach(async () => {
  await allTold()
  calls.length = 0
  engineTells = true
  given = 0
  vi.restoreAllMocks()
})
describe('what a drag of rows hands a page', () => {
  test('a note and a PDF as their files, a web note as its address, never a folder or a locked note', async () => {
    const carrying = await carryingOf(['/s/Idea.md', '/s/Folder', '/s/Paper.pdf', '/s/Site.url', '/s/Locked.md'], look)
    expect(carrying).toEqual({
      files: ['/s/Idea.md', '/s/Paper.pdf'],
      addresses: ['https://example.com/a'],
    })
  })
  test('the rows are carried at the start and let go of at the end, in that order', async () => {
    carryToPages(['/s/Idea.md'], look)
    carriedToPages()
    expect(await allTold()).toEqual([
      { command: 'page_carry', args: { files: ['/s/Idea.md'], addresses: [] } },
      { command: 'page_carry_end', args: { rows: 1 } },
    ])
  })
  test('a drag that begins before the last has ended is let go of by its own number', async () => {
    carryToPages(['/s/Idea.md'], look)
    carriedToPages()
    carryToPages(['/s/Paper.pdf'], look)
    await heard(3)
    overPage('a', hole, dragAt(300, 250), 1)
    await heard(4)
    expect((await allTold()).map((one) => [one.command, one.args.rows ?? one.args.drag])).toEqual([
      ['page_carry', undefined],
      ['page_carry_end', 1],
      ['page_carry', undefined],
      ['page_carry_over', { rows: 2 }],
      ['page_carry_end', 2],
    ])
  })
  test('a drag of folders alone carries nothing', async () => {
    carryToPages(['/s/Folder'], look)
    expect(await allTold()).toEqual([])
  })
})
describe('a page the shell tells of the drag itself', () => {
  test('hears it enter at its own point, move, and drop, once each step is answered', async () => {
    await carried('/s/Idea.md')
    const over = dragAt(300, 250)
    overPage('a', hole, over, 2)
    expect(preventedOf(over)).toHaveBeenCalled()
    expect(over.dataTransfer?.dropEffect).toBe('copy')
    await heard(2)
    overPage('a', hole, dragAt(310, 250), 2)
    overPage('a', hole, dragAt(320, 250), 2)
    await heard(3)
    const drop = dragAt(320, 250)
    droppedOnPage('a', hole, drop, 2)
    expect(preventedOf(drop)).toHaveBeenCalled()
    expect((await allTold()).slice(1)).toEqual([
      { command: 'page_carry_over', args: { drag: { rows: 1 }, tab: 'a', x: 100, y: 100, phase: 'over' } },
      { command: 'page_carry_over', args: { drag: { rows: 1 }, tab: 'a', x: 110, y: 100, phase: 'over' } },
      { command: 'page_carry_over', args: { drag: { rows: 1 }, tab: 'a', phase: 'drop', x: 110, y: 100 } },
      { command: 'page_carry_end', args: { rows: 1 } },
    ])
  })
  test('hears it leave, and only once it was over the page', async () => {
    await carried('/s/Idea.md')
    leftPage('a')
    overPage('a', hole, dragAt(300, 250), 1)
    await heard(2)
    leftPage('a')
    leftPage('a')
    expect((await allTold()).map((one) => one.args.phase ?? one.command)).toEqual([
      'page_carry',
      'over',
      'leave',
      'page_carry_end',
    ])
  })
  test('leaves the pane its edges, where the row splits it', async () => {
    vi.spyOn(workspace, 'canLand').mockReturnValue(true)
    await carried('/s/Idea.md')
    const edge = dragAt(BOX.left + 4, 300)
    overPage('a', hole, edge, 1)
    droppedOnPage('a', hole, edge, 1)
    expect(preventedOf(edge)).not.toHaveBeenCalled()
    expect((await allTold()).slice(1)).toEqual([{ command: 'page_carry_end', args: { rows: 1 } }])
  })
  test('takes rows of the file explorer as it takes rows of the file list', async () => {
    await carried('/home/me/Downloads/scan.pdf')
    const rows = dragAt(300, 250, ['text/orden-explorer', 'text/plain'])
    overPage('a', hole, rows, 1)
    expect(preventedOf(rows)).toHaveBeenCalled()
    await heard(2)
    const drop = dragAt(300, 250, ['text/orden-explorer', 'text/plain'])
    droppedOnPage('a', hole, drop, 1)
    expect(preventedOf(drop)).toHaveBeenCalled()
    expect((await allTold()).map((one) => one.args.phase ?? one.command)).toEqual([
      'page_carry',
      'over',
      'drop',
      'page_carry_end',
    ])
  })
  test('takes files of the system, each drag by its own number, and never ends what the shell carries', async () => {
    let answer: (said: unknown) => void = vi.fn()
    answering = new Promise((done) => {
      answer = done
    })
    const files = filesAt(7)
    overPage('a', hole, files, 1)
    expect(preventedOf(files)).toHaveBeenCalled()
    await heard(1)
    leftPage('a')
    carriedToPages()
    overPage('a', hole, filesAt(8), 1)
    droppedOnPage('a', hole, filesAt(8), 1)
    answer(undefined)
    expect((await allTold()).map((one) => [one.command, one.args.phase, one.args.drag])).toEqual([
      ['page_carry_over', 'over', { system: 7 }],
      ['page_carry_over', 'leave', { system: 7 }],
      ['page_carry_over', 'drop', { system: 8 }],
    ])
  })
  test('takes nothing but rows of the file list', async () => {
    await carried('/s/Idea.md')
    const words = dragAt(300, 250, ['text/plain'])
    overPage('a', hole, words, 1)
    expect(preventedOf(words)).not.toHaveBeenCalled()
  })
})
describe('a page the system hands the drag', () => {
  test('is never told of it by the shell', async () => {
    engineTells = false
    await carried('/s/Idea.md')
    const over = dragAt(300, 250)
    overPage('a', hole, over, 1)
    droppedOnPage('a', hole, over, 1)
    expect(preventedOf(over)).not.toHaveBeenCalled()
    expect((await allTold()).map((one) => one.command)).toEqual(['page_carry'])
  })
})
