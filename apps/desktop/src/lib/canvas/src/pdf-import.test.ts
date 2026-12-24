import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'
import type { Absent } from '../../platform/src/api'

const disk = new Disk()
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => disk.invoke(command, args) as Promise<T>,
})
const world = vi.hoisted(() => ({
  meanwhile: null as (() => void) | null,
  stored: 0,
  pages: 2,
  full: 0,
  sizes: [] as { width: number; height: number }[],
}))
vi.stubGlobal('localStorage', memoryStorage())
const paper = {
  createElement: () => {
    const sheet = { width: 0, height: 0 }
    world.sizes.push(sheet)
    return Object.assign(sheet, {
      getContext: () => ({}),
      toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'], { type: 'image/png' })),
    })
  },
}
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    choose: () => Promise.resolve('all'),
    ask: () => {
      world.meanwhile?.()
      return Promise.resolve('https://orden.so/')
    },
  },
}))
vi.mock('../../workspace/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../workspace/src/api')>()),
  accountAddress: () => null,
  storeImage: () => {
    if (world.full && world.stored >= world.full) return Promise.reject(new Error('The account is out of space'))
    world.stored += 1
    return Promise.resolve(`/space/assets/page-${String(world.stored)}.png`)
  },
}))
vi.mock('../../platform/src/bytes', () => ({
  fileBytes: () => Promise.resolve(new Uint8Array([1])),
}))
vi.mock('../../pdf/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pdf/src/api')>()),
  loading: (library: { getDocument: (source: object) => unknown }, data: Uint8Array) => library.getDocument({ data }),
  pdfjs: () =>
    Promise.resolve({
      getDocument: () => ({
        promise: Promise.resolve({
          get numPages() {
            return world.pages
          },
          getPage: (number: number) =>
            Promise.resolve({
              getViewport: ({ scale }: { scale: number }) =>
                number === 3 ? { width: 20 * scale, height: 90_000 * scale } : { width: 600, height: 800 },
              render: () => ({
                promise: (async () => {
                  if (number === 2) world.meanwhile?.()
                  await Promise.resolve()
                })(),
              }),
              cleanup: () => undefined,
            }),
        }),
        destroy: () => Promise.resolve(),
      }),
    }),
}))
const { put, run } = await import('./actions')
const { pageLock } = await import('../../page-lock/src/api')
const { busy } = await import('../../ui-kit/src/api')
const { CanvasStore } = await import('./store.svelte')
const { blankCanvas, readCanvas } = await import('@orden/markdown/canvas')
const { Tab } = await import('../../documents/src/api')
const { workspace, acrossStarting } = await import('../../workspace/src/api')
await (await acrossStarting()).startAcross()
const PATH = '/space/Board.canvas'
function board() {
  disk.files.set(PATH, blankCanvas())
  const start = { kind: 'canvas' as const, path: PATH, name: 'Board.canvas', text: blankCanvas(), dirty: false }
  const tab = new Tab(workspace.opened.make(start), 'pane')
  workspace.tabs = [tab]
  return new CanvasStore(tab)
}
const texts = (canvas: string) =>
  readCanvas(canvas).nodes.map((node) => (node.type === 'text' ? node.text : node.type === 'file' ? node.file : ''))
