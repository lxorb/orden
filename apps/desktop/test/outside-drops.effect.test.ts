import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { explorerDragged, guardDrops, isExplorerDrag, outsideDrops } from '../src/lib/ui-kit/src/api'

class Transfer {
  kept = new Map<string, string>()
  files: File[] = []
  dropEffect = 'none'
  effectAllowed = 'uninitialized'
  get types() {
    return [...this.kept.keys(), ...(this.files.length ? ['Files'] : [])]
  }
  get items() {
    const all = [
      ...[...this.kept.keys()].map((type) => ({ kind: 'string', type })),
      ...this.files.map((one) => ({ kind: 'file', type: one.type })),
    ]
    return Object.assign(all, { add: (file: File) => void this.files.push(file) })
  }
  setData(type: string, value: string) {
    this.kept.set(type, value)
  }
  getData(type: string) {
    return this.kept.get(type) ?? ''
  }
}
class Drag extends MouseEvent {
  dataTransfer: Transfer | null
  constructor(type: string, init: MouseEventInit & { dataTransfer?: Transfer } = {}) {
    super(type, { ...init, view: null })
    this.dataTransfer = init.dataTransfer ?? null
  }
}
Object.assign(globalThis, { DataTransfer: Transfer, DragEvent: Drag })
const { filesAt, OutsideDrops } = await outsideDrops()

let opened: string[][] = []
let read: string[] = []
let stop: () => void
beforeEach(() => {
  opened = []
  read = []
  stop = guardDrops((paths) => void opened.push([...paths]))
})
afterEach(() => {
  stop()
  document.body.replaceChildren()
})
const position = { x: 40, y: 60 }
const drops = () =>
  new OutsideDrops({
    read: (path) => {
      read.push(path)
      return Promise.resolve(new Uint8Array([1, 2]))
    },
    ratio: () => 2,
  })
function place(takes: (transfer: Transfer) => boolean = () => false) {
  const element = document.createElement('div')
  document.body.append(element)
  document.elementFromPoint = () => element
  const heard: string[] = []
  const landed: Transfer[] = []
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop'])
    element.addEventListener(type, (event) => {
      const { dataTransfer, clientX, clientY } = event as Drag
      heard.push(`${type} ${String(clientX)},${String(clientY)}`)
      if (!dataTransfer || !takes(dataTransfer)) return
      event.preventDefault()
      if (type === 'drop') landed.push(dataTransfer)
    })
  return { element, heard, landed }
}
async function dropped(...paths: string[]) {
  const outside = drops()
  outside.entered({ paths, position })
  await outside.dropped({ position })
}

test('files dropped where nothing takes them open by their paths, unread, and only the kinds that open', async () => {
  const pane = place()
  const opens = ['/far/Idea.md', '/far/list.txt', '/far/page.HTML', '/far/paper.pdf']
  await dropped(...opens, '/far/song.mp3', '/far/run.sh', '/far/page.html.exe')
  await vi.waitFor(() => expect(opened).toEqual([opens]))
  expect(read).toEqual([])
  expect(pane.heard[0]).toBe('dragenter 20,30')
  expect(pane.heard.join()).not.toContain('drop')
})
test('a kind that does not open is refused where nothing takes it, and left alone', async () => {
  const pane = place()
  await dropped('/far/song.mp3')
  expect([opened, read]).toEqual([[], []])
  expect(pane.heard.at(-1)).toMatch(/^dragleave/)
})
test('the file list takes them by their paths, and nothing is read or opened', async () => {
  const list = place((transfer) => isExplorerDrag(transfer as unknown as DataTransfer))
  await dropped('/far/paper.pdf', '/far/notes')
  expect(list.landed.map((one) => explorerDragged(one as unknown as DataTransfer))).toEqual([
    ['/far/paper.pdf', '/far/notes'],
  ])
  expect([opened, read]).toEqual([[], []])
})
test('a note, which takes pictures, is handed a picture with its bytes, and a PDF goes past it and opens', async () => {
  const note = place((transfer) => transfer.items.some((one) => one.kind === 'file' && one.type !== 'application/pdf'))
  await dropped('/far/cat.png')
  expect(note.landed[0]?.files.map((one) => [one.name, one.type, one.size])).toEqual([['cat.png', 'image/png', 2]])
  expect(read).toEqual(['/far/cat.png'])
  expect(opened).toEqual([])
  await dropped('/far/paper.pdf')
  await vi.waitFor(() => expect(opened).toEqual([['/far/paper.pdf']]))
  expect(read).toEqual(['/far/cat.png'])
})
test('a drag that moves on or leaves the window says so to what it was over', () => {
  const one = place()
  const outside = drops()
  outside.entered({ paths: ['/far/paper.pdf'], position })
  const two = place()
  outside.moved({ position: { x: 80, y: 60 } })
  expect(one.heard.at(-1)).toBe('dragleave 40,30')
  expect(two.heard[0]).toBe('dragenter 40,30')
  outside.left()
  expect(two.heard.at(-1)).toMatch(/^dragleave/)
  expect(opened).toEqual([])
})
test.each([false, true])(
  'a file the engine hands over without its path is left to a place that takes it: %s',
  (takes) => {
    const { element, landed } = place(() => takes)
    const hand = (type: string) => {
      const dataTransfer = new Transfer()
      dataTransfer.files.push(new File(['%PDF-'], 'paper.pdf', { type: 'application/pdf' }))
      dataTransfer.dropEffect = 'copy'
      const event = new Drag(type, { bubbles: true, cancelable: true, dataTransfer })
      element.dispatchEvent(event)
      return event
    }
    const over = hand('dragover')
    expect([over.defaultPrevented, over.dataTransfer?.dropEffect]).toEqual([true, takes ? 'copy' : 'none'])
    expect(hand('drop').defaultPrevented).toBe(true)
    expect(landed).toHaveLength(takes ? 1 : 0)
    expect(opened).toEqual([])
  },
)
test('files read by their paths are named and typed by them, and one that cannot be read is left out', async () => {
  const files = await filesAt(['/me/a.png', '/me/gone.png', '/me/b.pdf'], (path) =>
    path.includes('gone') ? Promise.reject(new Error('gone')) : Promise.resolve(new Uint8Array([1, 2])),
  )
  expect(files.map((one) => [one.name, one.type, one.size])).toEqual([
    ['a.png', 'image/png', 2],
    ['b.pdf', 'application/pdf', 2],
  ])
})
