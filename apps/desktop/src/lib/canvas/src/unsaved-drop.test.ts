import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { run } = await import('./actions')
const { CanvasStore } = await import('./store.svelte')
const { workspace } = await import('../../workspace/src/api')
await (await (await import('../../workspace/src/api')).acrossStarting()).startAcross()
const { busy } = await import('../../ui-kit/src/api')
const picture = () => new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' })
beforeEach(() => {
  disk.reset()
  busy.clear()
  workspace.changeSpaces(() => [{ id: 'local', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 'local'
})
test('a picture dropped on a new canvas saves the canvas first, then lies on it', async () => {
  await workspace.newCanvas()
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  await run.dropFiles(store, [picture()], { x: 0, y: 0 })
  expect(tab.path).toBe('/space/Untitled.canvas')
  const [kept] = [...disk.files.keys()].filter((one) => one.endsWith('.png'))
  expect(store.canvas.nodes.map((one) => one.type === 'file' && `/space/${one.file}`)).toEqual([kept])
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
  expect([...disk.files.keys()].filter((one) => one.endsWith('.canvas'))).toEqual([tab.path])
  expect(store.canvas.nodes).toHaveLength(2)
})
test('a picture that finds no place to be kept says so instead of vanishing', async () => {
  await workspace.newCanvas()
  const tab = workspace.active!
  tab.inPrivate = true
  const store = new CanvasStore(tab)
  await run.dropFiles(store, [picture()], { x: 0, y: 0 })
  expect(store.canvas.nodes).toEqual([])
  expect(busy.trouble).toMatch(/Save/)
})
