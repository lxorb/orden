import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const written: { path: string; content: string }[] = []
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => {
  const { Disk } = await import('../disk')
  const disk = new Disk()
  disk.folders.add('/space')
  return {
    ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
    isDesktop: false,
    isNative: false,
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'write_note') {
        written.push({ path: String(args?.path), content: String(args?.content) })
      }
      return disk.invoke(command, args)
    },
  }
})
window.matchMedia = ((query: string) => ({
  matches: query.includes('reduce'),
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
const { workspace } = await import('../../src/lib/workspace/src/api')
await (await (await import('../../src/lib/workspace/src/api')).acrossStarting()).startAcross()
const { overlays } = await import('../../src/lib/ui-kit/src/overlays')
const { askPlace } = await import('../../src/lib/save-place/src/ask')
const Tabs = (await import('../../src/lib/tab-strip/src/Tabs.svelte')).default
let target: HTMLElement
let app: ReturnType<typeof mount> | null = null
beforeEach(() => {
  written.length = 0
  target = document.createElement('div')
  document.body.append(target)
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tree = null
})
afterEach(() => {
  if (app) void unmount(app, { outro: false })
  app = null
  while (overlays.escape()) {
    // Every layer a test left open, closed.
  }
  flushSync()
  document.body.replaceChildren()
})
function strip() {
  app = mount(Tabs, { target, props: { paneId: workspace.panes.focusedId } })
  flushSync()
}
const dotOn = (tabId: string) => target.querySelector(`[data-tab="${tabId}"] .orden-unsaved`)
test('a new note wears the dot, a new web tab none, and a saved note loses it', async () => {
  workspace.openBlank()
  const note = workspace.active
  note?.note.live.replace('# Plan', true)
  workspace.openWebsite()
  const web = workspace.active
  if (!note || !web) throw new Error('nothing opened')
  strip()
  expect(dotOn(note.id)).not.toBeNull()
  expect(dotOn(web.id)).toBeNull()
  await workspace.save(note, '/space', 'Plan.md')
  flushSync()
  expect(dotOn(note.id)).toBeNull()
})
test('a press on the dot asks where, and Save writes it there under the name typed', async () => {
  workspace.openBlank()
  const note = workspace.active
  if (!note) throw new Error('nothing opened')
  note.note.live.replace('# Plan\n\nwords', true)
  strip()
  dotOn(note.id)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  askPlace(note.id)
  flushSync()
  const layer = document.body.querySelector<HTMLElement>('[role="dialog"]')
  const name = layer?.querySelector<HTMLInputElement>('input')
  expect(name?.value).toBe('Plan')
  if (!layer || !name) throw new Error('no sheet')
  name.value = 'Monday'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  layer.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  flushSync()
  await vi.waitFor(() => expect(note.path).toBe('/space/Monday.md'))
  expect(written).toEqual([{ path: '/space/Monday.md', content: '# Plan\n\nwords' }])
})
test('Escape leaves it as it was', () => {
  workspace.openBlank()
  const note = workspace.active
  if (!note) throw new Error('nothing opened')
  askPlace(note.id)
  flushSync()
  expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  expect(overlays.escape()).toBe(true)
  flushSync()
  expect(note.path).toBeNull()
  expect(written).toEqual([])
})