beforeEach(async () => {
  workspace.tabs = []
  await workspace.writesSettled()
  disk.reset()
  busy.troubles.only()
  disk.folders.add('/space')
  world.meanwhile = null
  world.stored = 0
  world.pages = 2
  world.full = 0
  world.sizes = []
  workspace.changeSpaces(() => [{ id: 'local', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 'local'
})
test('a card drawn while the pages render is kept, beside every page', async () => {
  const store = board()
  world.meanwhile = () => {
    store.edit((canvas) => ({
      ...canvas,
      nodes: [
        ...canvas.nodes,
        { id: 'mine', type: 'text', x: 0, y: 0, width: 200, height: 80, text: 'drawn meanwhile' },
      ],
    }))
  }
  const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'Lecture.pdf', {
    type: 'application/pdf',
  })
  vi.stubGlobal('document', paper)
  try {
    await run.dropPdf(store, pdf, { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
  const ids = store.canvas.nodes.map((node) => node.id)
  expect(ids).toContain('mine')
  expect(store.canvas.nodes.filter((node) => node.type === 'file')).toHaveLength(2)
  expect(store.canvas.gone).not.toHaveProperty('mine')
})
async function dropped(store: ReturnType<typeof board>) {
  const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'Lecture.pdf', {
    type: 'application/pdf',
  })
  vi.stubGlobal('document', paper)
  try {
    await run.dropPdf(store, pdf, { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
}
const PAGES = ['space/assets/page-1.png', 'space/assets/page-2.png']
test('a card drawn after the canvas was left and opened again stays when the import ends', async () => {
  const first = board()
  world.meanwhile = () => {
    first.gone()
    const again = new CanvasStore(first.tab)
    run.paste(again, readCanvas('{}'), 'drawn later', { x: 0, y: 0 })
    again.gone()
  }
  await dropped(first)
  await workspace.writesSettled()
  expect(texts(disk.files.get(PATH) ?? '')).toEqual(['drawn later', ...PAGES])
})
test('an import ends in the file though its tab was closed, and keeps the one note open until then', async () => {
  const store = board()
  let kept = false
  world.meanwhile = () => {
    store.gone()
    workspace.close(store.tab.id)
    kept = workspace.documentAt(PATH) === store.tab.note
  }
  await dropped(store)
  await workspace.writesSettled()
  expect(kept).toBe(true)
  expect(texts(disk.files.get(PATH) ?? '')).toEqual(PAGES)
  expect(workspace.documentAt(PATH)).toBeNull()
})
test.each(['told', 'found by a write'])(
  'an import into a canvas deleted meanwhile, %s, is dropped and said, and its file stays gone',
  async (how) => {
    const store = board()
    world.meanwhile = () => {
      store.gone()
      disk.files.delete(PATH)
      if (how === 'told') void workspace.fileGone(PATH, 'file')
      else workspace.fileWentFrom(store.note, {} as Absent)
    }
    await dropped(store)
    await workspace.writesSettled()
    expect(disk.files.has(PATH)).toBe(false)
    expect(busy.trouble).toBe('Board could not be written.')
  },
)
test('a link answered for a canvas locked and closed since is dropped and said', async () => {
  const store = board()
  world.meanwhile = () => {
    store.gone()
    workspace.close(store.tab.id)
    pageLock.lock(PATH)
  }
  await put(store, 'link', { x: 0, y: 0 })
  await workspace.writesSettled()
  await pageLock.unlock(PATH)
  expect(texts(disk.files.get(PATH) ?? '')).toEqual([])
  expect(busy.trouble).toBe('Board could not be written.')
})
test('a canvas never saved, closed before a link is answered, reaches Recently deleted once, with the link', async () => {
  const text = JSON.stringify({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 9, height: 9, text: 'a' }] })
  const start = { kind: 'canvas' as const, path: null, name: 'Untitled', text, dirty: true }
  const tab = new Tab(workspace.opened.make(start), 'pane')
  workspace.tabs = [tab]
  const store = new CanvasStore(tab)
  const asked = vi.spyOn(disk, 'invoke')
  world.meanwhile = () => {
    store.gone()
    workspace.close(tab.id)
  }
  await put(store, 'link', { x: 0, y: 0 })
  const binned = () =>
    asked.mock.calls.flatMap(([command, args]) =>
      command === 'trash_words' ? [String(args?.content).includes('orden.so')] : [],
    )
  await vi.waitFor(() => expect(binned()).not.toEqual([]))
  expect(binned()).toEqual([true])
  asked.mockRestore()
})
test('a long strip of a page is drawn within what a canvas can hold', async () => {
  world.pages = 3
  await dropped(board())
  expect(world.sizes).toHaveLength(3)
  for (const size of world.sizes) {
    expect(size.height).toBeGreaterThan(0)
    expect(size.height).toBeLessThanOrEqual(16384)
  }
})
test('pages stored before the space runs out are placed, and the reader is told', async () => {
  world.pages = 5
  world.full = 2
  const store = board()
  await dropped(store)
  expect(store.canvas.nodes.filter((node) => node.type === 'file')).toHaveLength(2)
  expect(busy.trouble).toMatch(/out of space/)
  expect(busy.active).toBe(false)
})
test('files dropped together are laid one below another, none over the last, and all picked', async () => {
  const store = board()
  const picture = (name: string) => new File(['png'], name, { type: 'image/png' })
  const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'Lecture.pdf', {
    type: 'application/pdf',
  })
  vi.stubGlobal('document', paper)
  try {
    await run.dropFiles(store, [picture('a.png'), pdf, picture('b.png')], { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
  const cards = store.canvas.nodes.filter((node) => node.type === 'file')
  expect(cards).toHaveLength(4)
  const tops = [...cards].sort((one, other) => one.y - other.y)
  for (const [index, card] of tops.slice(1).entries()) {
    const above = tops[index]!
    expect(card.y).toBeGreaterThanOrEqual(above.y + above.height)
  }
  expect([...store.picked].sort()).toEqual(cards.map((card) => card.id).sort())
})
test('a picture that finds the space full says so instead of vanishing', async () => {
  const { busy } = await import('../../ui-kit/src/api')
  busy.troubles.only()
  world.full = 1
  world.stored = 1
  const store = board()
  const made = await run.dropImage(store, new File(['png'], 'a.png', { type: 'image/png' }), { x: 0, y: 0 })
  expect(made).toEqual([])
  expect(store.canvas.nodes).toHaveLength(0)
  expect(busy.trouble).toMatch(/out of space/)
})
test('a picture added to a canvas keeps its own shape instead of being cut to a landscape card', async () => {
  const store = board()
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1080, height: 2400, close: () => undefined }))
  try {
    await run.dropImage(store, new File(['png'], 'phone.png', { type: 'image/png' }), { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
  const [card] = store.canvas.nodes
  expect(card?.height).toBe(320)
  expect(card?.width).toBe(144)
})
test('a tiny picture is drawn big enough to take hold of', async () => {
  const store = board()
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 16, height: 8, close: () => undefined }))
  try {
    await run.dropImage(store, new File(['png'], 'icon.png', { type: 'image/png' }), { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
  const [card] = store.canvas.nodes
  expect(card?.width).toBe(80)
  expect(card?.height).toBe(40)
})
test('a picture dragged in from the files keeps its shape, and what comes after it lies below', async () => {
  const store = board()
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1080, height: 2400, close: () => undefined }))
  try {
    await run.dropPaths(store, ['/space/shots/phone.png', '/space/Ideas.md'], { x: 0, y: 0 })
  } finally {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  }
  const [shot, note] = store.canvas.nodes
  expect(shot).toMatchObject({ file: 'shots/phone.png', width: 144, height: 320 })
  expect(note).toMatchObject({ file: 'Ideas.md' })
  expect(note?.y ?? 0).toBeGreaterThanOrEqual((shot?.y ?? 0) + (shot?.height ?? 0))
})
test('a PDF dragged in from the files takes the shape of its first page', async () => {
  const store = board()
  await run.dropPaths(store, ['/space/Reading.pdf'], { x: 0, y: 0 })
  expect(store.canvas.nodes[0]).toMatchObject({ file: 'Reading.pdf', width: 240, height: 320 })
})
