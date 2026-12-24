import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const disk = vi.hoisted(() => ({ written: [] as string[], kept: new Map<string, string>(), assets: [] as string[] }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  invoke: withLook((command: string, args?: { path?: string; name?: string; content?: string }) => {
    if (command === 'write_note') disk.written.push(args?.path ?? '')
    if (command === 'write_note') disk.kept.set(args?.path ?? '', args?.content ?? '')
    if (command === 'read_note') return Promise.resolve(disk.kept.get(args?.path ?? '') ?? '')
    if (command === 'save_asset') {
      disk.assets.push(args?.name ?? '')
      return Promise.resolve(`assets/${args?.name ?? ''}`)
    }
    if (command === 'path_exists') return Promise.resolve(false)
    return Promise.resolve(undefined)
  }),
}))
vi.mock('../../ui-kit/src/prompt.svelte', () => ({ prompt: { choose: () => Promise.resolve('all') } }))
vi.mock('../../pdf/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pdf/src/api')>()),
  pdfjs: () => Promise.resolve({}),
  loading: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: () =>
        Promise.resolve({
          getViewport: () => ({ width: 600, height: 800 }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup: () => undefined,
        }),
    }),
    destroy: () => Promise.resolve(),
  }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const sheet = { getContext: () => ({}), toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])) }
const { run } = await import('./actions')
const { CanvasStore } = await import('./store.svelte')
const { workspace } = await import('../../workspace/src/api')
await (await (await import('../../workspace/src/api')).acrossStarting()).startAcross()
const { busy } = await import('../../ui-kit/src/api')
const picture = () => new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' })
beforeEach(() => {
  disk.written.length = 0
  disk.assets.length = 0
  busy.troubles.only()
  workspace.changeSpaces(() => [{ id: 'local', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 'local'
})
test('a picture dropped on a new canvas saves the canvas first, then lies on it', async () => {
  await workspace.newCanvas()
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  await run.dropFiles(store, [picture()], { x: 0, y: 0 })
  expect(tab.path).toBe('/space/Untitled.canvas')
  expect(disk.assets).toHaveLength(1)
  expect(store.canvas.nodes.map((one) => one.type === 'file' && one.file)).toEqual([`assets/${disk.assets[0] ?? ''}`])
})
test('two pictures dropped on a new canvas at once save it once', async () => {
  await workspace.newCanvas()
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  await Promise.all([
    run.dropFiles(store, [picture()], { x: 0, y: 0 }),
    run.dropFiles(store, [picture()], { x: 0, y: 400 }),
  ])
  expect(tab.path).not.toBeNull()
  expect(new Set(disk.written.filter((one) => one.endsWith('.canvas')))).toEqual(new Set([tab.path]))
  expect(store.canvas.nodes).toHaveLength(2)
})
const pdf = () => new File(['%PDF'], 'Lecture.pdf', { type: 'application/pdf' })
test.each([
  ['picture', picture],
  ['PDF', pdf],
])('a %s that finds no place to be kept says so instead of vanishing', async (_kind, file) => {
  await workspace.newCanvas()
  const tab = workspace.active!
  tab.inPrivate = true
  const store = new CanvasStore(tab)
  vi.stubGlobal('document', { createElement: () => ({ ...sheet }) })
  try {
    await run.dropFiles(store, [file()], { x: 0, y: 0 })
  } finally {
    vi.stubGlobal('document', undefined)
  }
  expect(store.canvas.nodes).toEqual([])
  expect(busy.trouble).toMatch(/Save/)
})
